import type { Game } from "./types/lite";

// 场景加载后运行一次，重新开始时再运行一次。全部接口见 types/lite.d.ts。
export default function main(game: Game) {
  const robot = game.get("Robot"); // 场景里的节点路径
  const speed = 1; // 改大一些，机器人就转得更快

  let time = 0;
  game.onUpdate((delta) => {
    time += delta * speed;
    robot.rotation.y = Math.sin(time) * 0.5;
  });

  // 点击机器人会点头：那是在场景里用 LiteInteraction 设置的，这里可以再加别的。
  let taps = 0;
  robot.onTap(() => {
    taps += 1;
    console.log("点击次数", taps);
  });
}
