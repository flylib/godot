import test from "node:test";
import assert from "node:assert/strict";
import { createGame, GameCodeError, suggest } from "../src/game";
import type { Game } from "../src/game-api";
import { loadLiteScene } from "../src/model";
import { createPointerTracker } from "../src/platform-wechat";
import { createUi } from "../src/ui";
import { fixture } from "./fixture.mjs";

/**
 * Robot (a triangle that Nod moves up) with a child Head, a hidden Template behind it, and the camera at z = 3.
 * Head and Template also have their own players; both of those have an animation "Spin".
 */
async function start(edit = (_gltf: any, _spec: any) => {}) {
  const { map } = fixture((gltf: any, spec: any) => {
    gltf.nodes[0].children = [2];
    gltf.nodes.push({ name: "Head", mesh: 0, translation: [0, 2, 0], extras: { lite_id: "head" } },
      { name: "Template", mesh: 0, translation: [5, 0, 0], extras: { lite_id: "template" } });
    gltf.scenes[0].nodes.push(3);
    const spin = (node: number, name: string) => ({ ...gltf.animations[0], name, channels: [{ sampler: 0, target: { node, path: "translation" } }] });
    gltf.animations.push(spin(2, "HeadSpin"), spin(3, "TemplateSpin"));
    spec.nodes.push({ id: "head", path: "Robot/Head", visible: true }, { id: "template", path: "Enemies/Template", visible: false });
    const clip = { model: "main", loop: "none", autoplay: false, source: "Spin" };
    spec.clips.push({ ...clip, id: "hs", name: "HeadSpin", player: "h", playerPath: "Robot/Head/Player" },
      { ...clip, id: "ts", name: "TemplateSpin", player: "t", playerPath: "Enemies/Template/Player" });
    spec.interactions = [];
    edit(gltf, spec);
  });
  const app = await loadLiteScene(async path => Uint8Array.from((map as any)[path]).buffer);
  let restarts = 0;
  const session = createGame(app, () => ({ width: 300, height: 400 }), () => { restarts++; }, createUi(app.spec.ui, () => null));
  return { app, session, game: session.game as Game, restarts: () => restarts, end() { session.dispose(); app.dispose(); } };
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + " != " + b);

