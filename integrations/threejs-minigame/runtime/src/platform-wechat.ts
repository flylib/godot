import { localPath } from "./contract";
import type { Insets, Ui } from "./ui";
/** Own just the first, on-screen WX canvas. Do not create another visible canvas. */
export function createWechatHost(wx: any, scope: any) {
  if (!wx?.createCanvas || !wx?.getFileSystemManager) throw new Error("native WeChat Mini Game APIs unavailable");
  const native = wx.createCanvas();
  if (!native) throw new Error("wx.createCanvas failed");
  // Three.js needs the event method shape even when wx native Canvas lacks it.
  // Do not fake context restoration. Use the native context events when offered;
  // the frame loop also checks isContextLost and fails closed otherwise.
  const canvas = {
    get width() { return native.width; },
    set width(v) { native.width = v; },
    get height() { return native.height; },
    set height(v) { native.height = v; },
    style: {},
    getContext: (...args: any[]) => native.getContext(...args),
    addEventListener: (...args: any[]) => native.addEventListener?.(...args),
    removeEventListener: (...args: any[]) => native.removeEventListener?.(...args),
  };
  const gl = native.getContext?.("webgl2", { alpha: false, antialias: true, depth: true, stencil: false, preserveDrawingBuffer: false });
  if (!gl || typeof gl.texImage3D !== "function" || typeof gl.createVertexArray !== "function" || typeof gl.drawBuffers !== "function") {
    throw new Error("WebGL2 not supported by this device/WeChat runtime (r188 requires WebGL2)");
  }
  const fs = wx.getFileSystemManager();
  const request = native.requestAnimationFrame?.bind(native) ?? scope.requestAnimationFrame?.bind(scope);
  const cancel = native.cancelAnimationFrame?.bind(native) ?? scope.cancelAnimationFrame?.bind(scope);
  if (!request || !cancel) throw new Error("WeChat request/cancelAnimationFrame unavailable");
  const readBytes = (path: string): Promise<ArrayBuffer> => {
    const filePath = localPath(path);
    return new Promise((resolve, reject) => {
      fs.readFile({
        filePath,
        success: ({ data }: any) => data instanceof ArrayBuffer ? resolve(data) : reject(new Error("non-binary response: " + filePath)),
        fail: (err: any) => reject(new Error("Cannot read " + filePath + ": " + (err?.errMsg ?? "unknown error"))),
      });
    });
  };
  const readImage = (path: string): Promise<any> => {
    const filePath = localPath(path);
    if (!/^assets\/[A-Za-z0-9_./-]+\.(png|jpe?g)$/i.test(filePath)) return Promise.reject(new Error("unsupported local image path"));
    if (!wx.createImage) return Promise.reject(new Error("wx.createImage unavailable"));
    return new Promise((resolve, reject) => {
      const image = wx.createImage();
      const cleanup = () => { image.onload = null; image.onerror = null; clearTimeout(timer); };
      const timer = setTimeout(() => { cleanup(); reject(new Error("image load timed out: " + filePath)); }, 10000);
      image.onload = () => { cleanup(); image.width > 0 && image.height > 0 ? resolve(image) : reject(new Error("image has no dimensions: " + filePath)); };
      image.onerror = () => { cleanup(); reject(new Error("image load failed: " + filePath)); };
      image.src = filePath;
    });
  };
  const size = () => {
    const info = wx.getWindowInfo?.() ?? wx.getSystemInfoSync?.();
    if (!info || !(info.windowWidth > 0 && info.windowHeight > 0)) throw new Error("invalid wx window size");
    return { width: info.windowWidth, height: info.windowHeight, dpr: Math.max(1, Math.min(2, info.pixelRatio || 1)), insets: safeInsets(info, wx.getMenuButtonBoundingClientRect?.()) };
  };
  let sheet: any;
  /** An off-screen 2D canvas for the UI: every wx.createCanvas after the first is off screen. Made when needed, then reused. */
  const uiCanvas = () => {
    sheet ??= wx.createCanvas();
    if (!sheet) throw new Error("wx.createCanvas failed for the UI");
    return sheet;
  };
  return { native, canvas, gl, request, cancel, readBytes, readImage, size, uiCanvas };
}
/** `menu` is the button in the top right corner; DevTools returns an empty object for it, and some phones zeros. */
export function safeInsets(info: any, menu: any): Insets {
  const { windowWidth: width, windowHeight: height, safeArea: s } = info;
  const safe = s && s.right > s.left && s.bottom > s.top ? s : { left: 0, top: info.statusBarHeight || 0, right: width, bottom: height };
  const clamp = (v: number) => Number.isFinite(v) ? Math.max(0, v) : 0;
  const top = clamp(safe.top);
  return { left: clamp(safe.left), top: menu?.height > 0 && menu.bottom > top ? menu.bottom + 4 : top + 40, right: clamp(width - safe.right), bottom: clamp(height - safe.bottom) };
}
/** Gives each finger to the UI or to the scene when it goes down, and keeps it there until it is lifted. */
export function createTouchRouter(getUi: () => Ui | undefined) {
  const owned = new Set<number>();
  const finger = (t: any): number => t.identifier ?? 0;
  const x = (t: any) => Number(t.clientX ?? t.pageX), y = (t: any) => Number(t.clientY ?? t.pageY);
  /** Returns the event as the scene should see it, or null if it is none of its business. */
  const route = (kind: "start" | "move" | "end" | "cancel", e: any): any => {
    const ui = getUi(), touches = [...e.touches ?? []], changed = [...(e.changedTouches?.length ? e.changedTouches : kind === "start" || kind === "move" ? touches : [])];
    if (kind === "start") for (const t of changed) { owned.delete(finger(t)); if (ui?.press(finger(t), x(t), y(t))) owned.add(finger(t)); }
    const mine = changed.filter(t => owned.has(finger(t)));
    const forScene = mine.length && mine.length === changed.length ? null
      : owned.size ? { touches: touches.filter(t => !owned.has(finger(t))), changedTouches: changed.filter(t => !owned.has(finger(t))) } : e;
    if (!changed.length && (kind === "cancel" || (kind === "end" && !touches.length))) reset(); // Nobody says which finger, so none taps.
    for (const t of mine) {
      if (kind === "move") ui?.move(finger(t), x(t), y(t));
      else if (kind === "end" || kind === "cancel") {
        owned.delete(finger(t));
        if (kind === "end") ui?.release(finger(t), x(t), y(t)); else ui?.cancel(finger(t));
      }
    }
    return forScene;
  };
  const reset = () => { owned.clear(); getUi()?.cancel(); };
  return { route, reset };
}
export function ndc(x: number, y: number, width: number, height: number): [number, number] {
  return [2 * x / width - 1, 1 - 2 * y / height];
}
/** Follows the first finger; others are ignored until it is lifted. */
export function createPointerTracker(send: (kind: "press" | "drag" | "release", x: number, y: number, dx: number, dy: number) => void) {
  let active: { id: number; x: number; y: number } | null = null;
  const point = (list: any, id?: number) => {
    const p = [...(list ?? [])].find((t: any) => id === undefined || (t.identifier ?? 0) === id);
    const x = Number(p?.clientX ?? p?.pageX), y = Number(p?.clientY ?? p?.pageY);
    return Number.isFinite(x) && Number.isFinite(y) ? { id: p.identifier ?? 0, x, y } : null;
  };
  const release = (at: { x: number; y: number } | null) => {
    const last = active; active = null;
    if (last) { const { x, y } = at ?? last; send("release", x, y, x - last.x, y - last.y); }
  };
  return {
    start(e: any) {
      if (active) return;
      active = point(e.changedTouches?.length ? e.changedTouches : e.touches);
      if (active) send("press", active.x, active.y, 0, 0);
    },
    move(e: any) {
      const p = active && (point(e.changedTouches, active.id) ?? point(e.touches, active.id));
      if (!active || !p || (p.x === active.x && p.y === active.y)) return;
      const { x, y } = active; active = p;
      send("drag", p.x, p.y, p.x - x, p.y - y);
    },
    end(e: any) {
      const p = active && point(e.changedTouches, active.id);
      if (p) release(p); else if (!e.touches?.length) release(null);
    },
    cancel() { release(null); },
  };
}
/**
 * One finger, <=12 CSS px and <=500ms. Do not invent a click on cancelled or multi-touch gestures.
 * `onStart` finds what is under the finger when it goes down: a moving target may be gone when it is lifted.
 */
