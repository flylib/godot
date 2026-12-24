/** `npm run smoke -- <exported example> --game test/example-check`: a player for examples/catch-the-robot. */
import play from "../../../examples/catch-the-robot/game/main";
import { GOAL, SECONDS } from "../../../examples/catch-the-robot/game/rules";
import type { Game, GameNode } from "../../src/game-api";

let game: Game, rounds = 0;
export default function main(current: Game) { game = current; rounds++; play(current); }

(globalThis as any).__GAME_CHECK__ = async ({ emit, nap, shot, state }: any) => {
  const check = (ok: unknown, what: string) => { if (!ok) throw new Error(what + " " + JSON.stringify({ rounds, error: state.error })); };
  const until = async (ready: () => boolean, what: string, ms = 5000) => { for (let i = 0; i < ms / 20 && !ready(); i++) await nap(20); check(ready(), "timed out: " + what); };
  /** Where the middle of a node is on the screen. */
  const at = (node: GameNode, height: number) => {
    game.three.camera.updateWorldMatrix(true, false); node.object3D.updateWorldMatrix(true, false);
    const p = node.object3D.localToWorld(game.three.camera.position.clone().set(0, height, 0)).project(game.three.camera);
    return { x: (p.x + 1) / 2 * game.width, y: (1 - p.y) / 2 * game.height };
  };
  const tap = async (node: GameNode, height = 0) => {
    const { x, y } = at(node, height), p = { identifier: 1, clientX: x, clientY: y };
    emit("TouchStart", { touches: [p], changedTouches: [p] }); await nap(120); // About as long as a finger stays down.
    emit("TouchEnd", { touches: [], changedTouches: [p] });
  };
  const lit = () => game.three.scene.getObjectByName("Score").children.filter((o: any) => o.visible).length - GOAL;
  const robot = () => game.get("Robot"), button = () => game.get("Cam/Button"), left = () => game.get("Cam/Time/Left").scale.x;

  await tap(robot(), 0.6); await nap(200);
  check(lit() === 0 && button().visible && left() === 1 && robot().position.x === 0, "the game runs before it was started");
  await tap(button());
  check(!button().visible && robot().isPlaying("Walk"), "the button does not start the game");
  await nap(700);
  const before = left();
  check(before < 1 && Math.hypot(robot().position.x, robot().position.z) > 0.3, "the robot or the time does not move");
  for (let i = 1; i <= GOAL; i++) {
    await tap(robot(), 0.6);
    check(lit() === i, `tap ${i} on the moving robot was not counted: ${lit()}`);
    if (i === 1) { await tap(robot(), 0.6); check(lit() === 1, "a second tap right after a hit was counted"); }
    if (i === 6) await shot();
    await nap(600);
  }
  check(robot().isPlaying("Win"), "no celebration after the last point");
  const stopped = left(), points = lit();
  await until(() => button().visible, "the button after winning");
  await tap(robot(), 1.6);
  check(left() === stopped && lit() === points, "the game goes on after it was won");
  const memory = state.memory(); // Everything has been on screen by now.

  await tap(button());
  await until(() => rounds === 2 && robot().isPlaying("Walk"), "the second round");
  check(!button().visible && lit() === 0 && left() > 0.95, "the second round does not start afresh");
  (globalThis as any).__FRAME_MS__ = 80;
  let seconds = 0;
  for (; !robot().isPlaying("Lose") && seconds < SECONDS * 2; seconds += 0.5) {
    await nap(500);
    const { x, z } = robot().position;
    check(Math.abs(x) <= 1.2 && z >= -2.9 && z <= 1.3, `the robot left the path: ${x}, ${z}`);
  }
  (globalThis as any).__FRAME_MS__ = undefined;
  check(Math.abs(seconds - SECONDS) < 2, `the round took ${seconds} seconds`);
  await until(() => button().visible, "the button after losing");
  check(lit() === 0 && !robot().isPlaying("Lose"), "the end after losing differs");
  await tap(button());
  await until(() => rounds === 3 && robot().isPlaying("Walk"), "the third round");
  const after = state.memory();
  check(after.geometries <= memory.geometries && after.textures <= memory.textures, "restarting leaks: " + JSON.stringify([memory, after]));
  return { rounds, seconds, memory };
};
