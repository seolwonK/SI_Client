import { test } from "node:test";
import assert from "node:assert/strict";
import { convertToDesignDoc } from "../src/convert";
import { designDoc, type SnapshotNode } from "@si/shared";

// flex 컨테이너(흰 배경+보더+라운드) > [버튼(인디고+라운드) > 텍스트 "결제", 이미지]
const fixture: SnapshotNode = {
  tag: "div",
  role: "element",
  rect: { x: 0, y: 0, w: 400, h: 80 },
  computed: {
    display: "flex",
    "flex-direction": "row",
    gap: "8px",
    "align-items": "center",
    "justify-content": "flex-start",
    "padding-top": "16px",
    "padding-right": "16px",
    "padding-bottom": "16px",
    "padding-left": "16px",
    "background-color": "rgb(255, 255, 255)",
    "border-top-width": "1px",
    "border-top-style": "solid",
    "border-top-color": "rgb(200, 200, 200)",
    "border-top-left-radius": "8px",
    "border-top-right-radius": "8px",
    "border-bottom-right-radius": "8px",
    "border-bottom-left-radius": "8px",
  },
  children: [
    {
      tag: "button",
      role: "element",
      rect: { x: 16, y: 16, w: 100, h: 40 },
      computed: {
        display: "flex",
        "flex-direction": "row",
        "background-color": "rgb(79, 70, 229)",
        "border-top-left-radius": "6px",
        "border-top-right-radius": "6px",
        "border-bottom-right-radius": "6px",
        "border-bottom-left-radius": "6px",
      },
      children: [
        {
          tag: "#text",
          role: "text",
          text: "결제",
          rect: { x: 24, y: 26, w: 40, h: 20 },
          computed: {
            color: "rgb(255, 255, 255)",
            "font-family": "Pretendard",
            "font-size": "16px",
            "font-weight": "600",
            "line-height": "20px",
            "text-align": "left",
          },
          children: [],
        },
      ],
    },
    {
      tag: "img",
      role: "image",
      rect: { x: 336, y: 16, w: 48, h: 48 },
      computed: {
        "border-top-left-radius": "24px",
        "border-top-right-radius": "24px",
        "border-bottom-right-radius": "24px",
        "border-bottom-left-radius": "24px",
      },
      attrs: { src: "https://cdn.example.com/logo.png", alt: "logo" },
      children: [],
    },
  ],
};

test("converts flex container to auto-layout frame", () => {
  const doc = convertToDesignDoc(fixture, "테스트");
  assert.equal(doc.name, "테스트");
  assert.equal(doc.root.type, "frame");
  assert.ok(doc.root.autoLayout, "autoLayout 존재");
  assert.equal(doc.root.autoLayout!.dir, "row");
  assert.equal(doc.root.autoLayout!.gap, 8);
  assert.equal(doc.root.autoLayout!.paddingLeft, 16);
  assert.equal(doc.root.autoLayout!.align, "center");
});

test("maps background/border/radius to fills/strokes/radius", () => {
  const doc = convertToDesignDoc(fixture);
  assert.ok(doc.root.fills?.some((f) => f.type === "SOLID" && /255/.test(f.color ?? "")), "흰 배경 SOLID fill");
  assert.equal(doc.root.strokes?.length, 1);
  assert.equal(doc.root.strokes![0]!.width, 1);
  assert.equal(doc.root.radius?.tl, 8);
});

test("button child: frame with indigo fill + radius + relative coords", () => {
  const doc = convertToDesignDoc(fixture);
  const btn = doc.root.children![0]!;
  assert.equal(btn.type, "frame");
  assert.ok(btn.fills?.some((f) => f.color?.includes("79")), "인디고 fill");
  assert.equal(btn.radius?.tl, 6);
  assert.equal(btn.x, 16); // 16 - 0 (root origin)
});

test("text node: type text with typography + fill + relative to button", () => {
  const doc = convertToDesignDoc(fixture);
  const txt = doc.root.children![0]!.children![0]!;
  assert.equal(txt.type, "text");
  assert.equal(txt.text, "결제");
  assert.equal(txt.typography?.fontSize, 16);
  assert.ok(txt.fills?.some((f) => f.type === "SOLID"));
  assert.equal(txt.x, 8); // 24 - 16 (button origin)
});

test("image node: type image with image fill", () => {
  const doc = convertToDesignDoc(fixture);
  const img = doc.root.children![1]!;
  assert.equal(img.type, "image");
  assert.equal(img.imageUrl, "https://cdn.example.com/logo.png");
  assert.ok(img.fills?.some((f) => f.type === "IMAGE"));
  assert.equal(img.radius?.tl, 24);
});

test("output validates against the DesignDoc zod schema", () => {
  const doc = convertToDesignDoc(fixture);
  assert.doesNotThrow(() => designDoc.parse(doc));
});
