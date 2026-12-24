import { AmbientLight, Color, PerspectiveCamera, Raycaster, Scene, Vector2 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createAnimator } from "./animation";
import { decodeUtf8, inspectGLB, parseManifest, parseScene, verifyManifestScene } from "./contract";

/** Names change on the way from Godot through glTF to three.js; extras.lite_id does not. */
function indexNodes(root: any): Map<string, any> {
  const found = new Map<string, any>();
  root.traverse((n: any) => {
    const id = n.userData?.lite_id;
    if (id === undefined) return;
    if (found.has(id)) throw new Error("the GLB has several nodes with lite_id " + id);
    found.set(id, n);
  });
  return found;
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
  const { file } = spec.models[0];
  const data = await verifiedLengthRead(file);
  inspectGLB(data);
  const gltf: any = await new GLTFLoader().parseAsync(data, "");
  scene.add(gltf.scene);
  let animator: ReturnType<typeof createAnimator> | undefined;
  // Game code may take nodes out of the scene, so keep what has to be released.
  const loaded: any[] = [];
  gltf.scene.traverse((o: any) => { loaded.push(o); });
  const dispose = () => {
    animator?.dispose();
    for (const o of loaded) if (!o.parent) disposeTree(o);
    disposeTree(scene); scene.clear();
  };
  try {
    const ids = indexNodes(gltf.scene);
    const byId = (id: string) => {
      const node = ids.get(id);
      if (!node) throw new Error("the GLB has no node with lite_id " + id);
      return node;
    };
    const nodes = new Map<string, any>();
    for (const n of spec.nodes) {
      const node = byId(n.id);
      node.visible = n.visible;
      nodes.set(n.path, node);
    }
    gltf.scene.traverse((o: any) => { o.rotation.reorder("YXZ"); }); // Godot's default order; the rotation stays the same.
    const camera = byId(spec.camera.node);
    if (!(camera instanceof PerspectiveCamera)) throw new Error("not a perspective camera: " + spec.camera.node);
    const clips = spec.clips.map(clip => {
      const candidates = gltf.animations.filter((c: any) => c.name === clip.name);
      if (candidates.length !== 1 || candidates[0].duration <= 0) throw new Error("missing, duplicate, or empty clip: " + clip.name);
      return { id: clip.id, player: clip.player, loop: clip.loop, data: candidates[0] };
    });
    const animations = animator = createAnimator(gltf.scene, clips);
    for (const clip of spec.clips) if (clip.autoplay) animations.play(clip.id);
    const targets = new Map(spec.interactions.map(i => [byId(i.target), i.action.clip]));
    /** Filled by game code. */
    const tapHandlers = new WeakMap<any, Set<() => void>>();
    const ray = new Raycaster();
    const isShown = (o: any) => { for (; o; o = o.parent) { if (!o.visible) return false; if (o === scene) return true; } return false; };
    /** The nearest visible object at this point, whether it reacts to taps or not. */
    const pick = (ndcX: number, ndcY: number): any => {
      scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      ray.setFromCamera(new Vector2(ndcX, ndcY), camera);
      // The nearest object wins, so things in front block what is behind them. three.js also hits hidden objects.
      return ray.intersectObject(scene, true).find(hit => isShown(hit.object))?.object ?? null;
    };
    /** Taps what pick() returned earlier. Returns the animation that a LiteInteraction started, if any. */
    const tapObject = (object: any): string | null => {
      if (!isShown(object)) return null; // Hidden or removed since then.
      for (let node = object; node; node = node.parent) {
        const clip = targets.get(node), handlers = [...tapHandlers.get(node) ?? []];
        if (clip === undefined && !handlers.length) continue;
        if (clip !== undefined) animations.play(clip);
        for (const fn of handlers) fn();
        return clip ?? null;
      }
      return null;
    };
    const tap = (ndcX: number, ndcY: number) => tapObject(pick(ndcX, ndcY));
    return { spec, scene, camera, nodes, clips, animator: animations, tapHandlers, pick, tapObject, tap, dispose };
  } catch (err) { dispose(); throw err; }
}
export type LiteScene = Awaited<ReturnType<typeof loadLiteScene>>;