export function createTapRecognizer<T>(onStart: (x: number, y: number) => T, onTap: (target: T) => void, now = Date.now) {
  let active: { id: number; x: number; y: number; at: number; target: T } | null = null;
  const pos = (p: any) => ({ x: Number(p?.clientX ?? p?.pageX), y: Number(p?.clientY ?? p?.pageY) });
  const start = (e: any) => {
    if (e.touches?.length !== 1) { active = null; return; }
    const p = e.touches[0], { x, y } = pos(p);
    if (!Number.isFinite(x) || !Number.isFinite(y)) { active = null; return; }
    active = { id: p.identifier ?? 0, x, y, at: now(), target: onStart(x, y) };
  };
  const move = (e: any) => {
    if (!active || e.touches?.length !== 1) { active = null; return; }
    const p = e.touches[0], q = pos(p);
    if ((p.identifier ?? 0) !== active.id || !Number.isFinite(q.x) || !Number.isFinite(q.y) || Math.hypot(q.x - active.x, q.y - active.y) > 12) active = null;
  };
  const end = (e: any) => {
    const last = active; active = null;
    if (!last || (e.touches?.length ?? 0) !== 0 || now() - last.at > 500 || e.changedTouches?.length !== 1) return;
    const p = e.changedTouches[0], q = pos(p);
    if ((p.identifier ?? 0) !== last.id || !Number.isFinite(q.x) || !Number.isFinite(q.y) || Math.hypot(q.x - last.x, q.y - last.y) > 12) return;
    onTap(last.target);
  };
  return { start, move, end, cancel: () => { active = null; } };
}
