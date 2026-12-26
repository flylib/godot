// Part 1, in 3D: a girl walks in, waves, hears her name. `at` shows any moment.
import * as T from "three";
import { Actor } from "./actor.ts";
import { V, add, clamp, during, ease, lerp, toon, walk } from "./shapes.ts";

export const FROM = -2.7;
export const DIST = 2.6;

export class Classroom {
  /** The timetable, in seconds. */
  cue = { arrive: 2.5, wave: [2.9, 4.9], voice: 5.1, turn: 5.35, medium: 2.75, close: 6.3, speak: 7.3 };
  loudness: number[] = [];
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(30, 16 / 9, 0.05, 60);
  girl = new Actor({ skin: 0xffdcc6, hair: 0x4b3142, iris: 0x4a7fb5, shirt: 0xffffff, skirt: 0x2f4a7d, tie: 0xe2474b });
  private sky = new T.HemisphereLight(0xdfeeff, 0xd9b48c, 1.75);
  private sun = new T.DirectionalLight(0xffe2b0, 3.1);
  private rim = new T.DirectionalLight(0x9fc4ff, 0);

  constructor() {
    this.scene.background = new T.Color(0xbfe3f5);
    const box = (w: number, h: number, d: number, m: T.Material, x: number, y: number, z: number, parent: T.Object3D = this.scene) => add(parent, new T.BoxGeometry(w, h, d), m, x, y, z);
    const wall = toon(0xf3ead8), wood = toon(0xc98f5a), top = toon(0xe2b077), steel = toon(0x8b98a5), frame = toon(0x9a6a43), trim = toon(0xb9c7a8), chalk = toon(0xffe08a);

    // Floor, back wall and blackboard
    box(9, .1, 9, toon(0xd8a873), 0, -.05, 2.8);
    for (let i = 0; i < 18; i++) box(.012, .004, 9, toon(0xb98652), -4.25 + i * .5, .001, 2.8).castShadow = false;
    box(9, 3.2, .1, wall, 0, 1.6, -1.25);
    box(9, .9, .02, trim, 0, .45, -1.19);
    box(4.4, 1.35, .05, toon(0x2f6b55), 0, 1.65, -1.17);
    for (const [w, h, x, y] of [[4.56, .08, 0, 2.36], [4.56, .08, 0, .94], [.08, 1.5, -2.24, 1.65], [.08, 1.5, 2.24, 1.65]]) box(w, h, .09, frame, x, y, -1.16);
    for (let i = 0; i < 5; i++) box(.5 - .06 * (i % 3), .02, .01, toon(0xe8f3ea), -1.5 + .1 * (i % 2), 2.05 - i * .17, -1.135).castShadow = false;
    add(this.scene, new T.TorusGeometry(.17, .012, 8, 32), chalk, 1.45, 1.8, -1.135);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      box(.012, .09, .01, chalk, 1.45 + Math.sin(a) * .27, 1.8 + Math.cos(a) * .27, -1.135).rotation.z = -a;
    }
    // The sun comes in through the windows on the left
    box(.1, .9, 9, wall, -4.2, .45, 2.8);
    box(.1, .6, 9, wall, -4.2, 2.9, 2.8);
    for (let i = 0; i < 5; i++) {
      box(.12, 1.8, .35, wall, -4.2, 1.75, -1.1 + i * 1.95);
      if (i === 4) break;
      box(.05, 1.8, .05, frame, -4.2, 1.75, -.12 + i * 1.95);
      box(.05, .05, 1.6, frame, -4.2, 1.9, -.12 + i * 1.95);
    }
    box(.1, 3.2, 9, wall, 4.2, 1.6, 2.8);
    // Desks and chairs
    for (const x of [-2.6, -1.05, 1.05, 2.6]) for (const z of [1.75, 3.2, 4.65]) {
      const g = new T.Group();
      g.position.set(x, 0, z);
      this.scene.add(g);
      box(.68, .04, .46, top, 0, .7, 0, g);
      box(.6, .12, .4, wood, 0, .62, 0, g);
      box(.4, .03, .38, top, 0, .42, .52, g);
      box(.4, .26, .025, top, 0, .74, .71, g);
      for (const a of [-1, 1]) {
        box(.025, .66, .025, steel, a * .3, .33, .19, g);
        box(.025, .66, .025, steel, a * .3, .33, -.19, g);
        box(.022, .42, .022, steel, a * .18, .21, .36, g);
        box(.022, .85, .022, steel, a * .18, .425, .7, g);
      }
    }
    [0xd9534f, 0x4f86d9, 0x57b38a].forEach((c, i) => (box(.2, .03, .27, toon(c), -1.05, .735 + i * .03, 1.72).rotation.y = i * .16));

