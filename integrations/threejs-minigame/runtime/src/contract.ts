export const RUNTIME_VERSION = "0.1.0";
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export type SceneSpec = {
  schemaVersion: 1;
  runtimeVersion: string;
  entryScene: string;
  models: { id: string; file: string; targetNode: string }[];
  camera: { model: string; node: string };
  ambientLight: { color: number[]; intensity: number };
  clips: { id: string; model: string; name: string; loop: "none" }[];
  interactions: { event: "tap"; target: string; action: { type: "playClip"; clip: string } }[];
};
export type Manifest = { schemaVersion: 1; files: { path: string; bytes: number; sha256: string }[] };
function need(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function record(v: any, keys: string[], context: string): any {
  need(v && typeof v === "object" && !Array.isArray(v), context + ": expected object");
  need(Object.keys(v).length === keys.length && keys.every(k => Object.prototype.hasOwnProperty.call(v, k)),
    context + ": unexpected or missing fields");
  return v;
}
function str(v: unknown, context: string): string {
  need(typeof v === "string" && v.length > 0 && v.length <= 128 && v.trim() === v, context + ": invalid string");
  return v;
}
function id(v: unknown, context: string): string {
  const s = str(v, context);
  need(/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(s), context + ": invalid id");
  return s;
}
function list(v: unknown, name: string): any[] {
  need(Array.isArray(v) && v.length > 0 && v.length <= 32, name + ": expected 1..32 entries");
  return v;
}
function number(v: unknown, min: number, max: number, context: string): number {
  need(typeof v === "number" && Number.isFinite(v) && v >= min && v <= max, context + ": invalid number");
  return v;
}
function unique<T>(a: T[], name: string): Set<T> {
  const set = new Set(a);
  need(set.size === a.length, name + ": duplicate value");
  return set;
}
/** Only package-local normalized relative assets, never a URL or traversal. */
export function localPath(v: unknown): string {
  const s = str(v, "asset path");
  need(s.split("/").every(p => /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(p) && p !== "." && p !== ".."),
    "invalid local asset path: " + s);
  return s;
}
export function parseManifest(input: unknown): Manifest {
  const m = record(input, ["schemaVersion", "files"], "manifest");
  need(m.schemaVersion === 1, "manifest schema unsupported");
  const files = list(m.files, "manifest.files").map((value, i) => {
    const f = record(value, ["path", "bytes", "sha256"], "manifest.files[" + i + "]");
    const path = localPath(f.path);
    const bytes = number(f.bytes, 1, MAX_FILE_BYTES, path + " bytes");
    need(Number.isInteger(bytes), path + ": bytes must be integer");
    need(typeof f.sha256 === "string" && /^[0-9a-f]{64}$/.test(f.sha256), path + ": invalid sha256");
    return { path, bytes, sha256: f.sha256 };
  });
  const paths = unique(files.map(f => f.path), "manifest files");
  need(paths.has("scene.json"), "manifest: scene.json missing");
  need(files.reduce((n, f) => n + f.bytes, 0) <= 16 * 1024 * 1024, "M0 asset budget exceeded");
  return { schemaVersion: 1, files };
}
export function parseScene(input: unknown): SceneSpec {
  const s = record(input, ["schemaVersion", "runtimeVersion", "entryScene", "models", "camera", "ambientLight", "clips", "interactions"], "scene");
  need(s.schemaVersion === 1 && s.runtimeVersion === RUNTIME_VERSION, "unsupported scene/runtime schema");
  const models = list(s.models, "models").map((v) => {
    const m = record(v, ["id", "file", "targetNode"], "model");
    need(/^assets\/.+\.glb$/.test(localPath(m.file)), "M0 accepts local assets/*.glb only");
    return { id: id(m.id, "model id"), file: m.file, targetNode: str(m.targetNode, "targetNode") };
  });
  const modelIds = unique(models.map(m => m.id), "model IDs");
  need(modelIds.has(id(s.entryScene, "entryScene")), "entryScene model missing");
  const camera = record(s.camera, ["model", "node"], "camera");
  need(modelIds.has(id(camera.model, "camera model")), "camera model missing");
  str(camera.node, "camera node");
  const light = record(s.ambientLight, ["color", "intensity"], "ambientLight");
  need(Array.isArray(light.color) && light.color.length === 3, "ambientLight.color: expected RGB");
  light.color.forEach((c: unknown) => number(c, 0, 1, "ambientLight color"));
  number(light.intensity, 0, 8, "ambientLight intensity");
  const clips = list(s.clips, "clips").map(v => {
    const clip = record(v, ["id", "model", "name", "loop"], "clip");
    need(modelIds.has(id(clip.model, "clip model")), "clip model missing");
    need(clip.loop === "none", "only non-looping clip supported in M0");
    return { id: id(clip.id, "clip id"), model: clip.model, name: str(clip.name, "clip name"), loop: "none" as const };
  });
  const clipIds = unique(clips.map(c => c.id), "clip IDs");
  unique(clips.map(c => c.model + ":" + c.name), "clip names");
  const interactions = list(s.interactions, "interactions").map(v => {
    const i = record(v, ["event", "target", "action"], "interaction");
    need(i.event === "tap" && modelIds.has(id(i.target, "interaction target")), "unsupported interaction or target missing");
    const a = record(i.action, ["type", "clip"], "action");
    need(a.type === "playClip" && clipIds.has(id(a.clip, "action clip")), "unsupported action or clip missing");
    need(clips.find(c => c.id === a.clip)?.model === i.target, "interaction target and clip model mismatch");
    return { event: "tap" as const, target: i.target, action: { type: "playClip" as const, clip: a.clip } };
  });
  unique(interactions.map(i => i.target), "tap target");
  return { schemaVersion: 1, runtimeVersion: RUNTIME_VERSION, entryScene: s.entryScene, models, camera, ambientLight: light, clips, interactions };
}
export function verifyManifestScene(m: Manifest, s: SceneSpec): void {
  const expected = new Set(["scene.json", ...s.models.map(model => model.file)]);
  need(m.files.length === expected.size && m.files.every(f => expected.has(f.path)), "manifest/scene asset set mismatch");
}
/** GLTFLoader r188 calls TextDecoder during parse; some native hosts lack it. */
export function decodeUtf8(input: ArrayBuffer | ArrayBufferView): string {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  const out: string[] = [];
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    if (b < 0x80) { out.push(String.fromCharCode(b)); continue; }
    const count = b >= 0xc2 && b <= 0xdf ? 1 : b >= 0xe0 && b <= 0xef ? 2 : b >= 0xf0 && b <= 0xf4 ? 3 : 0;
    need(count && i + count <= bytes.length, "invalid UTF-8");
    let cp = b & ((1 << (6 - count)) - 1);
    for (let j = 0; j < count; j++) {
      const c = bytes[i++];
      need((c & 0xc0) === 0x80, "invalid UTF-8 continuation");
      cp = (cp << 6) | (c & 0x3f);
    }
    need(cp >= [0, 0x80, 0x800, 0x10000][count] && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff), "invalid UTF-8 codepoint");
    out.push(String.fromCodePoint(cp));
  }
  return out.join("").replace(/^\uFEFF/, "");
}
export function installTextDecoder(scope: any): void {
  if (typeof scope.TextDecoder === "function") return;
  scope.TextDecoder = class LiteTextDecoder {
    constructor(label = "utf-8") { if (!/^utf-?8$/i.test(label)) throw new Error("M0 supports UTF-8 only"); }
    decode(input?: ArrayBuffer | ArrayBufferView) { return input ? decodeUtf8(input) : ""; }
  };
}
/**
 * three r188 FileLoader calls `new AbortController()` in its constructor, and GLTFLoader builds a FileLoader
 * for every parse. WeChat Mini Game has no AbortController. The signal only records state: M0 never fetches,
 * so nothing listens to it. Replace this before enabling any network loader.
 */
