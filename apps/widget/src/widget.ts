import { finder } from "@medv/finder";
import { toJpeg, toCanvas } from "html-to-image";
import type { ElementCapturePayload, WidgetSubmitInput } from "@si/shared";

// ── 설정 (스크립트 태그 data-* 또는 window.SI_WIDGET) ──
const script = document.currentScript as HTMLScriptElement | null;
const cfg = (window as unknown as { SI_WIDGET?: { key?: string; portal?: string } }).SI_WIDGET ?? {};
const WIDGET_KEY = script?.getAttribute("data-widget-key") ?? cfg.key ?? "";
const PORTAL =
  script?.getAttribute("data-portal") ??
  cfg.portal ??
  new URL(script?.src ?? location.href).origin;

const STYLE_PROPS = [
  "color", "backgroundColor", "fontSize", "fontFamily", "fontWeight",
  "padding", "margin", "width", "height", "borderRadius", "border",
] as const;

const PIXEL_RATIO = Math.min(2, window.devicePixelRatio || 1); // 용량 억제
const JPEG_QUALITY = 0.85;

let selecting = false;
let regionActive = false;
let hostEl: HTMLDivElement | null = null; // 위젯 자체 컨테이너(스크린샷에서 제외)
let shadow: ShadowRoot | null = null;
let panelHost: HTMLDivElement | null = null; // 패널 전용 컨테이너(런처와 분리)
let overlay: HTMLDivElement | null = null;

// ── 메인 문서 하이라이트/영역 오버레이 (Shadow DOM 밖: overflow 잘림 회피) ──
function ensureOverlay(): HTMLDivElement {
  if (overlay) return overlay;
  const el = document.createElement("div");
  el.style.cssText =
    "position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #4f46e5;" +
    "background:rgba(79,70,229,.12);border-radius:3px;display:none;";
  document.body.appendChild(el);
  overlay = el;
  return el;
}

function moveOverlay(rect: { left: number; top: number; width: number; height: number }) {
  const el = ensureOverlay();
  el.style.display = "block";
  el.style.left = rect.left + "px";
  el.style.top = rect.top + "px";
  el.style.width = rect.width + "px";
  el.style.height = rect.height + "px";
}

function hideOverlay() {
  if (overlay) overlay.style.display = "none";
}

// ── 스크린샷 (클라이언트측, html-to-image) ──
/** 위젯 자체 UI 를 잠시 숨기고 작업 → 스크린샷에 위젯이 찍히지 않도록 */
async function withWidgetHidden<T>(fn: () => Promise<T>): Promise<T> {
  const prevHost = hostEl?.style.display ?? "";
  const prevOverlay = overlay?.style.display ?? "";
  if (hostEl) hostEl.style.display = "none";
  hideOverlay();
  try {
    return await fn();
  } finally {
    if (hostEl) hostEl.style.display = prevHost;
    if (overlay) overlay.style.display = prevOverlay;
  }
}

/** 선택 요소 캡처 → JPEG dataURL (실패 시 undefined: 스크린샷 없이도 제출 가능) */
async function captureElementShot(el: Element): Promise<string | undefined> {
  try {
    return await withWidgetHidden(() =>
      toJpeg(el as HTMLElement, { quality: JPEG_QUALITY, pixelRatio: PIXEL_RATIO, cacheBust: false }),
    );
  } catch (e) {
    console.warn("[si-widget] 요소 스크린샷 실패:", e);
    return undefined;
  }
}

/** 영역(뷰포트 좌표) 캡처 → 문서 전체 렌더 후 캔버스로 region crop → JPEG dataURL */
async function captureRegionShot(rect: {
  left: number;
  top: number;
  width: number;
  height: number;
}): Promise<string | undefined> {
  try {
    return await withWidgetHidden(async () => {
      // documentElement(html) 기준 캡처 → 그 원점이 문서 좌표(0,0)와 일치해
      // (clientRect + scroll) 로 계산한 crop 좌표가 body margin 영향 없이 맞아떨어진다.
      const full = await toCanvas(document.documentElement, { pixelRatio: PIXEL_RATIO, cacheBust: false });
      const sx = (rect.left + window.scrollX) * PIXEL_RATIO;
      const sy = (rect.top + window.scrollY) * PIXEL_RATIO;
      const sw = Math.max(1, rect.width * PIXEL_RATIO);
      const sh = Math.max(1, rect.height * PIXEL_RATIO);
      const out = document.createElement("canvas");
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext("2d");
      if (!ctx) return undefined;
      ctx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
      return out.toDataURL("image/jpeg", JPEG_QUALITY);
    });
  } catch (e) {
    console.warn("[si-widget] 영역 스크린샷 실패:", e);
    return undefined;
  }
}

// ── 메타데이터 추출 ──
function xpathOf(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node.nodeType === 1 && node !== document.documentElement) {
    let idx = 1;
    let sib = node.previousElementSibling;
    while (sib) {
      if (sib.tagName === node.tagName) idx++;
      sib = sib.previousElementSibling;
    }
    parts.unshift(`${node.tagName.toLowerCase()}[${idx}]`);
    node = node.parentElement;
  }
  return "/html/" + parts.join("/");
}