    // Light
    this.sun.position.set(-7, 5.2, 3.6);
    this.sun.target.position.set(0, .8, .8);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    Object.assign(this.sun.shadow.camera, { left: -6, right: 6, top: 5, bottom: -5, near: .5, far: 20 });
    this.sun.shadow.normalBias = .02;
    this.sun.shadow.radius = 3;
    this.rim.position.set(3, 2.5, -1);
    this.scene.add(this.sky, this.sun, this.sun.target, this.rim, this.girl.root);
  }

  private shot(mm: number, x: number, y: number, z: number, tx: number, ty: number, tz: number) {
    this.camera.fov = (2 * Math.atan((36 * 9) / 16 / 2 / mm) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(x, y, z);
    this.camera.lookAt(tx, ty, tz);
  }

  /** Everything on screen depends on the frame alone, so any frame can be drawn first. */
  at(frame: number) {
    const t = frame / 24, cue = this.cue;
    const go = clamp(t / cue.arrive);
    const d = DIST * (go < .8 ? go * 1.1111 : 1 - Math.pow((1 - go) / .2, 2) * .1111);
    const moving = 1 - ease(t, cue.arrive - .35, cue.arrive + .15);
    const phase = (d / .84) * Math.PI * 2;
    const turned = ease(t, cue.arrive - .25, cue.arrive + .45);
    const wave = during(t, cue.wave[0], cue.wave[1], .35, .4);
    const turn = ease(t, cue.turn, cue.turn + .38);
    const shock = ease(t, cue.turn + .22, cue.turn + .5) * (1 - .45 * ease(t, cue.speak + .9, cue.speak + 1.5));
    const talk = this.loudness[frame - Math.round(cue.speak * 24)] ?? 0;
    const swing = Math.sin(phase) * .17 * moving;
    const wag = Math.sin((t - cue.wave[0]) * Math.PI * 2 * 2.1);
    const breath = Math.sin(t * 2.1);
    let blink = 0;
    for (const b of [.9, 2.65, 4.3, 6.75, 8.9, 9.05]) blink = Math.max(blink, 1 - Math.abs(t - b) / .085);
    const hop = shock * Math.sin(Math.PI * clamp((t - cue.turn - .2) / .35)) * .03;
    this.girl.pose({
      pos: V(FROM + d, 0, .35), yaw: lerp(Math.PI / 2, .12, turned), bob: -.04 * moving * (.5 + .5 * Math.cos(phase * 2)) - .006 + hop,
      lean: .05 * moving - .07 * shock, twist: Math.sin(phase) * .11 * moving + .12 * turn, breath,
      headYaw: .06 * wag * wave + .72 * turn, headPitch: .01 * breath - .03 * shock + .05 * wave, headRoll: -.09 * wave + .05 * wag * wave + .05 * ease(t, 8.6, 9.2),
      handL: V(.215, -.07 + Math.abs(swing) * .25, .045 + swing).lerp(V(.41 + .08 * wag, .6, .13), wave).lerp(V(.12, .17, .2), shock * .9),
      handR: V(-.215, -.07 + Math.abs(swing) * .25, .045 - swing).lerp(V(-.11, .14, .21), shock * .75),
      palm: wave, feet: walk(d, DIST, turned),
      face: {
        smile: clamp(.35 + .65 * wave) * (1 - shock), surprise: shock * (1 - .7 * clamp(talk * 2)), mouth: Math.max(talk, .35 * wave), blink: clamp(blink),
        eyeX: .75 * ease(t, cue.voice + .12, cue.voice + .25) * (1 - .55 * turn), eyeY: .1 * shock,
      },
    });
    if (t < cue.medium) {
      const k = ease(t, 0, 3);
      this.shot(32, 1.9 - .5 * k, 1.62, 4.3 - .45 * k, -1.1 + .75 * k, 1.02, .2);
    } else if (t < cue.close) {
      const k = ease(t, 2.7, 6.3);
      this.shot(45, .35 - .1 * k, 1.36, 3.1 - .35 * k, -.04, 1.24, .35);
    } else {
      const k = ease(t, cue.close, 10);
      this.shot(70, .62 - .1 * k, 1.44, 2 - .42 * k, -.02, 1.4, .38);
    }
    const mood = ease(t, cue.close - .1, 8.6);
    this.sun.color.set(0xffe2b0).lerp(new T.Color(0xffb478), mood);
    this.sun.intensity = 3.1 - .5 * mood;
    this.sky.intensity = 1.75 - .55 * mood;
    this.rim.intensity = 1.6 * mood;
    this.scene.updateMatrixWorld(true);
  }
}
