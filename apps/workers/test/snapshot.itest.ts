// US-IMP3 통합테스트: 실제 Playwright 캡처 → PageSnapshot → DesignDoc 변환 (로컬 픽스처).
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { sql, withTenant } from "@si/db";
import { convertToDesignDoc } from "@si/design-import";
import { resolveImageUrl, isDataUrl } from "@si/storage";
import type { PageSnapshot, SnapshotNode } from "@si/shared";
import { handleSnapshot } from "../src/handlers/snapshot";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtureUrl = pathToFileURL(join(__dirname, "fixtures", "sample.html")).href;

function findNode(n: SnapshotNode | null | undefined, pred: (x: SnapshotNode) => boolean): SnapshotNode | null {
  if (!n) return null;
  if (pred(n)) return n;
  for (const c of n.children ?? []) {
    const found = findNode(c, pred);
    if (found) return found;
  }
  return null;
}

try {
  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  const snapshotId = await withTenant(tenantId, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO site_snapshot (tenant_id, page_url, status)
      VALUES (${tenantId}::uuid, ${fixtureUrl}, 'PENDING') RETURNING id`;
    return row!.id;
  });
  ok(!!snapshotId, `스냅샷 행 생성 (${snapshotId.slice(0, 8)}…)`);

  await handleSnapshot({ tenantId, snapshotId }, { trustLocalUrl: true }); // 로컬 file:// 픽스처

  const [snap] = await withTenant(tenantId, (tx) =>
    tx<{ status: string; tree: PageSnapshot | null; screenshot_s3_key: string | null }[]>`
      SELECT status, tree, screenshot_s3_key FROM site_snapshot WHERE id = ${snapshotId}::uuid`,
  );
  ok(snap!.status === "READY", `상태 READY (실제 ${snap!.status})`);
  ok(!!snap!.tree, "PageSnapshot tree 저장됨");
  // 스토리지 모드 무관: 폴백(dataURL) 또는 객체 KEY → resolveImageUrl 로 표시 URL 해석.
  ok(!!snap!.screenshot_s3_key, "스크린샷 참조 저장됨(키 또는 dataURL)");
  const shotUrl = await resolveImageUrl(snap!.screenshot_s3_key);
  ok(
    !!shotUrl && (isDataUrl(shotUrl) || /^https?:\/\//.test(shotUrl)),
    `스크린샷 표시 URL 해석됨 (${shotUrl?.slice(0, 24)}…)`,
  );

  const treeObj = (typeof snap!.tree === "string" ? JSON.parse(snap!.tree) : snap!.tree) as PageSnapshot;
  console.log(`  (debug) typeof tree=${typeof snap!.tree}, root.tag=${treeObj.root?.tag}, body children=${treeObj.root?.children?.length}`);
  const root = treeObj.root;
  const textNode = findNode(root, (x) => x.role === "text" && (x.text ?? "").includes("결제"));
  ok(!!textNode, `텍스트 노드 '결제하기' 캡처 (${textNode?.text})`);
  ok(!!textNode?.computed["font-size"], `텍스트 computed font-size 존재 (${textNode?.computed["font-size"]})`);

  const card = findNode(root, (x) => (x.attrs?.["class"] ?? x.tag) !== "" && x.computed["display"] === "flex");
  ok(!!card, "flex 카드 노드 캡처");
  ok(!!card && card.rect.w > 0, `카드 rect 폭 측정됨 (${card?.rect.w})`);

  const img = findNode(root, (x) => x.role === "image");
  ok(!!img, "이미지 노드 캡처");

  // 변환: 캡처 트리 → 편집가능 DesignDoc
  const doc = convertToDesignDoc(card ?? root, "픽스처 임포트");
  ok(doc.root.type === "frame", "변환: 루트 frame");
  ok(!!doc.root.autoLayout && doc.root.autoLayout.dir === "row", `변환: 오토레이아웃 row (${doc.root.autoLayout?.dir})`);
  const docText = findNode(card ?? root, (x) => x.role === "text"); // sanity
  ok(!!docText, "변환 대상 내 텍스트 존재");

  console.log(failures === 0 ? "\n✅ US-IMP3 캡처→변환 통합테스트 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 통합테스트 오류:", err);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exitCode = failures === 0 ? 0 : 1;
}
