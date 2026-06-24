// 사이트 등록 헬퍼 (디자인 임포트/위젯 도메인 화이트리스트에 추가).
//   node --env-file-if-exists=.env packages/db/scripts/register-site.mjs <domain> [조직명]
// 멱등: 이미 등록된 도메인이면 재사용하고 widget_key 를 출력한다.
// 등록은 apex 도메인으로(예: harumeet.com) — www. 등 서브도메인은 화이트리스트가 자동 매칭.
import postgres from "postgres";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("✖ DATABASE_URL / DIRECT_URL 환경변수가 없습니다.");
  process.exit(1);
}

const raw = process.argv[2];
if (!raw) {
  console.error("usage: register-site <domain> [조직명]");
  process.exit(1);
}
const domain = raw
  .replace(/^https?:\/\//, "")
  .replace(/\/.*$/, "")
  .replace(/^www\./, "")
  .toLowerCase();
const orgName = process.argv[3] || domain;

const sql = postgres(url, { onnotice: () => {}, max: 1 });
try {
  await sql.begin(async (tx) => {
    const [tenant] = await tx`SELECT id, name FROM tenant ORDER BY created_at DESC LIMIT 1`;
    if (!tenant) throw new Error("테넌트가 없습니다. 먼저 db:seed 를 실행하세요.");
    const tenantId = tenant.id;
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

    const [existing] = await tx`
      SELECT id, widget_key, organization_id FROM site WHERE domain = ${domain} LIMIT 1`;
    if (existing) {
      console.log(`ℹ 이미 등록됨: ${domain}`);
      console.log(`  tenant: ${tenantId} (${tenant.name}) / site: ${existing.id} / widget_key: ${existing.widget_key}`);
      return;
    }

    // 클라이언트 조직 확보(이름 일치 재사용 or 생성)
    let [org] = await tx`
      SELECT id FROM organization WHERE name = ${orgName} AND is_internal = false LIMIT 1`;
    if (!org) {
      [org] = await tx`
        INSERT INTO organization (tenant_id, name, is_internal)
        VALUES (${tenantId}, ${orgName}, false) RETURNING id`;
    }

    const widgetKey = "wk_" + crypto.randomUUID().replace(/-/g, "");
    const [site] = await tx`
      INSERT INTO site (tenant_id, organization_id, domain, widget_key, embed_secret)
      VALUES (${tenantId}, ${org.id}, ${domain}, ${widgetKey}, ${crypto.randomUUID()})
      RETURNING id`;

    // 위젯 캡처 라우팅에 프로젝트가 필요(없으면 생성)
    const [proj] = await tx`SELECT id FROM project WHERE organization_id = ${org.id} LIMIT 1`;
    if (!proj) {
      await tx`
        INSERT INTO project (tenant_id, organization_id, name, site_id)
        VALUES (${tenantId}, ${org.id}, ${orgName + " 프로젝트"}, ${site.id})`;
    }

    console.log("✔ 사이트 등록 완료");
    console.log(`  tenant     : ${tenantId} (${tenant.name})`);
    console.log(`  org        : ${org.id} (${orgName})`);
    console.log(`  site       : ${site.id}  domain=${domain} (www.${domain} 등 서브도메인 자동 허용)`);
    console.log(`  widget_key : ${widgetKey}`);
  });
} catch (err) {
  console.error("✖ 등록 실패:", err.message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
