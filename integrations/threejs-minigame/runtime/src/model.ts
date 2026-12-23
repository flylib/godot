import { AmbientLight, AnimationMixer, Color, LoopOnce, PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { decodeUtf8, inspectGLB, parseManifest, parseScene, verifyManifestScene } from "./contract";
import type { SceneSpec } from "./contract";

export function findUniqueNode(root: any, name: string): any {
  const found: any[] = [];
  root.traverse((n: any) => { if (n.name === name) found.push(n); });
  if (found.length !== 1) throw new Error("GLB requires exactly one node named " + name + "; found " + found.length);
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
  scene.background = new Color("#17283b");
  const light = spec.ambientLight;
  scene.add(new AmbientLight(new Color(light.color[0], light.color[1], light.color[2]), light.intensity));
  const models = new Map<string, { gltf: any; target: any; mixer: AnimationMixer }>();
  const actions = new Map<string, any>();
  const dispose = () => {
    for (const m of models.values()) { m.mixer.stopAllAction(); m.mixer.uncacheRoot(m.gltf.scene); }
    disposeTree(scene); scene.clear(); models.clear(); actions.clear();
  };
  try {
    for (const model of spec.models) {
      const data = await verifiedLengthRead(model.file);
      const json = inspectGLB(data);
      for (const name of [model.targetNode, ...(model.id === spec.camera.model ? [spec.camera.node] : [])]) {
        if ((json.nodes ?? []).filter((n: any) => n.name === name).length !== 1) throw new Error("missing or duplicate raw GLB node: " + name);
      }
      const gltf = await new GLTFLoader().parseAsync(data, "");
      scene.add(gltf.scene); // add before resolution, so failure disposes the loaded assets.
      const target = findUniqueNode(gltf.scene, model.targetNode);
      models.set(model.id, { gltf, target, mixer: new AnimationMixer(gltf.scene) });
    }
    const camera = findUniqueNode(models.get(spec.camera.model)!.gltf.scene, spec.camera.node);
    if (!(camera instanceof PerspectiveCamera)) throw new Error("M0 requires PerspectiveCamera: " + spec.camera.node);
    for (const clip of spec.clips) {
      const m = models.get(clip.model)!;
      const candidates = m.gltf.animations.filter((c: any) => c.name === clip.name);
      if (candidates.length !== 1 || candidates[0].duration <= 0) throw new Error("missing, duplicate, or empty clip: " + clip.name);
      const action = m.mixer.clipAction(candidates[0]);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = false;
      actions.set(clip.id, action);
    }
    const ray = new Raycaster();
    const tap = (ndcX: number, ndcY: number): string | null => {
      scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      ray.setFromCamera(new Vector2(ndcX, ndcY), camera);
      const hits = spec.interactions.map(i => ({ i, hit: ray.intersectObject(models.get(i.target)!.target, true)[0] })).filter(h => h.hit);
      hits.sort((a, b) => a.hit.distance - b.hit.distance);
      if (!hits.length) return null;
      const i = hits[0].i;
      const action = actions.get(i.action.clip);
      action.reset().play();
      return i.action.clip;
    };
    return {
      spec: spec as SceneSpec, scene, camera, models, actions, tap, dispose,
      update: (seconds: number) => { for (const m of models.values()) m.mixer.update(seconds); },
    };
  } catch (err) { dispose(); throw err; }
}
