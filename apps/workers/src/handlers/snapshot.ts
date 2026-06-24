import { chromium } from "playwright";
import { lookup } from "node:dns/promises";
import { withTenant } from "@si/db";
import { serializePage } from "@si/design-import/serialize";
import { persistImageDataUrl } from "@si/storage";
import { isPrivateIp, urlBlockReason } from "@si/shared";
import type { SnapshotJobData, PageSnapshot } from "@si/shared";

/** 호스트네임을 DNS 해석해 사설/루프백/링크로컬 주소로 풀리면 차단(리바인딩·우회 방어) */
async function assertHostResolvesPublic(hostname: string): Promise<void> {
  let addrs: { address: string }[];
  try {
    addrs = await lookup(hostname, { all: true });
  } catch {
    throw new Error(`호스트를 해석할 수 없습니다: ${hostname}`);
  }
  const bad = addrs.find((a) => isPrivateIp(a.address));
  if (bad) throw new Error(`내부 주소로 해석되어 차단되었습니다: ${hostname} → ${bad.address}`);
}

/**
 * site.snapshot: page_url 을 실브라우저(chromium)로 로드 → serializePage 주입 실행 →
 * PageSnapshot(노드트리+computed+rect) 를 site_snapshot.tree 에 저장 + 뷰포트 스크린샷(data URL).
 *
 * 보안(SSRF): 사용자 URL 을 헤드리스로 로드하므로 스킴/내부망/메타데이터 주소를 다층 차단한다.
 *  - goto 전: 구문 검증(urlBlockReason) + DNS 핀(사설 IP 거부)
 *  - 매 요청(page.route): 리다이렉트·서브요청까지 재검증(내부 IP 로의 리다이렉트 우회 방어)
 * 로컬 픽스처(file://)는 신뢰 호출(테스트/수동 캡처)에서 trustLocalUrl 로만 허용한다.
 */
export async function handleSnapshot(
  data: SnapshotJobData,
  opts: { trustLocalUrl?: boolean } = {},
): Promise<void> {
  const { tenantId, snapshotId } = data;

  const rows = await withTenant(tenantId, (tx) =>
    tx<{ page_url: string }[]>`SELECT page_url FROM site_snapshot WHERE id = ${snapshotId}::uuid`,
  );
  const snap = rows[0];
  if (!snap) return;

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    if (!opts.trustLocalUrl) {
      const url = new URL(snap.page_url);
      const reason = urlBlockReason(url);
      if (reason) throw new Error(`허용되지 않는 주소입니다: ${reason}`);
      await assertHostResolvesPublic(url.hostname.replace(/^\[|\]$/g, ""));
    }

    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    if (!opts.trustLocalUrl) {
      // 리다이렉트/서브요청을 매번 재검증해 내부망으로의 우회 연결을 차단(호스트별 DNS 결과 캐시).
      const dnsCache = new Map<string, Promise<void>>();
      await page.route("**/*", async (route, request) => {
        const target = request.url();
        let proto = "";
        let host = "";
        try {
          const x = new URL(target);
          proto = x.protocol;
          host = x.hostname.replace(/^\[|\]$/g, "");
        } catch {
          return route.abort("blockedbyclient");
        }
        if (proto === "data:" || proto === "blob:" || proto === "about:") return route.continue();
        if (proto !== "http:" && proto !== "https:") return route.abort("blockedbyclient");
        if (urlBlockReason({ protocol: proto, username: "", password: "", hostname: host }))
          return route.abort("blockedbyclient");
        try {
          let pending = dnsCache.get(host);
          if (!pending) {
            pending = assertHostResolvesPublic(host);
            dnsCache.set(host, pending);
          }
          await pending;
        } catch {
          return route.abort("blockedbyclient");
        }
        return route.continue();
      });
    }

    await page.goto(snap.page_url, { waitUntil: "networkidle", timeout: 30_000 });
    await page.waitForTimeout(300); // 늦게 그려지는 요소 여유

    // tsx(esbuild)의 keepNames 가 직렬화 함수 본문에 __name(...) 래퍼를 주입하는데
    // 페이지 컨텍스트엔 __name 이 없어 ReferenceError → 페이지에 항등 함수로 정의(문자열은 트랜스파일 안 됨).
    await page.evaluate("globalThis.__name = globalThis.__name || (function (f) { return f; });");

    // page.evaluate 반환타입 제약(JSON 인덱스시그니처)이 명명 재귀 인터페이스를 거부 → 느슨 캐스팅(this 보존 위해 bind)
    const evaluate = page.evaluate.bind(page) as unknown as (fn: unknown) => Promise<PageSnapshot>;
    const tree = await evaluate(serializePage);
    const shot = await page.screenshot({ type: "jpeg", quality: 60 });
    const dataUrl = "data:image/jpeg;base64," + shot.toString("base64");
    // 객체 스토리지 구성 시 KEY 로, 미구성 시 dataURL 그대로 저장(폴백).
    const screenshotRef = await persistImageDataUrl(dataUrl, "snapshots");

    await withTenant(tenantId, (tx) =>
      tx`UPDATE site_snapshot
         SET tree = ${JSON.stringify(tree)}::jsonb, screenshot_s3_key = ${screenshotRef}, status = 'READY', error = NULL
         WHERE id = ${snapshotId}::uuid`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await withTenant(tenantId, (tx) =>
      tx`UPDATE site_snapshot SET status = 'FAILED', error = ${msg} WHERE id = ${snapshotId}::uuid`,
    );
    throw err;
  } finally {
    await browser?.close();
  }
}
