// US-004 디자인 임포트 e2e: 로컬 픽스처 캡처 → convertToDesignDoc → design_doc 저장 → 재조회 → 스키마 검증.
// snapshot.itest 는 변환을 메모리에서만 확인하지만, 여기서는 design_doc 영속화까지 전체 파이프라인을 검증한다.
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { sql, withTenant } from "@si/db";
import { convertToDesignDoc } from "@si/design-import";
import { designDoc } from "@si/shared";
import type { PageSnapshot, DesignDoc } from "@si/shared";
import { handleSnapshot } from "../src/handlers/snapshot";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtureUrl = pathToFileURL(join(__dirname, "fixtures", "sample.html")).href;

function asObj<T>(v: T | string | null): T | null {
  if (v == null) return null;
  return typeof v === "string" ? (JSON.parse(v) as T) : v;
}

try {
  const [tenant] = await sql<{ id: string }[]>`SELECT id FROM tenant WHERE name = 'Acme SI' LIMIT 1`;
  const tenantId = tenant!.id;

  // 1) 스냅샷 캡처 (로컬 file:// 픽스처)
  const snapshotId = await withTenant(tenantId, async (tx) => {
    const [r] = await tx<{ id: string }[]>`
      INSERT INTO site_snapshot (tenant_id, page_url, status)
      VALUES (${tenantId}::uuid, ${fixtureUrl}, 'PENDING') RETURNING id`;
    return r!.id;
  });
  await handleSnapshot({ tenantId, snapshotId }, { trustLocalUrl: true });

  const [snap] = await withTenant(tenantId, (tx) =>
    tx<{ status: string; tree: PageSnapshot | string | null }[]>`
      SELECT status, tree FROM site_snapshot WHERE id = ${snapshotId}::uuid`,
  );
  ok(snap!.status === "READY", `스냅샷 READY (실제 ${snap!.status})`);
  const tree = asObj<PageSnapshot>(snap!.tree);
  ok(!!tree?.root, "PageSnapshot tree 존재");

  // 2) 변환 + design_doc 영속화 (designRouter.convert 의 핵심 경로)
  const doc: DesignDoc = convertToDesignDoc(tree!.root, "e2e 임포트");
  const docId = await withTenant(tenantId, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO design_doc (tenant_id, snapshot_id, name, doc, created_by_user_id)
      VALUES (${tenantId}::uuid, ${snapshotId}::uuid, ${doc.name}, ${JSON.stringify(doc)}::jsonb, NULL)
      RETURNING id`;
    return row!.id;
  });
  ok(!!docId, `design_doc 저장 (${docId.slice(0, 8)}…)`);

  // 3) 재조회 + 스키마 검증
  const [saved] = await withTenant(tenantId, (tx) =>
    tx<{ name: string; doc: DesignDoc | string }[]>`
      SELECT name, doc FROM design_doc WHERE id = ${docId}::uuid`,
  );
  ok(saved!.name === "e2e 임포트", `이름 보존 (${saved!.name})`);
  const savedDoc = asObj<DesignDoc>(saved!.doc)!;
  ok(savedDoc.root.type === "frame", `루트 frame (실제 ${savedDoc.root.type})`);
  let parsed = false;
  try {
    designDoc.parse(savedDoc);
    parsed = true;
  } catch {
    parsed = false;
  }
  ok(parsed, "저장된 doc 이 DesignDoc zod 스키마 통과");

  // 정리
  await withTenant(tenantId, async (tx) => {
    await tx`DELETE FROM design_doc WHERE id = ${docId}::uuid`;
    await tx`DELETE FROM site_snapshot WHERE id = ${snapshotId}::uuid`;
  });

  console.log(failures === 0 ? "\n✅ 디자인 임포트 e2e 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 디자인 임포트 e2e 오류:", err);
  failures++;
} finally {
  await sql.end({ timeout: 5 });
  process.exit(failures === 0 ? 0 : 1);
}