function humanPath(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  let depth = 0;
  while (node && depth < 4) {
    let label = node.tagName.toLowerCase();
    if (node.id) label += `#${node.id}`;
    else if (typeof node.className === "string" && node.className.trim())
      label += `.${node.className.trim().split(/\s+/)[0]}`;
    parts.unshift(label);
    node = node.parentElement;
    depth++;
  }
  return parts.join(" > ");
}

function camelToKebab(s: string): string {
  return s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
}

function extract(el: Element): ElementCapturePayload {
  const rect = el.getBoundingClientRect();
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const styles: Record<string, string> = {};
  const cs = getComputedStyle(el);
  for (const p of STYLE_PROPS) styles[p] = cs.getPropertyValue(camelToKebab(p));

  let selector = "";
  try {
    selector = finder(el as HTMLElement);
  } catch {
    selector = el.tagName.toLowerCase();
  }

  return {
    pageUrl: location.href,
    cssSelector: selector,
    xpath: xpathOf(el),
    textSnippet: (el.textContent ?? "").trim().slice(0, 200),
    boundingBoxPct: {
      xPct: (rect.left / w) * 100,
      yPct: (rect.top / h) * 100,
      wPct: (rect.width / w) * 100,
      hPct: (rect.height / h) * 100,
    },
    viewport: { w, h, dpr: window.devicePixelRatio || 1, scrollX: window.scrollX, scrollY: window.scrollY },
    computedStyles: styles,
    outerHtmlSnippet: el.outerHTML.slice(0, 2000),
    domPathHumanized: humanPath(el),
  };
}

/** 영역 선택용 페이로드 (단일 요소 없음 → 셀렉터/XPath 생략, 퍼센트 박스만) */
function regionPayload(rect: { left: number; top: number; width: number; height: number }): ElementCapturePayload {
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  return {
    pageUrl: location.href,
    textSnippet: "(영역 선택)",
    boundingBoxPct: {
      xPct: (rect.left / w) * 100,
      yPct: (rect.top / h) * 100,
      wPct: (rect.width / w) * 100,
      hPct: (rect.height / h) * 100,
    },
    viewport: { w, h, dpr: window.devicePixelRatio || 1, scrollX: window.scrollX, scrollY: window.scrollY },
    domPathHumanized: "선택한 화면 영역",
  };
}

// ── 요소 선택 모드 ──
function onMove(e: MouseEvent) {
  if (!selecting) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  if (el && el !== overlay) moveOverlay(el.getBoundingClientRect());
}

function onClick(e: MouseEvent) {
  if (!selecting) return;
  e.preventDefault();
  e.stopPropagation();
  const el = document.elementFromPoint(e.clientX, e.clientY);
  stopSelecting();
  if (el && el !== overlay) {
    const capture = extract(el);
    void captureElementShot(el).then((shot) => openPanel(capture, shot));
  }
}

function startSelecting() {
  selecting = true;
  document.addEventListener("mousemove", onMove, true);
  document.addEventListener("click", onClick, true);
  document.body.style.cursor = "crosshair";
}
function stopSelecting() {
  selecting = false;
  document.removeEventListener("mousemove", onMove, true);
  document.removeEventListener("click", onClick, true);
  document.body.style.cursor = "";
  hideOverlay();
}

// ── 영역(rubber-band) 선택 모드 ──
let regionStart: { x: number; y: number } | null = null;

function regionRect(e: MouseEvent) {
  const sx = regionStart!.x;
  const sy = regionStart!.y;
  return {
    left: Math.min(sx, e.clientX),
    top: Math.min(sy, e.clientY),
    width: Math.abs(e.clientX - sx),
    height: Math.abs(e.clientY - sy),
  };
}

function onRegionDown(e: MouseEvent) {
  if (!regionActive) return;
  e.preventDefault();
  regionStart = { x: e.clientX, y: e.clientY };
  moveOverlay({ left: e.clientX, top: e.clientY, width: 0, height: 0 });
}

function onRegionMove(e: MouseEvent) {
  if (!regionActive || !regionStart) return;
  moveOverlay(regionRect(e));
}

function onRegionUp(e: MouseEvent) {
  if (!regionActive || !regionStart) return;
  const rect = regionRect(e);
  stopRegion();
  if (rect.width < 8 || rect.height < 8) return; // 너무 작으면 무시
  const capture = regionPayload(rect);
  void captureRegionShot(rect).then((shot) => openPanel(capture, shot));
}

function startRegion() {
  regionActive = true;
  regionStart = null;
  document.addEventListener("mousedown", onRegionDown, true);
  document.addEventListener("mousemove", onRegionMove, true);
  document.addEventListener("mouseup", onRegionUp, true);
  document.body.style.cursor = "crosshair";
}
function stopRegion() {
  regionActive = false;
  regionStart = null;
  document.removeEventListener("mousedown", onRegionDown, true);
  document.removeEventListener("mousemove", onRegionMove, true);
  document.removeEventListener("mouseup", onRegionUp, true);
  document.body.style.cursor = "";
  hideOverlay();
}

