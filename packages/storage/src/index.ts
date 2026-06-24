import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

// ─────────────────────────────────────────────────────────────
// 객체 스토리지(@si/storage): 위젯 캡처·사이트 스냅샷 스크린샷을 DB(data URL)
// 대신 S3 호환 스토리지에 적재한다. 로컬/CI 는 MinIO, 운영은 AWS S3 를 동일 코드로 지원.
//
// 설계 원칙(트리아지/임베딩 폴백 철학과 동일):
//  - 스토리지 미구성(S3_BUCKET 등 없음) → dataURL 을 그대로 반환해 기존 동작 유지(무회귀).
//  - 업로드 실패 → dataURL 폴백으로 캡처 유실 방지.
//  - 설정은 매 호출 시 process.env 에서 지연 로드(테스트가 env 를 주입할 수 있게).
// ─────────────────────────────────────────────────────────────

interface StorageConfig {
  bucket?: string;
  region: string;
  endpoint?: string; // MinIO: http://localhost:9000 (미지정 시 실제 AWS)
  accessKeyId?: string;
  secretAccessKey?: string;
  publicUrl?: string; // 공개 버킷 직접 URL (보통 비움 → presigned 사용)
}

function cfg(): StorageConfig {
  return {
    bucket: process.env.S3_BUCKET,
    region: process.env.S3_REGION ?? "us-east-1",
    endpoint: process.env.S3_ENDPOINT || undefined,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    publicUrl: process.env.S3_PUBLIC_URL || undefined,
  };
}

/** 스토리지가 사용 가능하게 구성되었는지 (버킷 + 자격증명) */
export function isStorageConfigured(): boolean {
  const c = cfg();
  return Boolean(c.bucket && c.accessKeyId && c.secretAccessKey);
}

let _client: S3Client | null = null;
let _clientKey = "";
function client(): S3Client {
  const c = cfg();
  // 구성이 바뀌면(테스트/자격증명 회전) 클라이언트를 재생성. 시크릿은 끝 4자만 키에 반영(평문 미보관).
  const secretHint = c.secretAccessKey ? c.secretAccessKey.slice(-4) : "";
  const key = `${c.region}|${c.endpoint ?? ""}|${c.accessKeyId ?? ""}|${secretHint}`;
  if (_client && _clientKey === key) return _client;
  _client = new S3Client({
    region: c.region,
    endpoint: c.endpoint,
    forcePathStyle: Boolean(c.endpoint), // MinIO 는 path-style 필요
    credentials:
      c.accessKeyId && c.secretAccessKey
        ? { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey }
        : undefined,
  });
  _clientKey = key;
  return _client;
}

// 버킷 보장(개발/CI 편의): 없으면 생성. 버킷별 1회만 시도.
const _bucketReady = new Map<string, Promise<void>>();
async function ensureBucket(bucket: string): Promise<void> {
  let pending = _bucketReady.get(bucket);
  if (pending) return pending;
  pending = (async () => {
    const c = client();
    try {
      await c.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      try {
        await c.send(new CreateBucketCommand({ Bucket: bucket }));
      } catch (e) {
        const name = (e as { name?: string })?.name ?? "";
        // 레이스로 이미 생성된 경우는 무시, 그 외는 전파
        if (!/BucketAlreadyOwnedByYou|BucketAlreadyExists/.test(name)) throw e;
      }
    }
  })();
  _bucketReady.set(bucket, pending);
  return pending;
}

const DATA_URL_RE = /^data:([^;,]*)?(;base64)?,/i;

/** 문자열이 data: URL 인지 */
export function isDataUrl(v: string): boolean {
  return DATA_URL_RE.test(v);
}

