// The film: 10 seconds in 3D, then 6 seconds in 2D, with sound and subtitles.
import * as T from "three";
// @ts-ignore: it is part of vendor/three.js
import { OutlineEffect } from "three";
import { Classroom } from "./classroom.ts";
import { Street } from "./street.ts";

export const FPS = 24;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const TOTAL = 384;
const PART1 = 240;
/** First frame, recording in sound/, subtitle, last frame. */
export const SPOKEN: [number, string, string, number][] = [
  [122, "call", "（画外音）小美！", 146],
  [175, "line", "咦？你是谁呀？", 222],
  [PART1 + 103, "spring", "春天来啦！", PART1 + 138],
];

const RATE = 48000;
const PER_FRAME = RATE / FPS;

/** How loud a recording is during each frame, from 0 to 1. It opens the mouth. */
function loudness(sound: AudioBuffer): number[] {
  const samples = sound.getChannelData(0);
  const out: number[] = [];
  for (let f = 0; (f + 1) * PER_FRAME <= samples.length; f++) {
    let sum = 0;
    for (let i = f * PER_FRAME; i < (f + 1) * PER_FRAME; i++) sum += samples[i] * samples[i];
    out.push(Math.sqrt(sum / PER_FRAME));
  }
  const top = Math.max(...out);
  return out.map((x) => Math.min(1, (x / top) * 1.25));
}

export class Film {
  room = new Classroom();
  street: Street;
  /** The whole soundtrack. */
  sound!: AudioBuffer;
  private g: CanvasRenderingContext2D;
  private renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  private outline: { render(scene: T.Scene, camera: T.Camera): void };

  constructor(canvas: HTMLCanvasElement) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.g = canvas.getContext("2d")!;
    this.street = new Street(this.g);
    this.renderer.setSize(WIDTH, HEIGHT, false);
    this.renderer.shadowMap.enabled = true;
    this.outline = new OutlineEffect(this.renderer, { defaultThickness: 0.0022, defaultColor: [0.2, 0.12, 0.16] });
  }

  async load() {
    const mix = new OfflineAudioContext(1, TOTAL * PER_FRAME, RATE);
    for (const [start, name] of SPOKEN) {
      const recording = await mix.decodeAudioData(await (await fetch(`/sound/${name}.wav`)).arrayBuffer());
      if (name === "line") this.room.loudness = loudness(recording);
      if (name === "spring") this.street.loudness = loudness(recording);
      const source = new AudioBufferSourceNode(mix, { buffer: recording });
      source.connect(mix.destination);
      source.start(start / FPS);
    }
    this.sound = await mix.startRendering();
  }

  show(frame: number) {
    const g = this.g;
    if (frame < PART1) {
      this.room.at(frame);
      this.outline.render(this.room.scene, this.room.camera);
      g.drawImage(this.renderer.domElement, 0, 0);
    } else {
      this.street.at(frame - PART1);
    }
    // A white flash joins the two parts
    g.fillStyle = `rgba(255, 255, 255, ${Math.max(0, 1 - Math.abs(frame + 0.5 - PART1) / 9)})`;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    const text = SPOKEN.find(([first, , , last]) => frame >= first && frame < last)?.[2];
    if (!text) return;
    g.font = '56px "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    g.textAlign = "center";
    g.lineJoin = "round";
    g.lineWidth = 12;
    g.strokeStyle = "#1c1420";
    g.strokeText(text, WIDTH / 2, 1000);
    g.fillStyle = "#fff";
    g.fillText(text, WIDTH / 2, 1000);
  }
}
