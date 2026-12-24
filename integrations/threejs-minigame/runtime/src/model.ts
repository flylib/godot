import { AmbientLight, AnimationMixer, Color, LoopOnce, LoopPingPong, LoopRepeat, PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { decodeUtf8, inspectGLB, parseManifest, parseScene, verifyManifestScene } from "./contract";
import type { SceneSpec } from "./contract";

const LOOPS = { none: LoopOnce, linear: LoopRepeat, pingpong: LoopPingPong };
/** Names change on the way from Godot through glTF to three.js; extras.lite_id does not. */
export function findByLiteId(root: any, liteId: string): any {
  const found: any[] = [];
  root.traverse((n: any) => { if (n.userData?.lite_id === liteId) found.push(n); });
  if (found.length !== 1) throw new Error("GLB requires exactly one node with lite_id " + liteId + "; found " + found.length);
  return found[0];
}
export function disposeTree(root: any): void {
  const seen = new Set<any>();
  const dispose = (v: any) => {
    if (!v?.dispose || seen.has(v)) return;
    seen.add(v);
    if (v.isMaterial) for (const value of Object.values(v)) {
      if ((value as any)?.isTexture) dispose(value);
    }
    v.dispose();
  };
  root.traverse((o: any) => {
    dispose(o.geometry);
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) dispose(m);
    dispose(o.skeleton);
  });
}
export async function loadLiteScene(read: (path: string) => Promise<ArrayBuffer>) {
  const readBounded = async (path: string, bound: number) => {
    const data = await read(path);
    if (!(data instanceof ArrayBuffer) || data.byteLength > bound) throw new Error("invalid packaged file: " + path);
    return data;
  };
  const manifest = parseManifest(JSON.parse(decodeUtf8(await readBounded("manifest.json", 128 * 1024))));
  // Build step verifies SHA-256; runtime checks length/schema only; all files are bundled in signed app package.
  const verifiedLengthRead = async (path: string) => {
    const entry = manifest.files.find(f => f.path === path);
    if (!entry) throw new Error("missing asset: " + path);
    const bytes = await readBounded(path, entry.bytes);
    if (bytes.byteLength !== entry.bytes) throw new Error("asset byte count mismatch: " + path);
    return bytes;
  };
  const spec = parseScene(JSON.parse(decodeUtf8(await verifiedLengthRead("scene.json"))));
  verifyManifestScene(manifest, spec);
  const scene = new Scene();
  scene.background = new Color(...(spec.background as [number, number, number]));
  const light = spec.ambientLight;
  scene.add(new AmbientLight(new Color(light.color[0], light.color[1], light.color[2]), light.intensity));
  const models = new Map<string, { gltf: any; mixer: AnimationMixer }>();
  const actions = new Map<string, any>();
  const dispose = () => {
    for (const m of models.values()) { m.mixer.stopAllAction(); m.mixer.uncacheRoot(m.gltf.scene); }
    disposeTree(scene); scene.clear(); models.clear(); actions.clear();
  };
  try {
    for (const model of spec.models) {
      const data = await verifiedLengthRead(model.file);
      inspectGLB(data);
      const gltf = await new GLTFLoader().parseAsync(data, "");
      scene.add(gltf.scene); // add before resolution, so failure disposes the loaded assets.
      models.set(model.id, { gltf, mixer: new AnimationMixer(gltf.scene) });
    }
    const camera = findByLiteId(models.get(spec.camera.model)!.gltf.scene, spec.camera.node);
    if (!(camera instanceof PerspectiveCamera)) throw new Error("not a perspective camera: " + spec.camera.node);
    for (const clip of spec.clips) {
      const m = models.get(clip.model)!;
      const candidates = m.gltf.animations.filter((c: any) => c.name === clip.name);
      if (candidates.length !== 1 || candidates[0].duration <= 0) throw new Error("missing, duplicate, or empty clip: " + clip.name);
      const action = m.mixer.clipAction(candidates[0]);
      action.setLoop(LOOPS[clip.loop], clip.loop === "none" ? 1 : Infinity);
      action.clampWhenFinished = true; // Godot keeps the last pose.
      actions.set(clip.id, action);
    }
    // Like Godot, one player plays one animation at a time.
    const play = (id: string) => {
      const player = spec.clips.find(c => c.id === id)!.player;
      const others = spec.clips.filter(c => c.player === player && c.id !== id).map(c => actions.get(c.id)).filter(a => a.isScheduled());
      if (others.length) {
        // three.js puts nodes back in their first pose when an action stops; Godot leaves them where they are.
        const poses: [any, any, any, any][] = [];
        scene.traverse((n: any) => { poses.push([n, n.position.clone(), n.quaternion.clone(), n.scale.clone()]); });
        others.forEach(a => a.stop());
        for (const [n, position, quaternion, scale] of poses) { n.position.copy(position); n.quaternion.copy(quaternion); n.scale.copy(scale); }
      }
      actions.get(id).reset().play();
    };
    for (const clip of spec.clips) if (clip.autoplay) play(clip.id);
    const targets = new Map(spec.interactions.map(i => [findByLiteId(scene, i.target), i]));
    const ray = new Raycaster();
    const tap = (ndcX: number, ndcY: number): string | null => {
      scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      ray.setFromCamera(new Vector2(ndcX, ndcY), camera);
      // The nearest object wins, so things in front block what is behind them.
      for (let node: any = ray.intersectObject(scene, true)[0]?.object; node; node = node.parent) {
        const interaction = targets.get(node);
        if (!interaction) continue;
        play(interaction.action.clip);
        return interaction.action.clip;
      }
      return null;
    };
    return {
      spec: spec as SceneSpec, scene, camera, models, actions, play, tap, dispose,
      update: (seconds: number) => { for (const m of models.values()) m.mixer.update(seconds); },
    };
  } catch (err) { dispose(); throw err; }
}
