import type {
  SnapshotNode,
  DesignDoc,
  DesignNode,
  Fill,
  Stroke,
  AutoLayout,
} from "@si/shared";

const px = (v?: string): number => (v ? parseFloat(v) || 0 : 0);

const isTransparent = (c?: string): boolean =>
  !c ||
  c === "transparent" ||
  c === "none" ||
  /rgba?\([^)]*,\s*0\s*\)$/.test(c.replace(/\s/g, ""));

function bgImageUrl(bg?: string): string | undefined {
  if (!bg || bg === "none") return undefined;
  const m = bg.match(/url\(["']?(.*?)["']?\)/);
  return m ? m[1] : undefined;
}

function corners(c: Record<string, string>) {
  const tl = px(c["border-top-left-radius"]);
  const tr = px(c["border-top-right-radius"]);
  const br = px(c["border-bottom-right-radius"]);
  const bl = px(c["border-bottom-left-radius"]);
  if (tl || tr || br || bl) return { tl, tr, br, bl };
  return undefined;
}

function parseShadows(boxShadow?: string) {
  if (!boxShadow || boxShadow === "none") return undefined;
  // 베스트에포트: 색상 + 최대 4개 px 오프셋
  const color = boxShadow.match(/(rgba?\([^)]*\)|#[0-9a-fA-F]{3,8})/)?.[1] ?? "rgba(0,0,0,0.2)";
  const nums = (boxShadow.match(/-?\d*\.?\d+px/g) ?? []).map((n) => parseFloat(n));
  const [x = 0, y = 0, blur = 0, spread = 0] = nums;
  return [{ x, y, blur, spread, color }];
}

function autoLayoutOf(c: Record<string, string>): AutoLayout | undefined {
  const display = c["display"] ?? "";
  if (!display.includes("flex")) return undefined;
  return {
    dir: (c["flex-direction"] ?? "row").startsWith("column") ? "col" : "row",
    wrap: c["flex-wrap"] === "wrap" || undefined,
    gap: px(c["gap"]) || undefined,
    paddingTop: px(c["padding-top"]) || undefined,
    paddingRight: px(c["padding-right"]) || undefined,
    paddingBottom: px(c["padding-bottom"]) || undefined,
    paddingLeft: px(c["padding-left"]) || undefined,
    align: c["align-items"] || undefined,
    justify: c["justify-content"] || undefined,
  };
}

function toDesignNode(n: SnapshotNode, originX: number, originY: number): DesignNode {
  const c = n.computed;
  const base = {
    x: Math.round(n.rect.x - originX),
    y: Math.round(n.rect.y - originY),
    w: Math.round(n.rect.w),
    h: Math.round(n.rect.h),
  };

  if (n.role === "text") {
    return {
      type: "text",
      name: (n.text ?? "텍스트").slice(0, 40),
      ...base,
      text: n.text ?? "",
      typography: {
        fontFamily: c["font-family"],
        fontSize: px(c["font-size"]) || undefined,
        fontWeight: c["font-weight"],
        lineHeight: c["line-height"],
        letterSpacing: c["letter-spacing"],
        textAlign: c["text-align"],
        color: c["color"],
      },
      fills: c["color"] && !isTransparent(c["color"]) ? [{ type: "SOLID", color: c["color"] }] : undefined,
    };
  }

  if (n.role === "image") {
    const src = n.attrs?.src;
    return {
      type: "image",
      name: n.attrs?.alt || "이미지",
      ...base,
      imageUrl: src || undefined,
      fills: src ? [{ type: "IMAGE", imageUrl: src, scaleMode: "FILL" }] : undefined,
      radius: corners(c),
    };
  }

  // frame
  const fills: Fill[] = [];
  if (!isTransparent(c["background-color"])) fills.push({ type: "SOLID", color: c["background-color"] });
  const burl = bgImageUrl(c["background-image"]);
  if (burl) {
    fills.push({ type: "IMAGE", imageUrl: burl, scaleMode: c["background-size"] === "contain" ? "FIT" : "FILL" });
  } else if (c["background-image"] && /gradient/.test(c["background-image"])) {
    fills.push({ type: "GRADIENT", gradient: c["background-image"] });
  }

  const strokes: Stroke[] = [];
  const bw = px(c["border-top-width"]);
  if (bw > 0 && c["border-top-style"] && c["border-top-style"] !== "none") {
    strokes.push({ color: c["border-top-color"] ?? "rgb(0,0,0)", width: bw, style: c["border-top-style"] });
  }

  return {
    type: "frame",
    name: n.tag,
    ...base,
    fills: fills.length ? fills : undefined,
    strokes: strokes.length ? strokes : undefined,
    radius: corners(c),
    shadows: parseShadows(c["box-shadow"]),
    autoLayout: autoLayoutOf(c),
    children: n.children.map((ch) => toDesignNode(ch, n.rect.x, n.rect.y)),
  };
}

/** PageSnapshot 의 한 노드(선택 서브트리)를 편집가능 DesignDoc 으로 변환 */
export function convertToDesignDoc(node: SnapshotNode, name = "임포트된 디자인"): DesignDoc {
  return { name, root: toDesignNode(node, node.rect.x, node.rect.y) };
}
