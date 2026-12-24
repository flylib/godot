export const GOAL = 2;
export class Score {
  private value = 0;
  add(points = 1): number { this.value += points; return this.value; }
}
