import test from "node:test";
import assert from "node:assert/strict";
import { parseScene } from "../src/contract";
import type { UiNodeSpec } from "../src/contract";
import { createGame, GameCodeError } from "../src/game";
import { loadLiteScene } from "../src/model";
import { createPointerTracker, createTapRecognizer, createTouchRouter, createWechatHost, safeInsets } from "../src/platform-wechat";
import { createUi } from "../src/ui";
import { fixture } from "./fixture.mjs";
import godot from "./ui-godot.json"; // Written by ui-godot.gd.

const none = { left: 0, top: 0, right: 0, bottom: 0 };
/** Remembers what was drawn since the canvas was last resized. */
function fakeCanvas() {
  const calls: any[][] = [];
  const ctx: any = new Proxy({}, {
    get: (target: any, key: string) => key in target ? target[key] : (...args: any[]) => { calls.push([key, ...args]); },
    set: (target, key: string, value) => { target[key] = value; calls.push(["set " + key, value]); return true; },
  });
  let width = 0, height = 0, made = 0;
  const canvas = { get width() { return width; }, set width(v) { width = v; calls.length = 0; }, get height() { return height; }, set height(v) { height = v; }, getContext: () => ctx };
  return { calls, get: () => { made++; return canvas; }, made: () => made };
}
function open(width = 540, height = 960, insets = none, nodes = godot.ui.nodes as UiNodeSpec[], ratio = 1) {
  const canvas = fakeCanvas(), painted = new Map<string, any[][]>(), sizes = new Map<string, string>();
  const ui = createUi({ size: godot.ui.size, nodes }, canvas.get);
  let renders = 0;
  const renderer = {
    autoClear: true,
    initTexture(t: any) { const { path } = ui.items.find(i => i.texture === t)!.spec; painted.set(path, [...canvas.calls]); sizes.set(path, t.image.width + "x" + t.image.height); },
    render() { assert.equal(renderer.autoClear, false); renders++; },
  };
  ui.layout(width, height, ratio, insets);
  const render = () => { painted.clear(); ui.render(renderer); assert.equal(renderer.autoClear, true); return [...painted.keys()]; };
  return { ui, canvas, painted, sizes, render, renders: () => renders, item: (path: string) => ui.byPath.get(path)! };
}
const drawn = (calls: any[][], name: string) => calls.filter(c => c[0] === name);
const copy = (path: string, change: (n: any) => void) => { const nodes = structuredClone(godot.ui.nodes) as UiNodeSpec[]; change(nodes.find(n => n.path === path)); return nodes; };

