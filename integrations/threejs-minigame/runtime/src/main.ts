import { BoxGeometry, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SRGBColorSpace, Texture, WebGLRenderer, REVISION } from "three";
import { installAbortController, installTextDecoder } from "./contract";
import { disposeTree, loadLiteScene } from "./model";
import { createTapRecognizer, createWechatHost, ndc } from "./platform-wechat";

declare const wx: any;
declare const __LITE_MODE__: "primitive" | "texture" | "robot";
declare const GameGlobal: any;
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
  let loaded: Awaited<ReturnType<typeof loadLiteScene>> | undefined;
  let frame: any = null;
  let active = true, stopped = false, last = 0;
  let winWidth = 1, winHeight = 1;
  let cube: Mesh | undefined;
  let pendingReady: (() => void) | null = null;
  let tapper: ReturnType<typeof createTapRecognizer> | undefined;
  const handlers: { off: string; fn: (...args: any[]) => void }[] = [];
  const bind = (on: string, off: string, fn: (...args: any[]) => void, required = false) => {
    if (!platform?.[on] || !platform?.[off]) {
      if (required) throw new Error("required WeChat callback unavailable: " + on + "/" + off);
      return;
    }
    platform[on](fn); handlers.push({ off, fn });
  };
  const pause = () => { active = false; last = 0; tapper?.cancel(); if (frame !== null) { host?.cancel(frame); frame = null; } };
  const teardown = () => {
    if (stopped) return;
    stopped = true; pause(); pendingReady = null;
    handlers.splice(0).forEach(h => platform?.[h.off]?.(h.fn));
    if (loaded) { loaded.dispose(); loaded = undefined; }
    else if (scene) { disposeTree(scene); scene.clear(); }
    renderer?.dispose();
    scene = undefined; camera = undefined; cube = undefined; renderer = undefined;
    state.disposed = true;
  };
  state.dispose = () => { teardown(); if (state.status !== "error") state.status = "disposed"; };
  function fail(err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    state.status = "error"; state.error = message;
    console.error("[Godot Lite M0]", message);
    teardown();
    // A WebGL2 capability error cannot be rendered on the unavailable GL context.
    platform?.showModal?.({ title: "小游戏初始化失败", content: message.slice(0, 180), showCancel: false });
  }
  const resize = () => {
    if (!host || !renderer || !camera) return;
    const size = host.size();
    winWidth = size.width; winHeight = size.height;
    renderer.setPixelRatio(size.dpr);
    renderer.setSize(winWidth, winHeight, false);
    camera.aspect = winWidth / winHeight; camera.updateProjectionMatrix();
  };
  const checkFrame = () => {
    if (!host || !renderer || !scene || !camera) throw new Error("render state incomplete");
    if (host.gl.isContextLost?.()) throw new Error("WebGL context lost; relaunch required");
    renderer.render(scene, camera);
    if (renderer.info.render.calls < 1) throw new Error("no geometry drawn");
    const glError = host.gl.getError();
    if (glError !== host.gl.NO_ERROR) throw new Error("WebGL draw failed with error " + glError);
    state.drawCalls = renderer.info.render.calls;
  };
  const tick = (time: number) => {
    frame = null;
    if (!active || stopped || !host || !renderer || !scene || !camera) return;
    const now = Number.isFinite(time) ? time : Date.now();
    const delta = last === 0 ? 0 : Math.min(Math.max((now - last) / 1000, 0), 0.1);
    last = now;
    try {
      if (loaded) loaded.update(delta);
      else if (cube) cube.rotation.y += delta * 0.7;
      if (host.gl.isContextLost?.()) throw new Error("WebGL context lost; relaunch required");
      renderer.render(scene, camera);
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
  async function run() {
    host = createWechatHost(platform, scope);
    state.webgl = host.gl.getParameter?.(host.gl.VERSION) ?? "WebGL2 methods present";
    renderer = new WebGLRenderer({ canvas: host.canvas as any, context: host.gl, antialias: true, alpha: false, preserveDrawingBuffer: false });
    scene = new Scene(); scene.background = new Color("#17283b");
    camera = new PerspectiveCamera(50, 1, 0.1, 100); camera.position.set(0, 0, 4);
    const mat = new MeshBasicMaterial({ color: "#45b4e6" });
    cube = new Mesh(new BoxGeometry(1.2, 1.2, 1.2), mat); scene.add(cube);
    cube.rotation.x = 0.35; cube.rotation.y = 0.4;
    resize(); checkFrame();
    state.primitiveMs = Date.now() - startAt;
    state.status = "primitive_ready"; info("primitive_ready", state.primitiveMs);
    bind("onHide", "offHide", pause, true);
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
      const result = await loadLiteScene(host.readBytes);
      if (stopped) { result.dispose(); return; }
      // Commit the replacement scene before destroying the temporary primitive.
      disposeTree(scene); scene.clear(); cube = undefined;
      loaded = result; scene = result.scene; camera = result.camera;
      resize();
      tapper = createTapRecognizer((x, y) => {
        if (!loaded || !active || stopped || x < 0 || x > winWidth || y < 0 || y > winHeight) return;
        const [nx, ny] = ndc(x, y, winWidth, winHeight);
        try {
          const clip = loaded.tap(nx, ny);
          if (clip) { state.taps++; state.clip = clip; info("tap_play", clip); }
        } catch (err) { fail(err); }
      });
      bind("onTouchStart", "offTouchStart", tapper.start, true);
      bind("onTouchMove", "offTouchMove", tapper.move, true);
      bind("onTouchEnd", "offTouchEnd", tapper.end, true);
      bind("onTouchCancel", "offTouchCancel", tapper.cancel, true);
      whenVisible("robot_ready", () => {
        state.playableMs = Date.now() - startAt;
        info("robot_ready", { ms: state.playableMs, clips: result.spec.clips.map(c => c.id) });
      });
    }
  }
  run().catch(fail);
}
start();
