/** `node scripts/browser-smoke.mjs <project> --game test/ui-check --size 390x844`: uses the controls of ui-godot.json with real touches. */
import type { Game } from "../../src/game-api";

let game: Game, rounds = 0, log: string[] = [];
export default function main(current: Game) {
  game = current; rounds++;
  const again = game.ui("UI/Panel/Again");
  again.onTap(() => log.push("again")); game.ui("UI/Off").onTap(() => log.push("off"));
  game.onPress(() => log.push("scene"));
}

(globalThis as any).__GAME_CHECK__ = async ({ emit, nap, shot, state }: any) => {
  const check = (ok: unknown, what: string) => { if (!ok) throw new Error(what + " " + JSON.stringify({ log, rounds, error: state.error })); };
  const scale = Math.min(game.width / 540, game.height / 960), right = game.width / scale, bottom = game.height / scale;
  const touch = async (kind: string, x: number, y: number, held = 60) => {
    const p = { identifier: 1, clientX: x * scale, clientY: y * scale };
    emit("Touch" + kind, { touches: kind === "End" ? [] : [p], changedTouches: [p] }); await nap(held);
  };
  const tap = async (x: number, y: number) => { await touch("Start", x, y); await touch("End", x, y); };
  const button = [right / 2, bottom / 2 + 75];
  await touch("Start", button[0], button[1], 900); await touch("End", button[0], button[1]);
  check(log.join() === "again", "a long press on the button");
  await touch("Start", button[0], button[1]); await touch("Move", 5, 5); await touch("End", 5, 5);
  await tap(60, bottom - 85); await tap(right / 2, bottom / 2 - 100);
  check(log.join() === "again", "sliding off, a disabled button, or the panel did something");
  await tap(60, 150); check(log.join() === "again,scene", "a label blocks the scene");
  const memory = JSON.stringify(state.memory());
  for (let i = 0; i < 60; i++) { game.ui("UI/Score").text = "得分 " + i; await nap(16); }
  check(JSON.stringify(state.memory()) === memory, "changing text leaks");
  for (let i = 2; i < 7; i++) { game.restart(); for (let n = 0; n < 200 && rounds < i; n++) await nap(20); check(rounds === i, "restart"); await nap(60); }
  check(game.ui("UI/Score").text === "得分 7", "a restart does not bring the text back");
  check(JSON.stringify(state.memory()) === memory, "restarting leaks: " + memory + " became " + JSON.stringify(state.memory()));
  await shot();
  return { log, memory };
};