test("controls are where Godot puts them, at every window size", () => {
  for (const [size, rects] of Object.entries(godot.rects)) {
    const [width, height] = size.split("x").map(Number), { ui } = open(width, height);
    for (const { spec, rect } of ui.items) (rects as any)[spec.path].forEach((v: number, i: number) => {
      // Godot rounds the size of the window down to whole units.
      assert.ok(Math.abs([rect.x, rect.y, rect.width, rect.height][i] - v) <= 1, `${size} ${spec.path}: ${JSON.stringify(rect)} is not ${(rects as any)[spec.path]}`);
    });
  }
});
test("the safe area avoids notches and the menu button, also when its position is unknown", () => {
  const phone = { windowWidth: 390, windowHeight: 844, safeArea: { left: 0, top: 47, right: 390, bottom: 810 } };
  assert.deepEqual(safeInsets(phone, { top: 51, bottom: 83, height: 32 }), { left: 0, top: 87, right: 0, bottom: 34 });
  for (const menu of [undefined, {}, { top: 0, bottom: 0, height: 0 }]) assert.deepEqual(safeInsets(phone, menu), { left: 0, top: 87, right: 0, bottom: 34 });
  assert.deepEqual(safeInsets({ windowWidth: 390, windowHeight: 844, statusBarHeight: 20 }, {}), { left: 0, top: 60, right: 0, bottom: 0 });
  assert.deepEqual(safeInsets({ ...phone, safeArea: { left: 0, top: 0, right: 0, bottom: 0 } }, {}).bottom, 0, "an empty safe area is ignored");
  const nodes = copy("UI", n => { n.safeArea = true; });
  const { item } = open(390, 844, { left: 0, top: 87, right: 0, bottom: 34 }, nodes), scale = 390 / 540;
  const { x, y, width, height } = item("UI").rect;
  assert.deepEqual([x, y, width, height].map(v => Math.round(v * scale)), [0, 87, 390, 723]);
  assert.equal(item("UI/Score").rect.y, y + 130, "children follow it");
});
test("text: alignment, lines, outline, and no more width than the control has", () => {
  const { render, painted, sizes } = open(540, 960, none, undefined, 2);
  render();
  const time = painted.get("UI/Time")!;
  assert.deepEqual(drawn(time, "set textAlign")[0][1], "right");
  assert.deepEqual(drawn(time, "fillText"), [["fillText", "还剩 12 秒", 228, 27.5, 228]]);
  assert.deepEqual(drawn(time, "strokeText").length, 1); assert.deepEqual(drawn(time, "set lineWidth"), [["set lineWidth", 5]]);
  assert.ok(time.findIndex(c => c[0] === "strokeText") < time.findIndex(c => c[0] === "fillText"), "the outline is behind the text");
  // Two lines of 50 with 3 between them, in the middle of 110.
  assert.deepEqual(drawn(painted.get("UI/Panel/Title")!, "fillText"), [["fillText", "你赢了！", 200, 28.5, 400], ["fillText", "Score 10 / 10", 200, 81.5, 400]]);
  assert.deepEqual(drawn(painted.get("UI/Plain")!, "fillText")[0].slice(2), [4, 35, 214], "a button keeps its padding");
  assert.equal(drawn(painted.get("UI/Bottom")!, "fillText")[1][3], 120 - 14);
  assert.ok(drawn(painted.get("UI/Panel")!, "set fillStyle")[0][1] === "rgba(26,41,61,0.8)", "colors are not converted");
  assert.equal(sizes.get("UI/Bar"), "1x1", "a plain rectangle needs one pixel only");
  assert.equal(sizes.get("UI/Panel"), "800x560", "device pixels");
});
test("a control is painted again only when it looks different", () => {
  const { ui, item, render, painted } = open();
  assert.deepEqual(render(), ["UI/Score", "UI/Time", "UI/Bar", "UI/Panel", "UI/Panel/Title", "UI/Panel/Again", "UI/Off", "UI/Plain", "UI/Bottom"]);
  assert.deepEqual(render(), []);
  ui.setText(item("UI/Score"), "得分 7"); assert.deepEqual(render(), []);
  ui.setText(item("UI/Score"), "得分 8"); assert.deepEqual(render(), ["UI/Score"]);
  item("UI/Panel").visible = false; ui.setText(item("UI/Panel/Title"), "x"); assert.deepEqual(render(), [], "hidden with its parent");
  item("UI/Panel").visible = true; assert.deepEqual(render(), ["UI/Panel/Title"]);
  item("UI/Panel/Again").disabled = true; assert.deepEqual(render(), ["UI/Panel/Again"]);
  assert.equal(drawn(painted.get("UI/Panel/Again")!, "set fillStyle")[0][1], "rgba(128,128,128,1)");
  ui.setText(item("UI/Score"), ""); assert.deepEqual(render(), []); assert.equal(item("UI/Score").mesh.visible, false);
  ui.layout(390, 844, 2, none); assert.equal(render().length, 8, "a new window size changes all of them");
});
test("without controls there is no second canvas and no extra pass", () => {
  const { canvas, render, renders, ui } = open(540, 960, none, []);
  render(); assert.equal(canvas.made(), 0); assert.equal(renders(), 0); assert.equal(ui.press(1, 5, 5), false);
  const made: any[] = [], gl = { texImage3D() {}, createVertexArray() {}, drawBuffers() {} };
  const wx = { createCanvas: () => { const c = { getContext: () => gl, requestAnimationFrame() {}, cancelAnimationFrame() {} }; made.push(c); return c; }, getFileSystemManager: () => ({}) };
  const host = createWechatHost(wx, {});
  assert.equal(made.length, 1); assert.equal(host.uiCanvas(), made[1]); assert.equal(host.uiCanvas(), made[1]); assert.equal(made.length, 2);
});

