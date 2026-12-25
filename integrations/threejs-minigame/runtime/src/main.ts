import { BoxGeometry, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture, WebGLRenderer, REVISION } from "three";
import { installAbortController, installTextDecoder } from "./contract";
import { createGame, GameCodeError } from "./game";
import type { GameSession } from "./game";
import { disposeTree, loadLiteScene } from "./model";
import type { LiteScene } from "./model";
import { createPointerTracker, createTapRecognizer, createTouchRouter, createWechatHost, ndc } from "./platform-wechat";
import { createUi } from "./ui";
import type { Ui } from "./ui";

declare const wx: any;
declare const __LITE_MODE__: "primitive" | "texture" | "robot";
declare const GameGlobal: any;
/** Added by scripts/bundle.mjs: loads game/main.js. */
declare const __liteGame: () => any;
const scope: any = typeof globalThis !== "undefined" ? globalThis : GameGlobal;
const platform = typeof wx !== "undefined" ? wx : scope.wx;
const startAt = Date.now();
const state: any = { mode: __LITE_MODE__, revision: REVISION, status: "boot", frames: 0, taps: 0, clip: null, error: null, primitiveMs: null, playableMs: null };
const info = (event: string, details?: any) => console.info("[Godot Lite M0]", event, details ?? "");
scope.__THREE_LITE_M0__ = state;
installTextDecoder(scope);
installAbortController(scope);