// ── 제출 패널 (Shadow DOM, 전용 컨테이너) ──
function closePanel() {
  if (panelHost) panelHost.innerHTML = "";
}

function openPanel(capture: ElementCapturePayload, screenshotDataUrl?: string) {
  if (!panelHost) return;
  const withShot: ElementCapturePayload = screenshotDataUrl ? { ...capture, screenshotDataUrl } : capture;
  panelHost.innerHTML = `
    <div class="panel">
      <div class="title">수정 요청 보내기</div>
      <div class="hint">${escapeHtml(capture.domPathHumanized ?? "")}</div>
      ${screenshotDataUrl ? `<img class="shot" src="${escapeHtml(screenshotDataUrl)}" alt="캡처 미리보기" />` : ""}
      <input id="t" placeholder="제목 (예: 이 버튼 색상 변경)" />
      <textarea id="c" placeholder="원하는 변경 내용을 적어주세요"></textarea>
      <div class="row"><button id="cancel">취소</button><button id="send">보내기</button></div>
      <div id="msg"></div>
    </div>`;
  const $ = (id: string) => panelHost!.querySelector("#" + id) as HTMLElement;
  ($("t") as HTMLInputElement).value = (capture.textSnippet ?? "").slice(0, 60);
  $("cancel").onclick = closePanel;
  $("send").onclick = async () => {
    const title = ($("t") as HTMLInputElement).value.trim() || "화면 요청";
    const comment = ($("c") as HTMLTextAreaElement).value.trim();
    const body: WidgetSubmitInput = { widgetKey: WIDGET_KEY, title, comment, capture: withShot };
    $("msg").textContent = "전송 중...";
    try {
      const res = await fetch(`${PORTAL}/api/widget/captures`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      $("msg").textContent = res.ok ? "요청이 접수되었습니다." : "전송 실패";
      if (res.ok) setTimeout(closePanel, 1500);
    } catch {
      $("msg").textContent = "네트워크 오류";
    }
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function applyStyles(root: ShadowRoot) {
  const style = document.createElement("style");
  style.textContent = `
    .launch{position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#4f46e5;color:#fff;
      border:none;border-radius:999px;padding:10px 16px;font-size:14px;font-family:system-ui,sans-serif;
      cursor:pointer;box-shadow:0 4px 14px rgba(79,70,229,.4)}
    .menu{position:fixed;right:16px;bottom:64px;z-index:2147483647;display:none;flex-direction:column;gap:6px;
      background:#fff;border:1px solid #e2e8f0;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.15);padding:8px;
      font-family:system-ui,sans-serif}
    .menu.open{display:flex}
    .menu button{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:8px 12px;font-size:13px;
      cursor:pointer;text-align:left;white-space:nowrap}
    .menu button:hover{background:#f1f5f9}
    .panel{position:fixed;right:16px;bottom:64px;width:300px;background:#fff;border:1px solid #e2e8f0;
      border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.15);padding:14px;font-family:system-ui,sans-serif;z-index:2147483647}
    .title{font-weight:700;font-size:14px;color:#0f172a;margin-bottom:4px}
    .hint{font-size:11px;color:#64748b;margin-bottom:8px;word-break:break-all}
    .shot{display:block;width:100%;max-height:160px;object-fit:contain;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:8px;background:#f8fafc}
    input,textarea{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:8px;padding:6px 8px;font-size:13px;margin-bottom:8px}
    textarea{min-height:70px;resize:vertical}
    .row{display:flex;gap:8px;justify-content:flex-end}
    .row button{border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;border:1px solid #cbd5e1;background:#fff}
    #send{background:#4f46e5;color:#fff;border-color:#4f46e5}
    #msg{font-size:12px;color:#475569;margin-top:6px}`;
  root.appendChild(style);
}

// ── 부트스트랩: 플로팅 런처 + 모드 메뉴 ──
function boot() {
  if (!WIDGET_KEY) {
    console.warn("[si-widget] data-widget-key 가 없습니다.");
    return;
  }
  hostEl = document.createElement("div");
  document.body.appendChild(hostEl);
  const root = hostEl.attachShadow({ mode: "closed" });
  shadow = root;
  applyStyles(root);

  const launch = document.createElement("button");
  launch.className = "launch";
  launch.textContent = "수정요청";

  const menu = document.createElement("div");
  menu.className = "menu";
  const pickBtn = document.createElement("button");
  pickBtn.textContent = "요소 선택";
  const regionBtn = document.createElement("button");
  regionBtn.textContent = "영역 선택";
  menu.append(pickBtn, regionBtn);

  panelHost = document.createElement("div");

  launch.onclick = () => menu.classList.toggle("open");
  pickBtn.onclick = () => {
    menu.classList.remove("open");
    closePanel();
    startSelecting();
  };
  regionBtn.onclick = () => {
    menu.classList.remove("open");
    closePanel();
    startRegion();
  };

  root.append(launch, menu, panelHost);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
