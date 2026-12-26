// Part 2, in flat 2D: a walk under cherry trees. Drawn on a 2D canvas; same walk and arm code as in 3D.
import { V, clamp, ease, lerp, reach, walk } from "./shapes.ts";
import type * as T from "three";

type P = [number, number];
const M = 340; // Pixels per metre
const DIST = 3.36;
const TAU = Math.PI * 2;
const random = (i: number) => { const x = Math.sin(i * 127.1 + 3.7) * 43758.5453; return x - Math.floor(x); };
const mod = (a: number, b: number) => ((a % b) + b) % b;
const p = (x: number, y: number): P => [x * M, -y * M];

export class Street {
  /** The timetable, in seconds. */
  cue = { arrive: 3.4, look: 3.6, speak: 4.3 };
  loudness: number[] = [];
  private g: CanvasRenderingContext2D;

  constructor(g: CanvasRenderingContext2D) {
    this.g = g;
  }

  private shape(points: P[], color: string) {
    this.g.beginPath();
    for (const [x, y] of points) this.g.lineTo(x, y);
    this.g.fillStyle = color;
    this.g.fill();
  }

  /** A closed smooth line through the points. */
  private blob(points: P[], color: string) {
    const n = points.length;
    this.g.beginPath();
    this.g.moveTo(...points[0]);
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
      this.g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]);
    }
    this.g.fillStyle = color;
    this.g.fill();
  }

  private oval([x, y]: P, rx: number, ry: number, color: string, turn = 0) {
    this.g.beginPath();
    this.g.ellipse(x, y, rx, ry, turn, 0, TAU);
    this.g.fillStyle = color;
    this.g.fill();
  }

  /** A rounded bar that can be thicker at one end. */
  private limb(a: P, b: P, ra: number, rb: number, color: string) {
    const w = Math.atan2(b[1] - a[1], b[0] - a[0]);
    this.g.beginPath();
    this.g.arc(a[0], a[1], ra * M, w + Math.PI / 2, w + Math.PI * 1.5);
    this.g.arc(b[0], b[1], rb * M, w - Math.PI / 2, w + Math.PI / 2);
    this.g.fillStyle = color;
    this.g.fill();
  }

  private line(width: number, color: string, draw: () => void) {
    this.g.beginPath();
    draw();
    this.g.lineWidth = width;
    this.g.strokeStyle = color;
    this.g.stroke();
  }

  private tree(t: number, x: number, size: number, tones: string[], seed: number) {
    const sway = Math.sin(t * 1.1 + seed) * .025;
    this.shape([p(x - .11 * size, 0), p(x - .05 * size, .9 * size), p(x - .28 * size, 1.5 * size), p(x - .2 * size, 1.52 * size), p(x, 1.15 * size), p(x + .24 * size, 1.6 * size), p(x + .31 * size, 1.56 * size), p(x + .06 * size, .9 * size), p(x + .12 * size, 0)], "#6d4a4f");
    for (let layer = 0; layer < 3; layer++) for (let i = 0; i < 13; i++) {
      const a = random(seed * 31 + i + layer * 50) * TAU;
      const r = Math.sqrt(random(seed * 17 + i + layer * 90));
      const size2 = (.36 - .06 * layer) * size * M;
      this.oval(p(x + Math.cos(a) * r * .95 * size + sway * (layer + 1), (2.2 + Math.sin(a) * r * .42 + layer * .09) * size), size2, size2, tones[layer]);
    }
  }

  at(frame: number) {
    const g = this.g, t = frame / 24, cue = this.cue;
    const go = clamp(t / cue.arrive);
    const d = DIST * (go < .8 ? go * 1.1111 : 1 - Math.pow((1 - go) / .2, 2) * .1111);
    const moving = 1 - ease(t, cue.arrive - .4, cue.arrive + .1);
    const look = ease(t, cue.look, cue.look + .5);
    const push = ease(t, 3.2, 5.6);
    const zoom = 1 + .75 * push;
    const cam = { x: d + .45 - .12 * push, y: 1.12 + .22 * push };
    /** Farther layers move less when the camera moves. */
    const use = (depth: number) => {
      const z = lerp(1, zoom, clamp(depth, .3, 1.6));
      g.setTransform(z, 0, 0, z, 960 - cam.x * depth * z * M, 540 + cam.y * M * z);
    };
    const rect = (x: number, y: number, w: number, h: number, color: string) => { g.fillStyle = color; g.fillRect(x * M, -y * M, w * M, h * M); };

    // Sky, sun, clouds
    g.resetTransform();
    const sky = g.createLinearGradient(0, 0, 0, 1080);
    sky.addColorStop(0, "#87c8ea");
    sky.addColorStop(1, "#ffe6d1");
    g.fillStyle = sky;
    g.fillRect(0, 0, 1920, 1080);
    for (let i = 0; i < 5; i++) {
      const r = 90 + i * 60 * (1 + .03 * Math.sin(t * 2));
      this.oval([1430, 270], r, r, `rgba(255, 247, 209, ${i ? .16 - .03 * i : .9})`);
    }
    for (let i = 0; i < 4; i++) {
      const x = mod(260 + i * 560 + t * 14 - cam.x * 14, 2300) - 190;
      const y = 170 + 90 * random(i + 5);
      for (let k = 0; k < 5; k++) this.oval([x + (k - 2) * 62, y - 28.8 * Math.sin((k * Math.PI) / 4)], 74, 40 + 16 * Math.sin((k * Math.PI) / 4), "rgba(255, 255, 255, .75)");
    }
    // Hills, town
    use(.12);
    for (const [height, color, wave, shift] of [[.95, "#b9c9e6", 1.3, 0], [.62, "#a9c6c4", 1.9, 2]] as [number, string, number, number][]) {
      const hill: P[] = [p(-6, -.3)];
      for (let i = 0; i <= 40; i++) {
        const x = -6 + i * .3;
        hill.push(p(x, height + .16 * Math.sin(x * wave + shift) + .07 * Math.sin(x * 3.7 + shift)));
      }
      this.shape([...hill, p(6, -.3)], color);
    }
    use(.3);
    for (let i = 0; i < 16; i++) {
      const x = -4 + i * .56, h = .45 + .5 * random(i), k = random(i + 40);
      const color = (dark: number) => `rgb(${lerp(217, 197, k) * dark}, ${lerp(199, 182, k) * dark}, ${lerp(207, 204, k) * dark})`;
      rect(x, h, .46, h + .1, color(1));
      this.shape([p(x - .04, h), p(x + .23, h + .16), p(x + .5, h)], color(.86));
      for (let w = 0; w < 4; w++) rect(x + .08 + .19 * (w % 2), h - .1 - .17 * Math.floor(w / 2), .09, .1, "#fff1cf");
    }
    // Trees, wall, path
    use(.62);
    for (let i = 0; i < 7; i++) this.tree(t, -2.9 + i * 1.75, .8, ["#e5a3bd", "#efb7cb", "#f7cbd9"], i + 1);
    rect(-6, .3, 16, .5, "#cfd8c4");
    use(1);
    for (let i = 0; i < 5; i++) this.tree(t, -1.5 + i * 2.75, 1.2, ["#ef9fbd", "#f8bccf", "#ffd8e4"], i + 11);
    rect(-5, .06, 15, 2, "#a9cf95");
    rect(-5, 0, 15, 2, "#f1dcc3");
    rect(-5, -.2, 15, 2, "#e6cbae");
    for (let i = 0; i < 60; i++) this.oval(p(-3 + 10 * random(i), -.02 - .3 * random(i + 99)), 9, 4, "#f9b9cd", random(i + 7) * 3);
    this.girl(t, d, moving, look);
    // Petals: each one's path is a function of time
    for (let i = 0; i < 46; i++) {
      const depth = .7 + .7 * random(i + 300);
      use(depth);
      const y = 3 - mod(t * (.34 + .2 * random(i)) + 3.3 * random(i + 60), 3.3);
      const x = -2 + 8.5 * random(i + 120) - .25 * t + .16 * Math.sin(t * 1.7 + i);
      this.oval(p(x * depth, y), 10 * depth, 5.5 * depth, i % 3 ? "#ffc4d6" : "#fff0f4", t * 2.2 + i);
    }
    use(1.7);
    for (let i = 0; i < 34; i++) {
      const x = -3 + i * .42;
      this.shape([p(x - .05, -.75), p(x + .06 * Math.sin(t * 1.6 + i), -.36 + .1 * random(i)), p(x + .05, -.75)], i % 2 ? "#7fb27a" : "#93c28a");
    }
    g.resetTransform();
  }

  private girl(t: number, d: number, moving: number, look: number) {
    const g = this.g;
    const skin = "#ffdcc6", shade = "#f2c3ab", navy = "#2f4a7d", navy2 = "#263c68", hair = "#4b3142", dark = "#3a2430", red = "#e2474b", red2 = "#c93a40";
    const phase = (d / .84) * TAU;
    const wind = Math.sin(t * 2.3) * .5 + Math.sin(t * 3.7) * .25;
    const bob = -.04 * moving * (.5 + .5 * Math.cos(phase * 2)) + .004 * Math.sin(t * 2.1);
    const lean = .045 * moving - .05 * look;
    const hip = V(0, .735 + bob, 0);
    const neck = V(Math.sin(lean), Math.cos(lean), 0).multiplyScalar(.42).add(hip);
    const at = (v: T.Vector3, x = 0, y = 0): P => p(d + v.x + x, v.y + y);
    // The 3D walk goes along z; here that is x.
    const legs = walk(d, DIST, 1 - moving).map((foot, i) => {
      const [knee, ankle] = reach(hip, V(foot.p.z + (1 - moving) * (i ? -.05 : .05), foot.p.y + .055, 0), .34, .34, V(1, 0, 0));
      return { knee, ankle, pitch: foot.pitch };
    });
    const swing = Math.sin(phase) * .2 * moving;
    const arms = [-1, 1].map((s) => {
      const shoulder = neck.clone().add(V(-.005, -.075, 0));
      const hand = shoulder.clone().add(V(s * swing + .03, -.375 + Math.abs(swing) * .12, 0));
      // The near hand reaches out for a petal.
      if (s > 0) hand.lerp(shoulder.clone().add(V(.29, .06 + .012 * Math.sin(t * 2.1), 0)), look);
      return [shoulder, ...reach(shoulder, hand, .215, .2, V(-1, -.4, 0))];
    });
    const drawArm = ([shoulder, elbow, wrist]: T.Vector3[], sleeve: string, tone: string) => {
      const a = at(elbow), b = at(wrist), w = Math.atan2(b[1] - a[1], b[0] - a[0]);
      this.limb(a, b, .033, .025, tone);
      this.limb(at(shoulder), a, .05, .046, sleeve);
      this.oval([b[0] + Math.cos(w) * .035 * M, b[1] + Math.sin(w) * .035 * M], .045 * M, .03 * M, tone, w);
    };
    const drawLeg = ({ knee, ankle, pitch }: (typeof legs)[0], tone: string, sock: string) => {
      this.limb(at(hip), at(knee), .062, .046, tone);
      this.limb(at(knee), at(ankle), .046, .032, sock);
      const [x, y] = at(ankle), c = Math.cos(pitch), s = Math.sin(pitch);
      this.oval([x + (.032 * c - .018 * s) * M, y + (.032 * s + .018 * c) * M], .085 * M, .036 * M, "#4a2f27", pitch);
    };
    /** Draws in the space of the head, which turns up around the neck. */
    const inHead = (draw: () => void) => {
      g.save();
      g.translate(...at(neck, .015, .235));
      g.rotate(-.24 * look + .02 * Math.sin(phase * 2) * moving);
      g.scale(.232 * M, -.232 * M);
      draw();
      g.restore();
    };
    drawArm(arms[0], "#d3d9e6", shade);
    drawLeg(legs[1], shade, navy2);
    drawLeg(legs[0], skin, navy);
    inHead(() => this.blob([[-.2, 1.1], [.45, .95], [.35, .1], [.05, -.75], [-.35 - .1 * wind, -1.22], [-.95 - .16 * wind, -1.12], [-1.13 - .05 * wind, -.45], [-1.1, .35], [-.8, .88]], "#3c2635"));
    this.limb(at(neck, 0, .07), at(neck, 0, -.03), .043, .05, shade);
    // Skirt and blouse
    const hem = .03 * wind + .05 * swing;
    const skirt = [at(hip, -.108, .06), at(hip, .108, .06), at(hip, .225 + hem * .4, -.24), at(hip, -.245 + hem, -.25)];
    this.shape(skirt, navy);
    for (let i = 1; i < 6; i++) this.line(4, navy2, () => {
      g.moveTo(lerp(skirt[0][0], skirt[1][0], i / 6), lerp(skirt[0][1], skirt[1][1], i / 6));
      g.lineTo(lerp(skirt[3][0], skirt[2][0], i / 6), lerp(skirt[3][1], skirt[2][1], i / 6));
    });
    this.blob([at(neck, -.075, -.012), at(neck, .07, -.012), at(neck, .125, -.12), at(hip, .118, .16), at(hip, .11, .045), at(hip, -.11, .045), at(hip, -.112, .16), at(neck, -.125, -.12)], "#fdfbf8");
    this.shape([at(neck, -.085, .005), at(neck, .06, .008), at(neck, .105, -.13), at(neck, -.02, -.085), at(neck, -.15, -.12)], navy);
    for (const s of [-1, 1]) this.shape([at(neck, .085, -.125), at(neck, .085 + s * .05 + .012 * wind, -.235), at(neck, .085 + s * .008 + .012 * wind, -.225)], red);
    this.oval(at(neck, .085, -.128), .022 * M, .018 * M, red2);
    // Face, seen from the side
    const talk = this.loudness[Math.round((t - this.cue.speak) * 24)] ?? 0;
    let blink = 0;
    for (const b of [1.2, 2.9, 5.55]) blink = Math.max(blink, 1 - Math.abs(t - b) / .085);
    inHead(() => {
      this.blob([[-.55, .75], [0, .95], [.55, .82], [.84, .42], [.86, .12], [.98, -.1], [.86, -.24], [.8, -.5], [.55, -.8], [.25, -.9], [-.25, -.62], [-.6, -.2]], skin);
      const up = .05 * look;
      if (blink > .6) this.line(.05, dark, () => g.arc(.5, .06, .17, Math.PI * 1.15, Math.PI * 1.85));
      else {
        this.oval([.5, -.03], .15, .26, "#fff");
        this.oval([.54, -.03 + up], .105, .21, "#4a7fb5");
        this.oval([.55, -.03 + up], .06, .13, dark);
        this.oval([.58, .08 + up], .04, .055, "#fff");
        this.line(.065, dark, () => g.arc(.5, -.02, .235, Math.PI * .16, Math.PI * .84));
      }
      this.line(.045, hair, () => { g.moveTo(.36, .4 + up); g.lineTo(.66, .43 + up); });
      this.oval([.4, -.42], .13, .07, "#ffb3a8");
      if (talk > .08) this.oval([.68, -.5], .07 + .03 * talk, .04 + .11 * talk, "#9c3038");
      else this.line(.035, dark, () => g.arc(.66, -.42, .11, Math.PI * 1.15, Math.PI * 1.75));
      this.oval([-.16, -.08], .11, .17, shade);
      // Hair in front, bow
      this.blob([[-1, .15], [-.86, .82], [-.15, 1.16], [.55, 1.02], [.9, .58], [.86, .34], [.7, .5], [.55, .24], [.38, .5], [.2, .18], [.02, .42], [-.03, -.3], [-.12 - .04 * wind, -.86], [-.34 - .07 * wind, -1], [-.6, -.75], [-.8, -.3]], hair);
      this.blob([[-.7, .62], [-.1, .93], [.42, .84], [.4, .74], [-.1, .8], [-.62, .5]], "#5f4154");
      for (const s of [-1, 1]) this.shape([[-.42, .98], [-.42 + s * .34, 1.24 - .05 * s], [-.42 + s * .36, .84 - .05 * s]], red);
      this.oval([-.42, .98], .08, .09, red2);
    });
    drawArm(arms[1], "#eef1f7", skin);
  }
}
