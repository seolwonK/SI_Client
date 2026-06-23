import { z } from "zod";

// ─────────────────────────────────────────────────────────────
// PageSnapshot — 실브라우저에서 직렬화한 DOM 형상+스타일 (스크린샷 아님)
// ─────────────────────────────────────────────────────────────
export const rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export type Rect = z.infer<typeof rect>;

export interface SnapshotNode {
  tag: string;
  role: "element" | "text" | "image";
  text?: string;
  rect: Rect;
  /** 선별된 computed styles (dash-case 키) */
  computed: Record<string, string>;
  attrs?: Record<string, string>;
  children: SnapshotNode[];
}
export const snapshotNode: z.ZodType<SnapshotNode> = z.lazy(() =>
  z.object({
    tag: z.string(),
    role: z.enum(["element", "text", "image"]),
    text: z.string().optional(),
    rect,
    computed: z.record(z.string(), z.string()),
    attrs: z.record(z.string(), z.string()).optional(),
    children: z.array(snapshotNode),
  }),
);

export const pageSnapshot = z.object({
  url: z.string(),
  viewport: z.object({ w: z.number(), h: z.number(), dpr: z.number() }),
  root: snapshotNode,
});
export type PageSnapshot = z.infer<typeof pageSnapshot>;

// ─────────────────────────────────────────────────────────────
// DesignDoc (IR) — 편집가능 디자인 객체. penpot/Figma 프리미티브와 1:1 대응 가능.
// ─────────────────────────────────────────────────────────────
export const fill = z.object({
  type: z.enum(["SOLID", "IMAGE", "GRADIENT"]),
  color: z.string().optional(), // #rrggbb / rgba
  opacity: z.number().optional(),
  imageUrl: z.string().optional(),
  scaleMode: z.enum(["FILL", "FIT"]).optional(),
  gradient: z.string().optional(), // 원본 CSS gradient 보존(베스트에포트)
});
export type Fill = z.infer<typeof fill>;

export const stroke = z.object({
  color: z.string(),
  width: z.number(),
  style: z.string().optional(),
  alignment: z.enum(["center", "inner", "outer"]).optional(),
});
export type Stroke = z.infer<typeof stroke>;

export const shadow = z.object({
  x: z.number(),
  y: z.number(),
  blur: z.number(),
  spread: z.number().optional(),
  color: z.string(),
});

export const cornerRadius = z.object({ tl: z.number(), tr: z.number(), br: z.number(), bl: z.number() });

export const autoLayout = z.object({
  dir: z.enum(["row", "col"]),
  wrap: z.boolean().optional(),
  gap: z.number().optional(),
  paddingTop: z.number().optional(),
  paddingRight: z.number().optional(),
  paddingBottom: z.number().optional(),
  paddingLeft: z.number().optional(),
  align: z.string().optional(), // align-items
  justify: z.string().optional(), // justify-content
});
export type AutoLayout = z.infer<typeof autoLayout>;

export const typography = z.object({
  fontFamily: z.string().optional(),
  fontSize: z.number().optional(),
  fontWeight: z.string().optional(),
  lineHeight: z.string().optional(),
  letterSpacing: z.string().optional(),
  textAlign: z.string().optional(),
  color: z.string().optional(),
});
export type Typography = z.infer<typeof typography>;

export interface DesignNode {
  type: "frame" | "text" | "image";
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fills?: Fill[];
  strokes?: Stroke[];
  radius?: z.infer<typeof cornerRadius>;
  shadows?: z.infer<typeof shadow>[];
  autoLayout?: AutoLayout;
  text?: string;
  typography?: Typography;
  imageUrl?: string;
  children?: DesignNode[];
}
export const designNode: z.ZodType<DesignNode> = z.lazy(() =>
  z.object({
    type: z.enum(["frame", "text", "image"]),
    name: z.string(),
    x: z.number(),
    y: z.number(),
    w: z.number(),
    h: z.number(),
    fills: z.array(fill).optional(),
    strokes: z.array(stroke).optional(),
    radius: cornerRadius.optional(),
    shadows: z.array(shadow).optional(),
    autoLayout: autoLayout.optional(),
    text: z.string().optional(),
    typography: typography.optional(),
    imageUrl: z.string().optional(),
    children: z.array(designNode).optional(),
  }),
);

export const designDoc = z.object({
  name: z.string(),
  root: designNode,
});
export type DesignDoc = z.infer<typeof designDoc>;
