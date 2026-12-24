import type { Game } from "./types/lite";

// 场景加载后运行一次，重新开始时再运行一次。全部接口见 types/lite.d.ts。
export default function main(game: Game) {
  console.log("游戏开始");

  // 例子：把 "Robot" 换成场景里的节点路径，去掉前面的 // 。
  // const robot = game.get("Robot");
  // robot.onTap(() => { robot.scale.set(1.2, 1.2, 1.2); });
}
