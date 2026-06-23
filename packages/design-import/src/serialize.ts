/// <reference lib="dom" />
import type { PageSnapshot, SnapshotNode } from "@si/shared";

/**
 * 브라우저에서 실행되는 self-contained 직렬화기.
 * Playwright `page.evaluate(serializePage, selector)` 로 주입 실행되므로
 * 모듈 스코프(import 값)를 참조하지 않는다(타입 import 만 사용, 런타임 erase).
 * getComputedStyle + getBoundingClientRect 로 형상+스타일을 추출(스크린샷 아님).
 */
export function serializePage(rootSelector?: string): PageSnapshot {
  const STYLE_KEYS = [
    "display", "position", "flex-direction", "flex-wrap", "gap",
    "justify-content", "align-items",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "background-color", "background-image", "background-size",
    "border-top-width", "border-top-style", "border-top-color",
    "border-top-left-radius", "border-top-right-radius",
    "border-bottom-right-radius", "border-bottom-left-radius",
    "box-shadow", "opacity",
    "color", "font-family", "font-size", "font-weight",
    "line-height", "letter-spacing", "text-align",
  ];

  const MAX_NODES = 4000;
  let count = 0;

  function pickStyles(cs: CSSStyleDeclaration): Record<string, string> {
    const out: Record<string, string> = {};
    for (const k of STYLE_KEYS) out[k] = cs.getPropertyValue(k);
    return out;
  }

  function textRect(node: Text): { x: number; y: number; w: number; h: number } {
    try {
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    } catch {
      return { x: 0, y: 0, w: 0, h: 0 };
    }
  }

  function walk(el: Element): SnapshotNode | null {
    if (count >= MAX_NODES) return null;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return null;
    count++;

    const r = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const role: SnapshotNode["role"] = tag === "img" ? "image" : "element";
    const node: SnapshotNode = {
      tag,
      role,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      computed: pickStyles(cs),
      attrs: {},
      children: [],
    };
    if (tag === "img") {
      node.attrs!.src = el.getAttribute("src") ?? "";
      node.attrs!.alt = el.getAttribute("alt") ?? "";
    }
    if (tag === "svg") {
      node.attrs!.outerHTML = el.outerHTML.slice(0, 4000);
    }

    for (const child of Array.from(el.childNodes)) {
      if (count >= MAX_NODES) break;
      if (child.nodeType === 1) {
        const c = walk(child as Element);
        if (c) node.children.push(c);
      } else if (child.nodeType === 3) {
        const t = (child.textContent ?? "").replace(/\s+/g, " ").trim();
        if (t) {
          const tr = textRect(child as Text);
          node.children.push({
            tag: "#text",
            role: "text",
            text: t,
            rect: tr,
            // 텍스트는 부모의 폰트 계열 computed 를 상속해 들고 간다
            computed: {
              color: cs.color,
              "font-family": cs.fontFamily,
              "font-size": cs.fontSize,
              "font-weight": cs.fontWeight,
              "line-height": cs.lineHeight,
              "letter-spacing": cs.letterSpacing,
              "text-align": cs.textAlign,
            },
            children: [],
          });
        }
      }
    }
    return node;
  }

  const rootEl =
    (rootSelector ? document.querySelector(rootSelector) : null) ?? document.body;
  const root = walk(rootEl) ?? {
    tag: rootEl.tagName.toLowerCase(),
    role: "element",
    rect: { x: 0, y: 0, w: 0, h: 0 },
    computed: {},
    children: [],
  };

  return {
    url: location.href,
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio || 1 },
    root,
  };
}