/** data:<mime>;base64,<payload> → { contentType, bytes } */
export function decodeDataUrl(dataUrl: string): { contentType: string; bytes: Buffer } {
  const m = DATA_URL_RE.exec(dataUrl);
  if (!m) throw new Error("유효한 data URL 이 아닙니다.");
  const contentType = m[1] || "application/octet-stream";
  const isBase64 = Boolean(m[2]);
  const payload = dataUrl.slice(m[0].length);
  const bytes = isBase64
    ? Buffer.from(payload, "base64")
    : Buffer.from(decodeURIComponent(payload), "utf8");
  return { contentType, bytes };
}

/** 객체 업로드 후 키 반환 */
export async function putObject(
  key: string,
  body: Buffer | Uint8Array | string,
  contentType?: string,
): Promise<string> {
  const c = cfg();
  if (!c.bucket || !isStorageConfigured()) {
    throw new Error("객체 스토리지가 구성되지 않았습니다(S3_BUCKET/자격증명).");
  }
  await ensureBucket(c.bucket);
  await client().send(
    new PutObjectCommand({
      Bucket: c.bucket,
      Key: key,
      Body: typeof body === "string" ? Buffer.from(body) : body,
      ContentType: contentType,
    }),
  );
  return key;
}

/** 키 → 임시 접근 URL(presigned GET). S3_PUBLIC_URL 구성 시 공개 URL 사용. */
export async function getObjectUrl(key: string, expiresInSeconds = 3600): Promise<string> {
  const c = cfg();
  if (c.publicUrl && c.bucket) {
    // 키 세그먼트를 인코딩(레거시/임포트 키에 특수문자가 있어도 URL 오염 방지)
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    return `${c.publicUrl.replace(/\/$/, "")}/${c.bucket}/${encodedKey}`;
  }
  if (!c.bucket || !isStorageConfigured()) {
    throw new Error("객체 스토리지가 구성되지 않았습니다.");
  }
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: c.bucket, Key: key }), {
    expiresIn: expiresInSeconds,
  });
}

/**
 * 이미지 dataURL 을 스토리지에 적재하고 "저장 참조"를 반환한다.
 *  - 스토리지 구성 시: 객체로 업로드하고 KEY 를 반환 (예: "captures/ab12.jpg")
 *  - 미구성 시: dataURL 을 그대로 반환 (기존 MVP 동작 유지)
 *  - 업로드 실패 시에도 dataURL 폴백으로 캡처 유실 방지
 */
export async function persistImageDataUrl(dataUrl: string, prefix: string): Promise<string> {
  if (!isStorageConfigured()) return dataUrl;
  try {
    const { contentType, bytes } = decodeDataUrl(dataUrl);
    const ext =
      contentType === "image/png"
        ? "png"
        : contentType === "image/webp"
          ? "webp"
          : "jpg";
    const key = `${prefix}/${randomUUID()}.${ext}`;
    await putObject(key, bytes, contentType);
    return key;
  } catch (e) {
    // 폴백: 업로드 실패해도 캡처는 보존. 단, 무음 열화 방지를 위해 운영 신호는 남긴다.
    console.warn("[storage] 업로드 실패 → dataURL 폴백:", e instanceof Error ? e.message : e);
    return dataUrl;
  }
}

/** S3 클라이언트 소켓을 해제한다(스크립트/테스트 종료 시 keep-alive 핸들 정리). */
export function closeStorage(): void {
  if (_client) {
    _client.destroy();
    _client = null;
    _clientKey = "";
  }
}

/**
 * 저장 참조(키 또는 dataURL) → 화면에 표시 가능한 URL.
 *  - dataURL 이면 그대로 (레거시/폴백 데이터 호환)
 *  - 키이면 presigned/public URL 로 해석
 *  - 해석 실패 시 null
 */
export async function resolveImageUrl(
  ref: string | null | undefined,
  expiresInSeconds = 3600,
): Promise<string | null> {
  if (!ref) return null;
  if (isDataUrl(ref)) return ref;
  try {
    return await getObjectUrl(ref, expiresInSeconds);
  } catch {
    return null;
  }
}
