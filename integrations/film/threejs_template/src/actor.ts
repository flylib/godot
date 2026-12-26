// A person made only of code. `pose` puts the whole body into one position.
import * as T from "three";
import { V, add, ball, lathe, limb, reach, toon } from "./shapes.ts";
import type { Foot } from "./shapes.ts";

export type Look = { skin: number; hair: number; iris: number; shirt: number; skirt: number; tie: number };
export type Face = { smile: number; surprise: number; mouth: number; blink: number; eyeX: number; eyeY: number };
export type Pose = {
  pos: T.Vector3; yaw: number; bob: number; lean: number; twist: number; breath: number;
  headYaw: number; headPitch: number; headRoll: number;
  /** Hands are in the space of the chest, feet in that of the root. Left is +x: the actor faces +z. */
  handL: T.Vector3; handR: T.Vector3; palm: number; feet: Foot[]; face: Face;
};

const DOWN = V(0, -1, 0);
const UP = V(0, 1, 0);
const FRONT = V(0, 0, 1);
const R = 0.215;

export class Actor {
  root = new T.Group();
  hips = new T.Group();
  chest = new T.Group();
  head = new T.Group();
  parts: Record<string, T.Mesh> = {};
  private eyes: T.Group[] = [];
  private irises: T.Group[] = [];
  private brows: T.Mesh[] = [];
  private mouth: T.Mesh;
  private smile: T.Mesh;

  constructor(look: Look) {
    const skin = toon(look.skin), hair = toon(look.hair), shirt = toon(look.shirt), skirt = toon(look.skirt), tie = toon(look.tie);
    const dark = toon(0x3a2430), white = toon(0xffffff), shoe = toon(0x4a2f27);
    this.root.add(this.hips);
    this.hips.add(this.chest);
    this.chest.add(this.head);

    // Clothes
    add(this.hips, lathe([[.1, -.05], [.235, -.27], [.245, -.27], [.19, -.12], [.135, 0], [.125, .06]]), skirt);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      add(this.hips, new T.BoxGeometry(.012, .24, .02), skirt, Math.sin(a) * .197, -.135, Math.cos(a) * .197).rotation.set(-.43, a, 0, "YXZ");
    }
    add(this.chest, lathe([[0, -.02], [.128, 0], [.125, .1], [.15, .24], [.145, .33], [.1, .385], [.05, .4], [0, .4]]), shirt, 0, 0, 0, [1, 1, .78]);
    add(this.chest, lathe([[.14, .32], [.1, .37], [.155, .27], [.15, .33], [.105, .392], [.062, .405]]), skirt, 0, .004, 0, [1.03, 1, .84]);
    for (const s of [-1, 1]) add(this.chest, new T.ConeGeometry(.034, .13, 4), tie, s * .026, .2, .126).rotation.z = s * .3;
    add(this.chest, ball, tie, 0, .268, .122, [.026, .022, .018]);
    add(this.chest, new T.CylinderGeometry(.042, .05, .1, 20), skin, 0, .42, 0);

