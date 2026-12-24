/** Game code for `npm run smoke -- <robot project> --game test/game-check`: plays two rounds through the real runtime. */
import type { Game, GameNode } from "../../src/game-api";
import { GOAL, Score } from "./rules";

const log: string[] = [];
let round = 0; // Outside main, so it survives a restart.
let current: { game: Game; robot: GameNode; copies: GameNode[]; updates: number };

export default function main(game: Game) {
  round++;
  const robot = game.get("Robot"), score = new Score();
  const state = current = { game, robot, copies: [] as GameNode[], updates: 0 };
  log.push(`round ${round} at ${robot.position.x}`);
  robot.onTap(() => {
    if (score.add() === GOAL) robot.play("Nod", { onFinished: () => { log.push("nodded"); game.after(0.2, () => game.restart()); } });
  });
  game.after(0.1, () => {
    const copy = robot.clone();
    copy.scale.set(0.3, 0.3, 0.3); copy.position.set(0.9, 1.6, 0);
    state.copies.push(copy);
  });
  game.onDrag(p => { const at = p.on("z", 0); if (at) robot.position.x = at.x; });
  game.onUpdate(() => { state.updates++; });
}

(globalThis as any).__GAME_CHECK__ = async ({ emit, nap, state }: any) => {
  const check = (ok: unknown, what: string) => { if (!ok) throw new Error(what + " " + JSON.stringify({ log, error: state.error })); };
  const until = async (ready: () => boolean, what: string) => { for (let i = 0; i < 200 && !ready(); i++) await nap(20); check(ready(), "timed out: " + what); };
  const touch = (kind: string, x: number, y: number) => {
    const p = { identifier: 1, clientX: x, clientY: y };
    emit("Touch" + kind, { touches: kind === "End" ? [] : [p], changedTouches: [p] });
  };
  const { game, robot } = current;
  await until(() => current.copies.length === 1, "the copy");
  check(!game.overlaps(robot, current.copies[0]) && game.overlaps(robot, robot.get("Head")), "overlaps differs");
  const x = game.width / 2, y = game.height * 0.6; // On the body; there is a gap between it and the head.
  touch("Start", x, y); touch("Move", x + 60, y); touch("End", x + 60, y);
  check(robot.position.x > 0.3, "drag did not move the robot: " + robot.position.x);
  await nap(50);
  for (let i = 0; i < 2; i++) { touch("Start", x + 60, y); touch("End", x + 60, y); await nap(50); }
  await until(() => round === 2, "the restart");
  const before = current.updates;
  await until(() => current.copies.length === 1 && current.updates > 10, "the second copy");
  check(current.game !== game && current.updates > before, "the second round is not running");
  check(log.join() === "round 1 at 0,nodded,round 2 at 0", "events differ");
  const memory = JSON.stringify(state.memory());
  for (let i = 3; i < 8; i++) { current.game.restart(); await until(() => round === i && current.copies.length === 1 && current.updates > 10, "round " + i); }
  check(JSON.stringify(state.memory()) === memory, "restarting leaks: " + memory + " became " + JSON.stringify(state.memory()));
  return [...log.slice(0, 3), memory];
};