export function installAbortController(scope: any): void {
  if (typeof scope.AbortController === "function") return;
  scope.AbortController = class LiteAbortController {
    readonly signal: { aborted: boolean; reason: unknown } = { aborted: false, reason: undefined };
    abort(reason?: unknown) {
      if (this.signal.aborted) return;
      this.signal.aborted = true;
      this.signal.reason = reason ?? new Error("aborted");
    }
  };
}
/** M0 supports untextured self-contained GLB 2.0, never external URI/decoder/JS. */
export function inspectGLB(buffer: ArrayBuffer): any {
  need(buffer instanceof ArrayBuffer && buffer.byteLength >= 20 && buffer.byteLength <= MAX_FILE_BYTES, "invalid GLB size");
  const v = new DataView(buffer);
  need(v.getUint32(0, true) === 0x46546c67 && v.getUint32(4, true) === 2 && v.getUint32(8, true) === buffer.byteLength, "invalid GLB v2 header");
  let offset = 12, json: any = null, binBytes: number | undefined;
  while (offset < buffer.byteLength) {
    need(offset + 8 <= buffer.byteLength, "truncated GLB chunk");
    const n = v.getUint32(offset, true), type = v.getUint32(offset + 4, true);
    offset += 8;
    need(n % 4 === 0 && offset + n <= buffer.byteLength, "invalid GLB chunk size");
    if (type === 0x4e4f534a) {
      need(json === null && offset === 20, "GLB must have a single first JSON chunk");
      json = JSON.parse(decodeUtf8(new Uint8Array(buffer, offset, n)));
    } else if (type === 0x004e4942) {
      need(json !== null && binBytes === undefined, "unexpected GLB BIN chunk");
      binBytes = n;
    } else throw new Error("M0 rejects unknown GLB chunk");
    offset += n;
  }
  need(json?.asset?.version === "2.0", "not glTF 2.0");
  need(Array.isArray(json.buffers) && json.buffers.length === 1 && !("uri" in json.buffers[0]) &&
    Number.isInteger(json.buffers[0].byteLength) && json.buffers[0].byteLength > 0 &&
    binBytes !== undefined && binBytes >= json.buffers[0].byteLength && binBytes - json.buffers[0].byteLength < 4,
    "M0 requires one embedded geometry buffer");
  const allowedExtensions = new Set(["KHR_materials_unlit", "KHR_lights_punctual", "KHR_materials_specular", "KHR_materials_ior", "KHR_materials_emissive_strength"]);
  // Godot marks its single root with an optional extension. GLTFDocument.xml
  // documents that an unaware glTF client treats it like KEEP_ROOT. Permit only
  // that marker with a single root, never an unknown required extension.
  for (const e of json.extensionsRequired ?? []) need(allowedExtensions.has(e), "unsupported required glTF extension: " + e);
  for (const e of json.extensionsUsed ?? []) {
    if (e === "GODOT_single_root") {
      need((json.scenes?.length ?? 0) === 1 && json.scenes[0].nodes?.length === 1, "invalid GODOT_single_root marker");
    } else need(allowedExtensions.has(e), "unsupported glTF extension: " + e);
  }
  need((json.images?.length ?? 0) === 0 && (json.textures?.length ?? 0) === 0,
    "textured GLB unsupported in M0; test local PNG separately with build:texture");
  return json;
}