    // Head: a ball with a chin
    const skull = new T.SphereGeometry(R, 48, 36);
    const p = skull.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / R;
      const k = y < 0 ? 1 - .33 * Math.pow(-y, 2.1) : 1;
      p.setXYZ(i, p.getX(i) * k * .97, y * R * (y < 0 ? 1.06 : 1.02), p.getZ(i) * (y < 0 ? 1 - .25 * y * y : 1) * .95);
    }
    skull.computeVertexNormals();
    this.head.position.y = .66;
    const face = add(this.head, skull, skin);
    face.updateMatrixWorld(true);
    const ray = new T.Raycaster();
    /** Puts `o` on the skin at x, y of the face. */
    const onFace = (o: T.Object3D, x: number, y: number, lift: number) => {
      ray.set(V(x, y, 1), V(0, 0, -1));
      const hit = ray.intersectObject(face)[0];
      const normal = hit.face!.normal;
      o.position.copy(hit.point).addScaledVector(normal, lift);
      o.quaternion.setFromUnitVectors(FRONT, normal.clone().lerp(FRONT, .35).normalize());
      this.head.add(o);
    };
    for (const s of [-1, 1]) {
      const eye = new T.Group();
      onFace(eye, s * .083, -.02, -.006);
      this.eyes.push(eye);
      add(eye, ball, white, 0, 0, 0, [.043, .058, .013]);
      const iris = new T.Group();
      eye.add(iris);
      this.irises.push(iris);
      add(iris, ball, toon(look.iris), 0, -.002, .007, [.031, .046, .01]);
      add(iris, ball, dark, 0, 0, .0125, [.018, .028, .007]);
      add(iris, ball, new T.MeshBasicMaterial({ color: 0xffffff }), .011, .02, .018, [.01, .012, .004]);
      add(eye, new T.TorusGeometry(.047, .0062, 8, 24, Math.PI * .8), dark, 0, .008, .006, [1, 1.12, 1]).rotation.z = Math.PI * .1;
      const brow = new T.Mesh(new T.CapsuleGeometry(.0065, .055, 4, 10), hair);
      onFace(brow, s * .083, .075, .004);
      brow.rotateZ(Math.PI / 2);
      this.brows.push(brow);
      const cheek = new T.Mesh(ball, toon(0xffb3a8));
      cheek.scale.set(.026, .012, .003);
      onFace(cheek, s * .115, -.092, 0);
      add(this.head, ball, skin, s * .205, -.03, -.01, [.022, .042, .03]);
    }
    onFace(new T.Mesh(new T.ConeGeometry(.008, .02, 8), skin), 0, -.066, .003);
    this.mouth = new T.Mesh(ball, toon(0x9c3038));
    onFace(this.mouth, 0, -.122, 0);
    this.smile = new T.Mesh(new T.TorusGeometry(.034, .0045, 8, 24, Math.PI * .8), dark);
    onFace(this.smile, 0, -.104, .002);
    this.smile.rotateZ(Math.PI * 1.1);

    // Hair: a cap, a bob at the back, bangs, a bow
    add(this.head, new T.SphereGeometry(R * 1.09, 40, 24, 0, Math.PI * 2, 0, Math.PI * .5), hair, 0, .012, -.016).rotation.x = -.42;
    add(this.head, ball, hair, 0, -.035, -.066, [.222, .235, .17]);
    for (let i = 0; i < 9; i++) {
      const a = (i - 4) / 4;
      add(this.head, ball, hair, a * .165, .112 - .018 * Math.abs(a) - .016 * (i % 2), .172 - .105 * a * a, [.034, .078, .022]).rotation.set(-.22, a * .85, a * .28, "YXZ");
    }
    for (const s of [-1, 1]) {
      add(this.head, ball, hair, s * .198, -.07, .045, [.026, .165, .05]).rotation.z = s * .05;
      add(this.head, new T.ConeGeometry(.04, .085, 4), tie, .15 + s * .038, .185, .03).rotation.z = (s * Math.PI) / 2 - .5;
    }

    // Limbs: every part goes straight from one joint to the next
    for (const s of ["L", "R"]) {
      this.parts["arm" + s] = add(this.root, limb(.05, .043, .215), shirt);
      this.parts["fore" + s] = add(this.root, limb(.034, .026, .2), skin);
      this.parts["thigh" + s] = add(this.root, limb(.062, .046, .34), skin);
      this.parts["shin" + s] = add(this.root, limb(.046, .032, .34), skirt);
      const hand = (this.parts["hand" + s] = add(this.root, ball, skin, 0, 0, 0, [.038, .055, .02]));
      for (let i = 0; i < 4; i++) add(hand, new T.CapsuleGeometry(.24, .9, 4, 8), skin, (i - 1.5) * .52, -1.15 - .12 * (i % 3 ? 1 : 0), 0, [1, 1, 1.7]);
      const out = s === "L" ? -1 : 1;
      add(hand, new T.CapsuleGeometry(.25, .6, 4, 8), skin, out * 1.1, -.3, 0, [1, 1, 1.7]).rotation.z = out * .6;
      this.parts["foot" + s] = add(this.root, ball.clone().translate(0, 0, .35), shoe, 0, 0, 0, [.046, .04, .092]);
    }
  }

  private place(part: string, a: T.Vector3, b: T.Vector3) {
    this.parts[part].position.copy(a);
    this.parts[part].quaternion.setFromUnitVectors(DOWN, b.clone().sub(a).normalize());
  }

  pose(o: Pose) {
    this.root.position.copy(o.pos);
    this.root.rotation.y = o.yaw;
    this.hips.position.set(0, .755 + o.bob, 0);
    this.hips.rotation.y = -o.twist * .5;
    this.chest.position.y = .02;
    this.chest.rotation.set(o.lean, o.twist * 1.5, 0);
    this.chest.scale.set(1, 1 + .012 * o.breath, 1 + .02 * o.breath);
    this.head.rotation.set(o.headPitch - o.lean, o.headYaw, o.headRoll, "YXZ");
    this.root.updateMatrixWorld(true);
    const inverse = this.root.matrixWorld.clone().invert();
    const from = (v: T.Vector3, group: T.Object3D) => group.localToWorld(v.clone()).applyMatrix4(inverse);
    for (const [i, s] of ["L", "R"].entries()) {
      const k = i ? -1 : 1;
      const shoulder = from(V(k * .155, .325, 0), this.chest);
      const [elbow, wrist] = reach(shoulder, from(i ? o.handR : o.handL, this.chest), .215, .2, V(k * .9, -.5, -.6));
      this.place("arm" + s, shoulder, elbow);
      this.place("fore" + s, elbow, wrist);
      const dir = wrist.clone().sub(elbow).normalize();
      const hand = this.parts["hand" + s];
      hand.position.copy(wrist).addScaledVector(dir, .035);
      hand.quaternion.setFromUnitVectors(DOWN, dir).multiply(new T.Quaternion().setFromAxisAngle(UP, k * 1.4 * (1 - o.palm)));
      const hip = from(V(k * .072, -.03, 0), this.hips);
      const [knee, ankle] = reach(hip, o.feet[i].p.clone().add(V(0, .055, 0)), .34, .34, FRONT);
      this.place("thigh" + s, hip, knee);
      this.place("shin" + s, knee, ankle);
      this.parts["foot" + s].position.copy(ankle).add(V(0, -.02, 0));
      this.parts["foot" + s].rotation.set(o.feet[i].pitch, 0, 0);
    }
    const f = o.face;
    for (const i of [0, 1]) {
      const wide = 1 + .2 * f.surprise;
      this.eyes[i].scale.set(wide, Math.max(.07, (1 - f.blink) * wide * (1 - .12 * f.smile)), 1);
      this.irises[i].scale.set(1 - .22 * f.surprise, 1 - .22 * f.surprise, 1);
      this.irises[i].position.set(f.eyeX * .013, f.eyeY * .012, 0);
      this.brows[i].position.y = .075 + .028 * f.surprise + .006 * f.smile;
    }
    const m = Math.max(f.mouth, f.surprise * .62);
    this.mouth.scale.set(.012 + (m > .05 ? .02 * f.smile : 0) + .012 * m, Math.max(.0005, .034 * m), .006 * Math.min(1, m * 8) + .0005);
    this.smile.visible = m <= .08;
    this.root.updateMatrixWorld(true);
  }
}
