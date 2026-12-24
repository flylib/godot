import type { Game } from "./types/lite";
import { GOAL, Round, SECONDS } from "./rules";

// 重新开始时会再次运行 main，但这个变量不会重置。用它跳过第二局起的开始按钮。
let playAgain = false;

export default function main(game: Game) {
  const robot = game.get("Robot");
  const button = game.get("Cam/Button"); // 放在相机下面的东西会固定在屏幕上
  const timeLeft = game.get("Cam/Time/Left");
  const points = makePoints(game);
  const round = new Round();
  let playing = false;
  let target = { x: 0, z: 0 };

  function start() {
    playing = true;
    button.visible = false;
    target = randomPlace(robot.position);
    robot.play("Walk");
  }

  function finish() {
    playing = false;
    robot.rotation.y = 0;
    robot.play(round.won ? "Win" : "Lose");
    game.after(1, () => { button.visible = true; });
  }

  button.onTap(() => {
    if (!round.over) return start();
    playAgain = true;
    game.restart();
  });

  robot.onTap(() => {
    if (!playing || robot.isPlaying("Hit")) return; // 弹起来的时候不重复计分
    points[round.hits].visible = true;
    round.hit();
    if (round.over) return finish();
    target = randomPlace(robot.position);
    robot.play("Hit", { onFinished: () => robot.play("Walk") });
  });

  game.onUpdate((delta) => {
    if (!playing) return;
    round.tick(delta);
    timeLeft.scale.x = Math.max(round.left / SECONDS, 0.001);
    if (round.over) return finish();

    const x = target.x - robot.position.x, z = target.z - robot.position.z;
    const distance = Math.hypot(x, z), step = round.speed * delta;
    if (distance <= step) {
      target = randomPlace(robot.position);
      return;
    }
    robot.position.x += (x / distance) * step;
    robot.position.z += (z / distance) * step;
    robot.rotation.y = Math.atan2(x, z); // 面朝前进的方向
  });

  if (playAgain) start();
}

/** 在地面上随机选一个离现在至少 1 米的位置。 */
function randomPlace(from: { x: number; z: number }) {
  for (;;) {
    const x = Math.random() * 2.2 - 1.1, z = Math.random() * 4 - 2.8;
    if (Math.hypot(x - from.x, z - from.z) >= 1) return { x, z };
  }
}

/** 用场景里两个隐藏的模板排出一行得分格，返回还没亮起来的那些。 */
function makePoints(game: Game) {
  const empty = game.get("Cam/Score/Empty"), full = game.get("Cam/Score/Full");
  return Array.from({ length: GOAL }, (_, i) => {
    const x = (i - (GOAL - 1) / 2) * 0.15;
    empty.clone().position.x = x;
    const point = full.clone();
    point.position.x = x;
    point.visible = false;
    return point;
  });
}
