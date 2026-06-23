import type { TenantSql } from "@si/db";

export interface NotifyEvent {
  audience: "INTERNAL" | "ORG";
  organizationId?: string | null;
  title: string;
  body?: string;
  requestId?: string | null;
}

/** 알림 채널 어댑터 인터페이스 */
export interface NotificationChannel {
  name: string;
  isConfigured(): boolean;
  send(tenantId: string, ev: NotifyEvent): Promise<void>;
}

// ── 외부 라이브 채널: 외부 크레덴셜 필요로 현재 미연동(BLOCKED). 인터페이스/스텁만 제공. ──
const emailChannel: NotificationChannel = {
  name: "email",
  isConfigured: () => Boolean(process.env.SMTP_URL),
  async send() {
    // TODO(BLOCKED): SMTP_URL 설정 시 nodemailer 등으로 메일 전송
  },
};
const kakaoChannel: NotificationChannel = {
  name: "kakao",
  isConfigured: () => Boolean(process.env.KAKAO_API_KEY),
  async send() {
    // TODO(BLOCKED): KAKAO_API_KEY 설정 시 알림톡 전송
  },
};

const externalChannels: NotificationChannel[] = [emailChannel, kakaoChannel];

/**
 * 알림 발행: 인앱(DB) 저장 + 설정된 외부 채널 전송.
 * 트랜잭션(tx) 내에서 호출해 요청 변경과 원자적으로 기록한다.
 * 외부 채널은 크레덴셜이 없으면 자동 skip (요청 흐름을 막지 않음).
 */
export async function notify(
  tx: TenantSql,
  tenantId: string,
  ev: NotifyEvent,
): Promise<void> {
  await tx`
    INSERT INTO notification (tenant_id, organization_id, audience, title, body, request_id)
    VALUES (${tenantId}::uuid, ${ev.organizationId ?? null}::uuid, ${ev.audience},
            ${ev.title}, ${ev.body ?? null}, ${ev.requestId ?? null}::uuid)
  `;
  for (const ch of externalChannels) {
    if (!ch.isConfigured()) continue;
    try {
      await ch.send(tenantId, ev);
    } catch (err) {
      console.error(`[notify:${ch.name}] 전송 실패:`, err);
    }
  }
}
