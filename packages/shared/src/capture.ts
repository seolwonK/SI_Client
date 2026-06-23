import { z } from "zod";

/** 반응형 안전 퍼센트 좌표 박스 */
export const boundingBoxPct = z.object({
  xPct: z.number(),
  yPct: z.number(),
  wPct: z.number(),
  hPct: z.number(),
});
export type BoundingBoxPct = z.infer<typeof boundingBoxPct>;

export const viewport = z.object({
  w: z.number(),
  h: z.number(),
  dpr: z.number(),
  scrollX: z.number(),
  scrollY: z.number(),
});
export type Viewport = z.infer<typeof viewport>;

/**
 * 위젯 → 포털 엘리먼트 캡처 페이로드 (Phase 2).
 * 트리플 앵커(셀렉터/XPath/텍스트) + 퍼센트 박스로 DOM 변경에도 재앵커 가능.
 */
export const elementCapturePayload = z.object({
  siteId: z.string().uuid().optional(),
  pageUrl: z.string().url(),
  cssSelector: z.string().max(2000).optional(),
  xpath: z.string().max(4000).optional(),
  textSnippet: z.string().max(2000).optional(),
  boundingBoxPct: boundingBoxPct.optional(),
  viewport: viewport.optional(),
  computedStyles: z.record(z.string(), z.string()).optional(),
  outerHtmlSnippet: z.string().max(20_000).optional(),
  domPathHumanized: z.string().max(1000).optional(),
  // 스크린샷은 presigned S3 업로드 후 s3Key 만 전달 (후속 S3 경로)
  screenshotS3Key: z.string().max(1024).optional(),
  // 클라이언트측 캡처(html-to-image) JPEG dataURL — MVP 저장 경로(S3 미구성). JPEG+pixelRatio 로 용량 억제.
  screenshotDataUrl: z.string().max(8_000_000).optional(),
});
export type ElementCapturePayload = z.infer<typeof elementCapturePayload>;

/** 위젯 캡처 제출 (요청 본문 + 캡처) */
export const widgetSubmitInput = z.object({
  widgetKey: z.string(),
  title: z.string().min(2).max(200),
  comment: z.string().max(10_000).default(""),
  capture: elementCapturePayload,
});
export type WidgetSubmitInput = z.infer<typeof widgetSubmitInput>;
