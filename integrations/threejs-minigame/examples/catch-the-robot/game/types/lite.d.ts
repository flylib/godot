// 由 WeChat Lite 插件生成，请勿修改。
/** 游戏代码能用的全部接口。入口是 game/main.ts 默认导出的函数，场景加载后调用，重新开始时会再调用一次。 */

/** 调用它就取消对应的监听或计时。 */
export type Stop = () => void;

export interface Vector {
  x: number; y: number; z: number;
  set(x: number, y: number, z: number): unknown;
}

export interface PlayOptions {
  /** AnimationPlayer 的节点路径。只有几个播放器里有同名动画时才需要。 */
  player?: string;
  /** 播放到结尾时调用一次。循环播放，或中途被停止、替换时不会调用。 */
  onFinished?: () => void;
}

export interface GameNode {
  /** Godot 场景里的节点路径；复制出来的节点沿用原节点的路径。 */
  readonly path: string;
  /** 相对父节点的位置、旋转（弧度，顺序与 Godot 相同）和缩放。 */
  readonly position: Vector;
  readonly rotation: Vector;
  readonly scale: Vector;
  visible: boolean;
  /** 已经从场景里删除。删除后不能再播放动画或复制。 */
  readonly removed: boolean;
  /** 找这个节点下面的节点，例如 robot.get("Head")。 */
  get(path: string): GameNode;
  /** 点击这个节点或它下面的物体。以手指按下时点中的为准，松开时调用。前面的物体会挡住后面的，隐藏的物体不算。 */
  onTap(fn: () => void): Stop;
  /** 按 Godot 里的名字播放动画，动画库里的写 "库名/动画名"。同一个播放器一次只播一个。 */
  play(animation: string, options?: PlayOptions): void;
  /** 停在当前姿势。 */
  stop(animation: string, options?: { player?: string }): void;
  isPlaying(animation: string, options?: { player?: string }): boolean;
  /** 在同一个父节点下复制一份并显示出来，原节点可以是隐藏的模板。不复制 onTap 和 LiteInteraction。 */
  clone(): GameNode;
  remove(): void;
  /** Three.js 对象，供接口不够用时使用。升级后不保证兼容。 */
  readonly object3D: any;
}

/** Godot 里的 Label、Button、Panel、ColorRect、Control 或 CanvasLayer。位置和样式在 Godot 里设置。 */
export interface UiNode {
  /** Godot 场景里的节点路径。 */
  readonly path: string;
  /** 显示的文字，"\n" 换行，不会自动换行。一行太长时会压窄，放进控件的宽度。只有 Label 和 Button 能设置。 */
  text: string;
  /** 隐藏后，里面的控件也一起隐藏。 */
  visible: boolean;
  /** 禁用后不响应点击，显示 Godot 里设置的禁用样式。只有 Button 能设置。 */
  disabled: boolean;
  /** 点击按钮：在按钮上按下，并在按钮上松开。只有 Button 能用。 */
  onTap(fn: () => void): Stop;
}

export interface Pointer {
  /** 屏幕坐标，左上角是 0, 0。 */
  readonly x: number;
  readonly y: number;
  /** 相对上一次事件移动了多少。 */
  readonly dx: number;
  readonly dy: number;
  /** 手指指向的平面上的一点，例如 on("y", 0) 是地面上的点。指不到时返回 null。 */
  on(axis: "x" | "y" | "z", value: number): { x: number; y: number; z: number } | null;
}

export interface Game {
  /** 屏幕大小，与 Pointer 的坐标单位相同。 */
  readonly width: number;
  readonly height: number;
  /** 按 Godot 场景里的路径找节点，例如 "Robot/Head"。"." 是根节点。找不到时报错。 */
  get(path: string): GameNode;
  /** 按 Godot 场景里的路径找界面节点，例如 "UI/Score"。找不到时报错。 */
  ui(path: string): UiNode;
  /** 每帧调用，delta 是距上一帧的秒数。切到后台时暂停。 */
  onUpdate(fn: (delta: number) => void): Stop;
  /** 过几秒后调用一次。切到后台时暂停计时。 */
  after(seconds: number, fn: () => void): Stop;
  /** 每隔几秒调用一次。切到后台时暂停计时。 */
  every(seconds: number, fn: () => void): Stop;
  /** 第一根手指按下、拖动和松开，不包括落在按钮和底板上的手指。系统打断触摸时也会调用 onRelease。 */
  onPress(fn: (pointer: Pointer) => void): Stop;
  onDrag(fn: (pointer: Pointer) => void): Stop;
  onRelease(fn: (pointer: Pointer) => void): Stop;
  /** 两个节点的包围盒是否重叠，包含下面的物体。隐藏或已删除时为 false。骨骼动画的姿势不计算在内。 */
  overlaps(a: GameNode, b: GameNode): boolean;
  /** 重新加载场景并再次调用 main。main 外面的变量不会重置。 */
  restart(): void;
  /** Three.js 的场景和相机，供接口不够用时使用。升级后不保证兼容。 */
  readonly three: { scene: any; camera: any };
}

declare global {
  /** 微信小游戏接口。 */
  const wx: any;
  const console: Record<"log" | "info" | "warn" | "error", (...data: any[]) => void>;
}
