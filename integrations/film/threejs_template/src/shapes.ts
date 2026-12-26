// Shapes, materials, timing curves and body maths, made in code.
import * as T from "three";

export const V = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Goes from 0 to 1 between the times a and b, with a soft start and end. */
export function ease(t: number, a: number, b: number): number {
  const x = clamp((t - a) / (b - a));
  return x * x * x * (x * (6 * x - 15) + 10);
}

/** 1 between a and b, with soft edges. */
export const during = (t: number, a: number, b: number, i = 0.3, o = 0.3) => ease(t, a, a + i) * (1 - ease(t, b - o, b));

// Three flat tones of light, as in a cel drawing.
const steps = new T.DataTexture(new Uint8Array([120, 190, 255]), 3, 1, T.RedFormat);
steps.needsUpdate = true;
export const toon = (color: number) => new T.MeshToonMaterial({ color, gradientMap: steps });

export const ball = new T.SphereGeometry(1, 32, 24);
export const lathe = (points: number[][]) => new T.LatheGeometry(points.map(([r, y]) => new T.Vector2(r, y)), 40);

export function add(parent: T.Object3D, shape: T.BufferGeometry, material: T.Material, x = 0, y = 0, z = 0, size: [number, number, number] = [1, 1, 1]) {
  const o = new T.Mesh(shape, material);
  o.position.set(x, y, z);
  o.scale.set(...size);
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}

/** From the origin down to `length`, round at both ends. */
export function limb(top: number, bottom: number, length: number): T.BufferGeometry {
  const shape = new T.CapsuleGeometry(1, 1, 6, 16);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const r = y > 0 ? top : bottom;
    p.setXYZ(i, p.getX(i) * r, y > 0 ? (y - 0.5) * top : (y + 0.5) * bottom - length, p.getZ(i) * r);
  }
  shape.computeVertexNormals();
  return shape;
}

/** Two-bone IK: returns the joint, bent towards `pole`, and the end. */
export function reach(a: T.Vector3, b: T.Vector3, l1: number, l2: number, pole: T.Vector3): [T.Vector3, T.Vector3] {
  const dir = b.clone().sub(a);
  const d = clamp(dir.length(), 0.05, (l1 + l2) * 0.999);
  dir.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const up = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const joint = a.clone().addScaledVector(dir, x).addScaledVector(up, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
  return [joint, a.clone().addScaledVector(dir, d)];
}

export type Foot = { p: T.Vector3; pitch: number; planted: boolean };

/** Left and right foot after walking d of `total` metres. A planted foot does not slide. */
export function walk(d: number, total: number, rest: number, step = 0.42): Foot[] {
  return [0, 1].map((i) => {
    const p = d / (2 * step) + i * 0.5;
    const n = Math.floor(p);
    const f = p - n;
    const plant = (k: number) => clamp((k - i * 0.5 + 0.25) * 2 * step, 0, total);
    let at = plant(n);
    let lift = 0;
    let pitch = 0;
    if (f > 0.5) {
      const x = (f - 0.5) * 2;
      at = lerp(at, plant(n + 1), x * x * (3 - 2 * x));
      lift = Math.sin(Math.PI * x) * 0.075;
      pitch = Math.sin(Math.PI * 2 * x) * 0.35;
    }
    return {
      p: V(i ? -0.07 : 0.07, lift * (1 - rest) + Math.sin(Math.PI * rest) * 0.02, (at - d) * (1 - rest)),
      pitch: pitch * (1 - rest),
      planted: f <= 0.5,
    };
  });
}
