export const GOAL = 10; // 点中几次算赢
export const SECONDS = 20; // 一局多少秒

/** 一局的输赢规则，与画面无关。 */
export class Round {
  hits = 0;
  left = SECONDS;

  get won() { return this.hits >= GOAL; }
  get over() { return this.won || this.left <= 0; }
  /** 每点中一次，机器人就跑得更快。单位是米每秒。 */
  get speed() { return 1.2 + this.hits * 0.15; }

  hit() { if (!this.over) this.hits += 1; }
  tick(delta: number) { if (!this.over) this.left = Math.max(0, this.left - delta); }
}