function start() {
  let host: ReturnType<typeof createWechatHost> | undefined;
  let renderer: WebGLRenderer | undefined;
  let scene: Scene | undefined;
  let camera: PerspectiveCamera | undefined;
  let loaded: LiteScene | undefined;
  let session: GameSession | undefined;
  let ui: Ui | undefined;
  let frame: any = null;
  let active = true, stopped = false, last = 0;
  let winWidth = 1, winHeight = 1;
  let cube: Mesh | undefined;
  let pendingReady: (() => void) | null = null;
  let tapper: ReturnType<typeof createTapRecognizer<{ scene: LiteScene; object: any } | null>> | undefined;
  let pointer: ReturnType<typeof createPointerTracker> | undefined;
  const router = createTouchRouter(() => ui);
  const handlers: { off: string; fn: (...args: any[]) => void }[] = [];
  const bind = (on: string, off: string, fn: (...args: any[]) => void, required = false) => {
    if (!platform?.[on] || !platform?.[off]) {
      if (required) throw new Error("required WeChat callback unavailable: " + on + "/" + off);
      return;
    }
    platform[on](fn); handlers.push({ off, fn });
  };
  const pause = () => { active = false; last = 0; router.reset(); tapper?.cancel(); pointer?.cancel(); if (frame !== null) { host?.cancel(frame); frame = null; } };
  const teardown = () => {
    if (stopped) return;
    stopped = true; session?.end(); pause(); pendingReady = null;
    handlers.splice(0).forEach(h => platform?.[h.off]?.(h.fn));
    session?.dispose(); session = undefined;
    ui?.dispose(); ui = undefined;
    if (loaded) { loaded.dispose(); loaded = undefined; }
    else if (scene) { disposeTree(scene); scene.clear(); }
    renderer?.dispose();
    scene = undefined; camera = undefined; cube = undefined; renderer = undefined;
    state.disposed = true;
  };
  state.dispose = () => { teardown(); if (state.status !== "error") state.status = "disposed"; };
  function fail(err: unknown) {
    if (stopped) return;
    const fromGame = err instanceof GameCodeError, cause = fromGame ? err.original : err;
    const message = cause instanceof Error ? cause.message : String(cause);
    const title = fromGame ? "游戏代码出错" : state.playableMs === null ? "小游戏初始化失败" : "小游戏运行出错";
    state.status = "error"; state.error = message;
    console.error("[Godot Lite M0]", title + "：" + message);
    // On its own, so that DevTools shows the file and line in game/, also for TypeScript.
    if (cause instanceof Error) console.error(cause);
    teardown();
    // A WebGL2 capability error cannot be rendered on the unavailable GL context.
    platform?.showModal?.({ title, content: message.slice(0, 180), showCancel: false });
  }
  const resize = () => {
    if (!host || !renderer || !camera) return;
    const size = host.size();
    winWidth = size.width; winHeight = size.height;
    renderer.setPixelRatio(size.dpr);
    renderer.setSize(winWidth, winHeight, false);
    camera.aspect = winWidth / winHeight; camera.updateProjectionMatrix();
    ui?.layout(winWidth, winHeight, size.dpr, size.insets);
  };
  const checkFrame = () => {
    if (!host || !renderer || !scene || !camera) throw new Error("render state incomplete");
    if (host.gl.isContextLost?.()) throw new Error("WebGL context lost; relaunch required");
    renderer.render(scene, camera);
    state.drawCalls = renderer.info.render.calls;
    if (cube && renderer.info.render.calls < 1) throw new Error("no geometry drawn"); // A game may start with an empty screen.
    ui?.render(renderer);
    const glError = host.gl.getError();
    if (glError !== host.gl.NO_ERROR) throw new Error("WebGL draw failed with error " + glError);
  };
  const tick = (time: number) => {
    frame = null;
    if (!active || stopped || !host || !renderer || !scene || !camera) return;
    const now = Number.isFinite(time) ? time : Date.now();
    const delta = last === 0 ? 0 : Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    try {
      if (session) session.update(delta);
      else if (cube) cube.rotation.y += delta * 0.7;
      if (host.gl.isContextLost?.()) throw new Error("WebGL context lost; relaunch required");
      renderer.render(scene, camera);
      ui?.render(renderer);
      state.frames++;
      schedule();
    } catch (err) { fail(err); }
  };
  function schedule() { if (active && !stopped && frame === null && host) frame = host.request(tick); }
  // Do not count a scene loaded in the background as first-visible/playable.
  function whenVisible(status: string, complete: () => void) {
    const ready = () => { checkFrame(); state.status = status; complete(); };
    if (active) ready();
    else { state.status = status + "_waiting_visible"; pendingReady = ready; }
  }
  /** Loads the scene and starts the game code. Also used to restart, while the old scene stays on screen. */
  async function openScene() {
    const next = await loadLiteScene(host!.readBytes);
    if (stopped) { next.dispose(); return false; }
    const old = { session, loaded, scene, ui };
    loaded = next; scene = next.scene; camera = next.camera; cube = undefined;
    ui = createUi(next.spec.ui, host!.uiCanvas);
    session = createGame(next, () => ({ width: winWidth, height: winHeight }), () => { openScene().catch(fail); }, ui);
    resize();
    old.session?.dispose();
    old.ui?.dispose();
    if (old.loaded) old.loaded.dispose();
    else if (old.scene) { disposeTree(old.scene); old.scene.clear(); }
    const { game, run: runGame } = session;
    runGame(() => {
      const code = __liteGame(), main = code?.default ?? code;
      if (typeof main !== "function") throw new Error("game/main must export a default function");
      const result = main(game);
      if (typeof result?.then === "function") result.then(null, (err: unknown) => { if (session?.game === game) fail(new GameCodeError(err)); });
    });
    return true;
  }
  async function run() {
    host = createWechatHost(platform, scope);
    state.webgl = host.gl.getParameter?.(host.gl.VERSION) ?? "WebGL2 methods present";
    renderer = new WebGLRenderer({ canvas: host.canvas as any, context: host.gl, antialias: true, alpha: false, preserveDrawingBuffer: false });
    const { memory } = renderer.info;
    state.memory = () => ({ geometries: memory.geometries, textures: memory.textures });
    scene = new Scene(); scene.background = new Color("#17283b");
    camera = new PerspectiveCamera(50, 1, 0.1, 100); camera.position.set(0, 0, 4);
    const mat = new MeshBasicMaterial({ color: "#45b4e6" });
    cube = new Mesh(new BoxGeometry(1.2, 1.2, 1.2), mat); scene.add(cube);
    cube.rotation.x = 0.35; cube.rotation.y = 0.4;
    resize(); checkFrame();
    state.primitiveMs = Date.now() - startAt;
    state.status = "primitive_ready"; info("primitive_ready", state.primitiveMs);
    bind("onHide", "offHide", () => { try { pause(); } catch (err) { fail(err); } }, true);
    bind("onShow", "offShow", () => {
      if (stopped) return;
      active = true; last = 0;
      try { resize(); const ready = pendingReady; pendingReady = null; ready?.(); schedule(); } catch (err) { fail(err); }
    }, true);
    bind("onWindowResize", "offWindowResize", () => { try { resize(); } catch (err) { fail(err); } });
    schedule();
    if (__LITE_MODE__ === "texture") {
      const image = await host.readImage("assets/probe.png");
      if (stopped) return;
      const texture = new Texture(image); texture.colorSpace = SRGBColorSpace; texture.needsUpdate = true;
      mat.map = texture; mat.color.set(0xffffff); mat.needsUpdate = true;
      whenVisible("texture_ready", () => {
        state.textureSize = [image.width, image.height]; info("texture_ready", state.textureSize);
      });
    } else if (__LITE_MODE__ === "robot") {
      if (!await openScene()) return;
      const touch = (kind: "start" | "move" | "end" | "cancel") => (native: any) => {
        try {
          const e = router.route(kind, native);
          if (e) pointer![kind](e);
          if (e && !stopped) tapper![kind](e);
        } catch (err) { fail(err); }
      };
      pointer = createPointerTracker((kind, x, y, dx, dy) => session?.pointer(kind, x, y, dx, dy));
      tapper = createTapRecognizer((x, y) => {
        if (!loaded || !active || stopped || x < 0 || x > winWidth || y < 0 || y > winHeight) return null;
        return { scene: loaded, object: loaded.pick(...ndc(x, y, winWidth, winHeight)) };
      }, target => {
        if (!target || target.scene !== loaded || !active || stopped) return; // The scene was restarted in between.
        try {
          const clip = loaded.tapObject(target.object);
          if (clip) { state.taps++; state.clip = clip; info("tap_play", clip); }
        } catch (err) { fail(err); }
      });
      bind("onTouchStart", "offTouchStart", touch("start"), true);
      bind("onTouchMove", "offTouchMove", touch("move"), true);
      bind("onTouchEnd", "offTouchEnd", touch("end"), true);
      bind("onTouchCancel", "offTouchCancel", touch("cancel"), true);
      whenVisible("robot_ready", () => {
        state.playableMs = Date.now() - startAt;
        info("robot_ready", { ms: state.playableMs, clips: loaded!.spec.clips.map(c => c.id) });
      });
    }
  }
  run().catch(fail);
}
start();
