// 데모 시드: 테넌트 1개 + 내부조직/클라이언트조직 + 사용자 4명 + 사이트/프로젝트 + 요청 트리.
// 모든 데모 계정 비밀번호: password123
import postgres from "postgres";
import bcrypt from "bcryptjs";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("✖ DATABASE_URL / DIRECT_URL 환경변수가 없습니다.");
  process.exit(1);
}

const sql = postgres(url, { onnotice: () => {}, max: 1 });
const pw = bcrypt.hashSync("password123", 10);

try {
  await sql.begin(async (tx) => {
    // 1) 테넌트 (RLS 미적용)
    const [tenant] = await tx`
      INSERT INTO tenant (name) VALUES ('Acme SI') RETURNING id`;
    const tenantId = tenant.id;

    // 2) 이후 모든 테넌트 범위 INSERT 를 위해 RLS 컨텍스트 설정
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

    // 3) 조직
    const [internalOrg] = await tx`
      INSERT INTO organization (tenant_id, name, is_internal)
      VALUES (${tenantId}, 'Acme SI 내부', true) RETURNING id`;
    const [clientOrg] = await tx`
      INSERT INTO organization (tenant_id, name, is_internal)
      VALUES (${tenantId}, 'GoodShop', false) RETURNING id`;

    // 4) 사용자
    const mkUser = (email, name) => tx`
      INSERT INTO app_user (tenant_id, email, hashed_password, name)
      VALUES (${tenantId}, ${email}, ${pw}, ${name}) RETURNING id`;
    const [admin] = await mkUser("admin@acme.dev", "관리자");
    const [pm] = await mkUser("pm@acme.dev", "박PM");
    const [dev] = await mkUser("dev@acme.dev", "이개발");
    const [client] = await mkUser("client@goodshop.com", "굿샵 담당자");

    // 5) 멤버십
    await tx`INSERT INTO membership (tenant_id, user_id, organization_id, role) VALUES
      (${tenantId}, ${admin.id},  ${internalOrg.id}, 'ADMIN'),
      (${tenantId}, ${pm.id},     ${internalOrg.id}, 'INTERNAL_PM'),
      (${tenantId}, ${dev.id},    ${internalOrg.id}, 'INTERNAL_DEV'),
      (${tenantId}, ${client.id}, ${clientOrg.id},   'CLIENT_USER')`;

    // 6) 사이트 + 프로젝트
    const [site] = await tx`
      INSERT INTO site (tenant_id, organization_id, domain, widget_key, embed_secret)
      VALUES (${tenantId}, ${clientOrg.id}, 'goodshop.example.com',
              ${"wk_" + crypto.randomUUID().replace(/-/g, "")},
              ${crypto.randomUUID()})
      RETURNING id`;
    const [project] = await tx`
      INSERT INTO project (tenant_id, organization_id, name, site_id)
      VALUES (${tenantId}, ${clientOrg.id}, 'GoodShop 리뉴얼', ${site.id})
      RETURNING id`;

    // 7) 요청 트리: 루트 1개 + 파생 2개 (1-1, 1-2)
    const [root] = await tx`
      INSERT INTO request (tenant_id, project_id, organization_id, type, title, body, status, author_user_id, owner_user_id)
      VALUES (${tenantId}, ${project.id}, ${clientOrg.id}, 'CHANGE',
              '메인 배너 문구 변경', '메인 상단 배너 카피를 가을 시즌용으로 교체 요청',
              'TRIAGED', ${client.id}, ${pm.id})
      RETURNING id`;
    await tx`
      INSERT INTO request (tenant_id, project_id, organization_id, parent_id, type, title, body, status, author_user_id)
      VALUES (${tenantId}, ${project.id}, ${clientOrg.id}, ${root.id}, 'CHANGE',
              '배너 이미지도 함께 교체', '문구 변경하면서 배경 이미지도 가을 톤으로',
              'RECEIVED', ${client.id})`;
    await tx`
      INSERT INTO request (tenant_id, project_id, organization_id, parent_id, type, title, body, status, author_user_id)
      VALUES (${tenantId}, ${project.id}, ${clientOrg.id}, ${root.id}, 'GENERAL',
              '모바일에서 배너 잘림 확인', '교체 후 모바일 뷰에서 텍스트 잘림 점검 필요',
              'RECEIVED', ${client.id})`;

    // 8) 배포 이력 + 요청↔배포 링크 + 헬스 결과 (사이트 현황 대시보드 데모)
    const [dep1] = await tx`
      INSERT INTO deployment (tenant_id, site_id, version, deployed_at, notes)
      VALUES (${tenantId}, ${site.id}, 'v1.2.0', now() - interval '2 days', '메인 배너 개편 배포')
      RETURNING id`;
    await tx`
      INSERT INTO deployment (tenant_id, site_id, version, deployed_at, notes)
      VALUES (${tenantId}, ${site.id}, 'v1.1.0', now() - interval '10 days', '결제 모듈 안정화')`;
    await tx`
      INSERT INTO request_deployment_link (tenant_id, request_id, deployment_id)
      VALUES (${tenantId}, ${root.id}, ${dep1.id})`;
    for (let i = 0; i < 6; i++) {
      const okHealth = i !== 2; // 한 번 장애
      await tx`
        INSERT INTO health_result (tenant_id, site_id, uptime_ok, response_ms, tests_passed, tests_failed, checked_at)
        VALUES (${tenantId}, ${site.id}, ${okHealth}, ${okHealth ? 120 + i * 8 : 0},
                ${okHealth ? 12 : 9}, ${okHealth ? 0 : 3}, now() - make_interval(hours => ${i}))`;
    }

    console.log("✔ 시드 완료");
    console.log(`  tenant   : ${tenantId} (Acme SI)`);
    console.log(`  project  : GoodShop 리뉴얼`);
    console.log(`  로그인   : admin@acme.dev / pm@acme.dev / dev@acme.dev / client@goodshop.com`);
    console.log(`  비밀번호 : password123`);
  });
} catch (err) {
  console.error("✖ 시드 실패:", err);
  process.exitCode = 1;
} finally {
  await sql.end();
}