/** Raw touch events, and what the scene hears of them. */
function touches(ui: any) {
  const router = createTouchRouter(() => ui), down = new Map<number, any>(), scene: string[] = [];
  const pointer = createPointerTracker(kind => { scene.push(kind); });
  const tapper = createTapRecognizer((x, y) => [x, y], () => { scene.push("tap"); }, () => 0);
  const send = (kind: "start" | "move" | "end" | "cancel", identifier: number, x: number, y: number) => {
    const t = { identifier, clientX: x, clientY: y };
    if (kind === "start" || kind === "move") down.set(identifier, t); else down.delete(identifier);
    const e = router.route(kind, { touches: [...down.values()], changedTouches: [t] });
    if (e) { pointer[kind](e); tapper[kind](e); }
  };
  return { router, scene, send };
}
test("buttons: pressed look, long press, sliding off and back, disabled, hidden", () => {
  const { ui, item, render } = open(), again = item("UI/Panel/Again"), { send, scene } = touches(ui);
  let taps = 0; again.taps.add(() => { taps++; });
  render();
  send("start", 1, 270, 540); assert.deepEqual(render(), ["UI/Panel/Again"]); assert.equal(again.drawn, again.spec.looks.pressed);
  send("move", 1, 10, 10); render(); assert.equal(again.drawn, again.spec.looks.normal);
  send("end", 1, 10, 10); assert.equal(taps, 0);
  send("start", 1, 270, 540); send("move", 1, 10, 10); send("move", 1, 270, 545); send("end", 1, 270, 545); assert.equal(taps, 1);
  send("start", 1, 270, 540); send("cancel", 1, 270, 540); assert.equal(taps, 1); render(); assert.equal(again.drawn, again.spec.looks.normal);
  send("start", 1, 270, 540); item("UI/Panel").visible = false; send("end", 1, 270, 540); assert.equal(taps, 1, "hidden while held");
  item("UI/Panel").visible = true; again.disabled = true;
  send("start", 1, 270, 540); send("end", 1, 270, 540); assert.equal(taps, 1);
  send("start", 1, 270, 370); send("end", 1, 270, 370); // On the panel, next to the button.
  assert.deepEqual(scene, [], "the scene hears nothing of all this");
});
test("each finger belongs to the UI or to the scene until it is lifted", () => {
  const { ui, item } = open(), { send, scene, router } = touches(ui);
  let taps = 0; item("UI/Panel/Again").taps.add(() => { taps++; });
  send("start", 1, 60, 150); send("end", 1, 60, 150); assert.deepEqual(scene.splice(0), ["press", "release", "tap"], "labels do not block");
  send("start", 1, 20, 300); send("start", 2, 270, 540); send("move", 1, 60, 300); send("end", 2, 270, 540); send("move", 1, 80, 300); send("end", 1, 80, 300);
  assert.equal(taps, 1); assert.deepEqual(scene.splice(0), ["press", "drag", "drag", "release"], "drag with one finger, press a button with another");
  send("start", 1, 270, 540); send("start", 2, 20, 300); send("end", 2, 20, 300); send("end", 1, 270, 540);
  assert.equal(taps, 2); assert.deepEqual(scene.splice(0), ["press", "release", "tap"], "a held button does not get in the way of a tap");
  send("start", 1, 20, 300); send("move", 1, 270, 540); send("end", 1, 270, 540); assert.equal(taps, 2, "it did not start on the button"); scene.length = 0;
  send("start", 1, 270, 540); router.reset(); send("end", 1, 270, 540); assert.equal(taps, 2, "interrupted");
  send("start", 1, 270, 540); router.route("cancel", { touches: [], changedTouches: [] }); assert.equal(item("UI/Panel/Again").fingers.size, 0);
});

