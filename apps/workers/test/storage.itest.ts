// US-001 스토리지 통합테스트: MinIO 라운드트립 (업로드 → presigned URL → 다운로드 바이트 일치).
// 전제: docker compose up -d minio  (localhost:9000, minioadmin/minioadmin)
// 스토리지 모듈은 env 를 지연 로드하므로, import 전에 기본값을 채워둔다(이미 설정돼 있으면 존중).
process.env.S3_BUCKET ||= "si-captures-test";
process.env.S3_ENDPOINT ||= "http://localhost:9000";
process.env.S3_REGION ||= "us-east-1";
process.env.AWS_ACCESS_KEY_ID ||= "minioadmin";
process.env.AWS_SECRET_ACCESS_KEY ||= "minioadmin";

import {
  persistImageDataUrl,
  resolveImageUrl,
  isStorageConfigured,
  isDataUrl,
  decodeDataUrl,
  closeStorage,
} from "@si/storage";

let failures = 0;
const ok = (c: boolean, m: string) => {
  console.log(`${c ? "✔" : "✖"} ${m}`);
  if (!c) failures++;
};

// 1x1 투명 PNG
const pngB64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const dataUrl = `data:image/png;base64,${pngB64}`;

try {
  ok(isStorageConfigured(), "스토리지 구성 인식(MinIO env)");

  const ref = await persistImageDataUrl(dataUrl, "test");
  ok(!isDataUrl(ref), "dataURL 이 아닌 객체 KEY 반환");
  ok(ref.startsWith("test/") && ref.endsWith(".png"), `KEY 형식 (${ref})`);

  const url = await resolveImageUrl(ref);
  ok(!!url && /^https?:\/\//.test(url), `presigned URL 생성 (${url?.slice(0, 40)}…)`);

  const res = await fetch(url!);
  ok(res.ok, `업로드 객체 다운로드 (HTTP ${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  const expected = decodeDataUrl(dataUrl).bytes;
  ok(buf.equals(expected), `다운로드 바이트 일치 (${buf.length}B)`);

  // 폴백 호환: dataURL 은 그대로 통과(레거시 데이터)
  const passthrough = await resolveImageUrl(dataUrl);
  ok(passthrough === dataUrl, "dataURL 은 그대로 통과(레거시 호환)");

  console.log(failures === 0 ? "\n✅ 스토리지 라운드트립 통과" : `\n❌ ${failures}건 실패`);
} catch (err) {
  console.error("✖ 스토리지 테스트 오류:", err);
  failures++;
} finally {
  // S3 keep-alive 소켓 해제 후 exitCode 만 설정(강제 exit 시 Windows libuv 핸들 정리 충돌 회피)
  closeStorage();
  process.exitCode = failures === 0 ? 0 : 1;
}