test("nodes are found by Godot path; a wrong one names similar nodes", async () => {
  const { game, end } = await start();
  const robot = game.get("Robot");
  assert.equal(game.get("Robot/Head"), robot.get("Head"));
  assert.equal(game.get("./Robot/"), robot);
  assert.equal(robot.path, "Robot");
  assert.throws(() => game.get("Robot/head"), /"Robot\/head" not found; did you mean "Robot\/Head"\?/);
  assert.throws(() => game.get("Robt"), /did you mean "Robot"\?/);
  assert.throws(() => robot.get("Nothing"), /not found\. Use the path shown in Godot/);
  assert.deepEqual(suggest("Temp", ["Enemies/Template", "Cam"]), ["Enemies/Template"]);
  end();
});
test("transforms work like in Godot: radians, Y-X-Z order", async () => {
  const { game, end } = await start();
  const robot = game.get("Robot");
  robot.position.x = 2; robot.scale.set(2, 2, 2); robot.rotation.set(0.3, 0.5, 0.7);
  assert.equal(robot.object3D.position.x, 2);
  // What Godot 4.9-dev reports as Node3D.quaternion for this rotation.
  const godot = [0.219896, 0.180146, 0.293777, 0.912627];
  robot.object3D.quaternion.toArray().forEach((v: number, i: number) => near(v, godot[i]));
  end();
});
test("a moving target is tapped if it was there when the finger went down", async () => {
  const { app, game, end } = await start();
  const robot = game.get("Robot"); let taps = 0; robot.onTap(() => { taps++; });
  const target = app.pick(0, 0);
  robot.position.x = 5;
  app.tap(0, 0); assert.equal(taps, 0);
  app.tapObject(target); assert.equal(taps, 1);
  robot.visible = false; app.tapObject(target); assert.equal(taps, 1, "hidden since then");
  robot.visible = true; robot.remove(); app.tapObject(target); assert.equal(taps, 1, "removed since then");
  assert.equal(app.pick(0, 0), null); assert.equal(app.tapObject(null), null);
  end();
});
test("taps reach the nearest visible object and its parents; stop() removes them", async () => {
  const { app, game, end } = await start();
  const calls: string[] = [];
  const stop = game.get("Robot").onTap(() => calls.push("robot"));
  app.tap(0, 0); assert.deepEqual(calls, ["robot"]);
  const wall = game.get("Enemies/Template"); // Moved between the camera and the robot.
  wall.position.set(0, 0, 1);
  app.tap(0, 0); assert.equal(calls.length, 2, "a hidden object must not block");
  wall.visible = true;
  app.tap(0, 0); assert.equal(calls.length, 2, "a visible object blocks");
  wall.onTap(() => calls.push("wall")); app.tap(0, 0); assert.equal(calls.pop(), "wall");
  wall.visible = false;
  game.get("Robot").visible = false; app.tap(0, 0); assert.equal(calls.length, 2, "hidden nodes cannot be tapped");
  game.get("Robot").visible = true; stop(); app.tap(0, 0); assert.equal(calls.length, 2);
  end();
});
test("a LiteInteraction and onTap on the same node both run", async () => {
  const { app, game, end } = await start((_g, spec) => spec.interactions.push({ event: "tap", target: "robot", action: { type: "playClip", clip: "nod" } }));
  let taps = 0; game.get("Robot").onTap(() => { taps++; });
  assert.equal(app.tap(0, 0), "nod"); assert.equal(taps, 1); assert.ok(game.get("Robot").isPlaying("Nod"));
  end();
});
test("animations: finished callback, stop, replay after moving the node", async () => {
  const { session, game, end } = await start();
  const robot = game.get("Robot");
  let finished = 0;
  robot.play("Nod", { onFinished: () => { finished++; robot.position.x = 1; } });
  session.update(0.5); near(robot.position.y, 0.15); assert.equal(finished, 0);
  robot.stop("Nod"); near(robot.position.y, 0.15); assert.equal(robot.isPlaying("Nod"), false);
  session.update(2); near(robot.position.y, 0.15); assert.equal(finished, 0, "a stopped animation does not finish");
  robot.play("Nod", { onFinished: () => { finished++; robot.position.set(1, 7, 0); } });
  session.update(1.5); assert.equal(finished, 1); assert.equal(robot.position.y, 7);
  session.update(0.1); assert.equal(robot.position.y, 7, "a finished animation leaves the node to the game");
  robot.play("Nod"); session.update(0); near(robot.position.y, 0);
  end();
});
test("play finds the animation by Godot name, prefers players below the node, and explains mistakes", async () => {
  const { session, game, end } = await start();
  game.get("Robot").play("Spin"); session.update(0.5);
  near(game.get("Robot/Head").position.y, 0.15); assert.equal(game.get("Enemies/Template").position.y, 0);
  assert.throws(() => game.get("Cam").play("Spin"), /several players; set player to one of "Robot\/Head\/Player", "Enemies\/Template\/Player"/);
  game.get("Cam").play("Spin", { player: "Enemies/Template/Player" });
  assert.throws(() => game.get("Cam").play("Spin", { player: "Robot" }), /is not in player "Robot"/);
  assert.throws(() => game.get("Robot").play("nod"), /did you mean "Nod"\?/);
  end();
});
test("clones are independent, shown, and removable", async () => {
  const { app, session, game, end } = await start();
  const template = game.get("Enemies/Template"), a = template.clone(), b = template.clone();
  assert.equal(template.visible, false); assert.ok(a.visible && a !== b && a.object3D.parent === template.object3D.parent);
  a.position.x = -5; assert.equal(b.position.x, 5);
  a.play("Spin"); session.update(0.5);
  near(a.position.y, 0.15); assert.equal(b.position.y, 0); assert.equal(template.position.y, 0);
  // An animation of the whole scene moves only what is in the copy.
  const robot = game.get("Robot").clone();
  robot.play("Nod"); session.update(0.5); near(robot.position.y, 0.15); assert.equal(game.get("Robot").position.y, 0);
  assert.notEqual(robot.get("Head"), game.get("Robot/Head"));
  assert.throws(() => robot.get("Cam"), /not found/);
  assert.throws(() => robot.play("Spin", { player: "Enemies/Template/Player" }), /does not move anything in this copy/);
  let taps = 0; robot.position.set(0, 0, 1); robot.onTap(() => { taps++; });
  app.tap(0, 0); assert.equal(taps, 1);
  robot.remove(); robot.remove();
  app.tap(0, 0); assert.equal(taps, 1); assert.ok(robot.removed && !a.removed);
  assert.throws(() => robot.play("Nod"), /"Robot" was removed/);
  game.get("Robot").remove(); assert.ok(game.get("Robot/Head").removed);
  assert.throws(() => game.get("Cam").remove(), /camera cannot be removed/);
  end();
});
test("timers and updates follow game time and can be stopped, also from inside", async () => {
  const { session, game, end } = await start();
  const log: string[] = [];
  game.after(0.25, () => log.push("after"));
  let rounds = 0;
  const every = game.every(0.1, () => { log.push("every"); if (++rounds === 3) every(); });
  const cancelled = game.after(0.1, () => log.push("never")); cancelled();
  const other = game.onUpdate(() => log.push("other"));
  const first = game.onUpdate(delta => { log.push("update " + delta); first(); other(); });
  session.update(0.1); assert.deepEqual(log.splice(0), ["every", "other", "update 0.1"]);
  session.update(0.1); assert.deepEqual(log.splice(0), ["every"]);
  session.update(0.1); assert.deepEqual(log.splice(0), ["after", "every"]);
  session.update(1); assert.deepEqual(log, []);
  let n = 0; game.every(0.1, () => { n++; }); session.update(0.5); assert.equal(n, 5, "no tick is lost in a slow frame");
  assert.throws(() => game.every(0, () => {}), /invalid number of seconds/);
  assert.throws(() => game.after(1, undefined as any), /needs a function/);
  end();
});
test("pointer: first finger only, movement, and the point on a plane", async () => {
  const { session, game, end } = await start();
  const log: any[] = [];
  const tracker = createPointerTracker((...a) => session.pointer(...a));
  game.onPress(p => log.push(["press", p.x, p.y, p.on("z", 0)]));
  game.onDrag(p => log.push(["drag", p.dx, p.dy])); game.onRelease(p => log.push(["release", p.x, p.y]));
  const p = { identifier: 4, clientX: 150, clientY: 200 }, q = { identifier: 5, clientX: 10, clientY: 10 };
  tracker.start({ touches: [p], changedTouches: [p] });
  assert.deepEqual(log[0].slice(0, 3), ["press", 150, 200]); const at = log[0][3]; near(at.x, 0); near(at.y, 0); near(at.z, 0);
  tracker.start({ touches: [p, q], changedTouches: [q] });
  tracker.move({ touches: [{ ...p, clientX: 160 }, q], changedTouches: [{ ...p, clientX: 160 }, q] });
  tracker.move({ touches: [{ ...p, clientX: 160 }, q], changedTouches: [{ ...q, clientX: 90 }] });
  tracker.end({ touches: [{ ...p, clientX: 160 }], changedTouches: [q] });
  tracker.end({ touches: [], changedTouches: [{ ...p, clientX: 161 }] });
  assert.deepEqual(log.slice(1), [["drag", 10, 0], ["release", 161, 200]]);
  tracker.start({ touches: [p] }); tracker.cancel(); tracker.cancel();
  assert.deepEqual(log.slice(3).map(l => l[0]), ["press", "release"]);
  let edge: any; game.onPress(x => { edge = x.on("z", 0); });
  tracker.start({ touches: [{ ...p, clientX: 300, clientY: 0 }] });
  near(edge.y, 3 * Math.tan(0.4)); near(edge.x, edge.y); // The fixture camera has aspect 1.
  end();
});
test("overlaps uses visible geometry in world space", async () => {
  const { game, end } = await start();
  const robot = game.get("Robot"), other = game.get("Enemies/Template");
  other.position.set(0.5, 0, 0);
  assert.equal(game.overlaps(robot, other), false, "hidden");
  other.visible = true; assert.equal(game.overlaps(robot, other), true);
  other.position.x = 2.5; assert.equal(game.overlaps(robot, other), false);
  other.scale.x = 2; assert.equal(game.overlaps(robot, other), true);
  other.remove(); assert.equal(game.overlaps(robot, other), false);
  end();
});
test("restart stops the old game at once; errors in game code are marked", async () => {
  const { session, game, restarts, end } = await start();
  let updates = 0;
  game.onUpdate(() => { updates++; game.restart(); game.restart(); });
  game.onUpdate(() => { updates += 10; });
  session.update(0.1); session.update(0.1);
  assert.equal(updates, 1); assert.equal(restarts(), 1);
  end();
  const second = await start();
  const cause = new Error("bug");
  second.game.onUpdate(() => { throw cause; });
  assert.throws(() => second.session.update(0.1), (err: any) => err instanceof GameCodeError && err.original === cause);
  second.end();
});