async function start() {
  const { map } = fixture((_gltf: any, spec: any) => { spec.ui = structuredClone(godot.ui); });
  const app = await loadLiteScene(async path => Uint8Array.from((map as any)[path]).buffer);
  const ui = createUi(app.spec.ui, fakeCanvas().get);
  ui.layout(540, 960, 1, none);
  let restarts = 0;
  const session = createGame(app, () => ({ width: 540, height: 960 }), () => { restarts++; }, ui);
  return { ui, session, game: session.game, restarts: () => restarts, end() { session.dispose(); ui.dispose(); app.dispose(); } };
}
test("game.ui: text, visible, disabled and onTap", async () => {
  const { ui, game, restarts, end } = await start();
  const score = game.ui("UI/Score"), again = game.ui("UI/Panel/Again");
  assert.equal(game.ui("./UI/Score/"), score); assert.equal(score.path, "UI/Score"); assert.equal(score.text, "得分 7");
  (score as any).text = 12; assert.equal(score.text, "12");
  assert.equal(game.ui("UI/Off").disabled, true); assert.equal(game.ui("UI/Panel").visible, true);
  const log: string[] = [], tap = () => { ui.press(1, 270, 540); ui.release(1, 270, 540); };
  const stop = again.onTap(() => { log.push("a"); stop(); }); again.onTap(() => { log.push("b"); });
  tap(); tap(); assert.deepEqual(log, ["a", "b", "b"]);
  again.onTap(() => game.restart()); again.onTap(() => { log.push("after the restart"); });
  tap(); assert.equal(restarts(), 1); assert.deepEqual(log, ["a", "b", "b", "b"]);
  end();
});
test("game.ui explains mistakes; errors in handlers are those of game code", async () => {
  const { ui, game, end } = await start();
  assert.throws(() => game.ui("UI/score"), /UI node "UI\/score" not found; did you mean "UI\/Score"\?/);
  assert.throws(() => game.ui("Robot"), /is a 3D node; use game\.get\(\)/);
  assert.throws(() => game.get("UI/Score"), /is a UI node; use game\.ui\(\)/);
  assert.throws(() => { game.ui("UI/Panel").text = "x"; }, /has no text/);
  assert.throws(() => game.ui("UI/Score").onTap(() => {}), /not a Button/);
  assert.throws(() => { game.ui("UI/Score").disabled = true; }, /not a Button/);
  assert.throws(() => (game.ui("UI/Panel/Again") as any).onTap(), /needs a function/);
  game.ui("UI/Panel/Again").onTap(() => { throw new Error("oops"); });
  ui.press(1, 270, 540); assert.throws(() => ui.release(1, 270, 540), (e: unknown) => e instanceof GameCodeError && e.message === "oops");
  end();
});
test("scene.json: broken UI data is refused", () => {
  const { spec } = fixture((_gltf: any, s: any) => { s.ui = structuredClone(godot.ui); });
  assert.deepEqual(parseScene(spec).ui, godot.ui);
  const refuse = (path: string, change: (n: any) => void, why: RegExp) => assert.throws(() => parseScene({ ...spec, ui: { ...godot.ui, nodes: copy(path, change) } }), why);
  refuse("UI/Panel/Title", n => { n.parent = 9; }, /invalid parent/);
  refuse("UI/Score", n => { n.type = "box"; }, /only labels and buttons have text/);
  refuse("UI/Score", n => { n.looks.pressed = n.looks.normal; }, /only buttons/);
  refuse("UI/Score", n => { n.text.align = "fill"; }, /unsupported value/);
  refuse("UI/Score", n => { n.offsets[0] = null; }, /invalid number/);
  refuse("UI/Score", n => { n.path = "Robot"; }, /duplicate value/);
  refuse("UI/Panel", n => { n.looks.normal.box.color = [0, 0, 0]; }, /expected 4 numbers/);
  refuse("UI/Panel", n => { n.script = "x.gd"; }, /unexpected or missing fields/);
  assert.throws(() => parseScene({ ...spec, ui: { size: [0, 960], nodes: [] } }), /ui size/);
  assert.throws(() => parseScene({ ...spec, schemaVersion: 3 }), /export again/);
});
