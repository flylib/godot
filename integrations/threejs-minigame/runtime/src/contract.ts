export const RUNTIME_VERSION = "0.4.0";
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export type Loop = "none" | "linear" | "pingpong";
export type UiBox = { color: number[]; radius: number; border: number; borderColor: number[] };
export type UiLook = { box: UiBox | null; textColor: number[] };
export type UiText = {
  value: string; size: number; lineHeight: number; lineSpacing: number; outline: number; outlineColor: number[];
  align: "left" | "center" | "right"; valign: "top" | "center" | "bottom"; padding: number[];
};
/**
 * A Godot control. `parent` is an index into `nodes`, or -1 for the whole screen; parents come before their children, and
 * later nodes are drawn over earlier ones. Sides are left, top, right, bottom. Colors are sRGB with alpha, not linear like in 3D.
 */
export type UiNodeSpec = {
  path: string; type: "box" | "label" | "button"; parent: number; visible: boolean; disabled: boolean;
  anchors: number[]; offsets: number[];
  /** Fills the part of its parent that is free of notches and the WeChat menu button, instead of using anchors and offsets. */
  safeArea: boolean;
  /** What is behind it, also in 3D, does not get touches. */
  blocksTouch: boolean;
  text: UiText | null;
  /** `pressed` and `disabled` are for buttons only. */
  looks: { normal: UiLook; pressed: UiLook | null; disabled: UiLook | null };
};
/** `size` is the window size that the UI was designed for in Godot. */
export type UiSpec = { size: number[]; nodes: UiNodeSpec[] };
/**
 * `nodes[].id`, `camera.node` and `interactions[].target` are `extras.lite_id` values in the GLB, not node names.
 * `nodes[].path`, `clips[].source` and `clips[].playerPath` are what the user sees in Godot. Colors are linear.
 */
export type SceneSpec = {
  schemaVersion: 4;
  runtimeVersion: string;
  entryScene: string;
  models: { id: string; file: string }[];
  nodes: { id: string; path: string; visible: boolean }[];
  camera: { model: string; node: string };
  background: number[];
  ambientLight: { color: number[]; intensity: number };
  clips: { id: string; model: string; name: string; player: string; loop: Loop; autoplay: boolean; source: string; playerPath: string }[];
  interactions: { event: "tap"; target: string; action: { type: "playClip"; clip: string } }[];
  ui: UiSpec;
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
/** Names and paths from Godot may contain anything. */
function label(v: unknown, context: string): string {
  need(typeof v === "string" && v.length > 0 && v.length <= 4096, context + ": invalid name");
  return v;
}
function list(v: unknown, name: string, min = 1, max = 32): any[] {
  need(Array.isArray(v) && v.length >= min && v.length <= max, name + ": expected " + min + ".." + max + " entries");
  return v;
}
function number(v: unknown, min: number, max: number, context: string): number {
  need(typeof v === "number" && Number.isFinite(v) && v >= min && v <= max, context + ": invalid number");
  return v;
}
function rgb(v: unknown, context: string): number[] {
  need(Array.isArray(v) && v.length === 3, context + ": expected RGB");
  return v.map(c => number(c, 0, 1, context));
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
  need(files.reduce((n, f) => n + f.bytes, 0) <= 16 * 1024 * 1024, "asset budget exceeded");
  return { schemaVersion: 1, files };
}
function numbers(v: unknown, count: number, min: number, max: number, context: string): number[] {
  need(Array.isArray(v) && v.length === count, context + ": expected " + count + " numbers");
  return v.map(n => number(n, min, max, context));
}
function choice<T extends string>(v: unknown, values: T[], context: string): T {
  need(values.includes(v as T), context + ": unsupported value");
  return v as T;
}
function bool(v: unknown, context: string): boolean {
  need(typeof v === "boolean", context + ": expected boolean");
  return v;
}
function parseUi(input: unknown): UiSpec {
  const ui = record(input, ["size", "nodes"], "ui"), far = 1e5;
  const box = (v: any, at: string): UiBox | null => {
    if (v === null) return null;
    const b = record(v, ["color", "radius", "border", "borderColor"], at);
    return { color: numbers(b.color, 4, 0, 1, at), radius: number(b.radius, 0, far, at), border: number(b.border, 0, far, at), borderColor: numbers(b.borderColor, 4, 0, 1, at) };
  };
  const look = (v: any, at: string): UiLook => {
    const l = record(v, ["box", "textColor"], at);
    return { box: box(l.box, at), textColor: numbers(l.textColor, 4, 0, 1, at) };
  };
  const nodes = list(ui.nodes, "ui nodes", 0, 512).map((v, i): UiNodeSpec => {
    const n = record(v, ["path", "type", "parent", "visible", "disabled", "anchors", "offsets", "safeArea", "blocksTouch", "text", "looks"], "ui node");
    const path = label(n.path, "ui node path"), at = "ui node " + path, type = choice(n.type, ["box", "label", "button"], at);
    need(Number.isInteger(n.parent) && n.parent >= -1 && n.parent < i, at + ": invalid parent");
    need((n.text !== null) === (type !== "box"), at + ": only labels and buttons have text");
    let text: UiText | null = null;
    if (n.text !== null) {
      const t = record(n.text, ["value", "size", "lineHeight", "lineSpacing", "outline", "outlineColor", "align", "valign", "padding"], at);
      need(typeof t.value === "string" && t.value.length <= 4096, at + ": invalid text");
      text = {
        value: t.value, size: number(t.size, 1, 1000, at), lineHeight: number(t.lineHeight, 1, 4000, at), lineSpacing: number(t.lineSpacing, -1000, 1000, at),
        outline: number(t.outline, 0, 1000, at), outlineColor: numbers(t.outlineColor, 4, 0, 1, at),
        align: choice(t.align, ["left", "center", "right"], at), valign: choice(t.valign, ["top", "center", "bottom"], at), padding: numbers(t.padding, 4, -far, far, at),
      };
    }
    const l = record(n.looks, ["normal", "pressed", "disabled"], at);
    need([l.pressed, l.disabled].every(v => (v !== null) === (type === "button")), at + ": only buttons have several looks");
    return {
      path, type, parent: n.parent, visible: bool(n.visible, at), disabled: bool(n.disabled, at), anchors: numbers(n.anchors, 4, -100, 100, at), offsets: numbers(n.offsets, 4, -far, far, at),
      safeArea: bool(n.safeArea, at), blocksTouch: bool(n.blocksTouch, at), text,
      looks: { normal: look(l.normal, at), pressed: l.pressed && look(l.pressed, at), disabled: l.disabled && look(l.disabled, at) },
    };
  });
  return { size: numbers(ui.size, 2, 1, far, "ui size"), nodes };
}
export function parseScene(input: unknown): SceneSpec {
  const s = record(input, ["schemaVersion", "runtimeVersion", "entryScene", "models", "nodes", "camera", "background", "ambientLight", "clips", "interactions", "ui"], "scene");
  need(s.schemaVersion === 4 && s.runtimeVersion === RUNTIME_VERSION, "unsupported scene/runtime schema; export again with the matching addon");
  const models = list(s.models, "models", 1, 1).map((v) => {
    const m = record(v, ["id", "file"], "model");
    need(/^assets\/.+\.glb$/.test(localPath(m.file)), "only local assets/*.glb models are supported");
    return { id: id(m.id, "model id"), file: m.file };
  });
  const modelIds = unique(models.map(m => m.id), "model IDs");
  need(modelIds.has(id(s.entryScene, "entryScene")), "entryScene model missing");
  const nodes = list(s.nodes, "nodes", 1, 4096).map(v => {
    const n = record(v, ["id", "path", "visible"], "node");
    need(typeof n.visible === "boolean", "node visible: expected boolean");
    return { id: id(n.id, "node id"), path: label(n.path, "node path"), visible: n.visible };
  });
  const nodeIds = unique(nodes.map(n => n.id), "node IDs");
  const ui = parseUi(s.ui);
  unique([...nodes, ...ui.nodes].map(n => n.path), "node paths");
  const camera = record(s.camera, ["model", "node"], "camera");
  need(modelIds.has(id(camera.model, "camera model")), "camera model missing");
  need(nodeIds.has(id(camera.node, "camera node")), "camera node missing");
  const background = rgb(s.background, "background");
  const light = record(s.ambientLight, ["color", "intensity"], "ambientLight");
  rgb(light.color, "ambientLight color");
  number(light.intensity, 0, 1000, "ambientLight intensity");
  const clips = list(s.clips, "clips", 0, 512).map(v => {
    const clip = record(v, ["id", "model", "name", "player", "loop", "autoplay", "source", "playerPath"], "clip");
    need(modelIds.has(id(clip.model, "clip model")), "clip model missing");
    need(["none", "linear", "pingpong"].includes(clip.loop), "unsupported clip loop mode");
    need(typeof clip.autoplay === "boolean", "clip autoplay: expected boolean");
    return { id: id(clip.id, "clip id"), model: clip.model, name: str(clip.name, "clip name"), player: id(clip.player, "clip player"), loop: clip.loop as Loop, autoplay: clip.autoplay, source: label(clip.source, "clip source"), playerPath: label(clip.playerPath, "clip player path") };
  });
  const clipIds = unique(clips.map(c => c.id), "clip IDs");
  unique(clips.map(c => c.model + ":" + c.name), "clip names");
  unique(clips.filter(c => c.autoplay).map(c => c.player), "autoplay clips per player");
  const interactions = list(s.interactions, "interactions", 0, 256).map(v => {
    const i = record(v, ["event", "target", "action"], "interaction");
    need(i.event === "tap", "unsupported interaction event");
    const a = record(i.action, ["type", "clip"], "action");
    need(a.type === "playClip" && clipIds.has(id(a.clip, "action clip")), "unsupported action or clip missing");
    need(nodeIds.has(id(i.target, "interaction target")), "interaction target missing");
    return { event: "tap" as const, target: i.target, action: { type: "playClip" as const, clip: a.clip } };
  });
  unique(interactions.map(i => i.target), "tap target");
  return { schemaVersion: 4, runtimeVersion: RUNTIME_VERSION, entryScene: s.entryScene, models, nodes, camera, background, ambientLight: light, clips, interactions, ui };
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
/** Supports untextured self-contained GLB 2.0, never external URI/decoder/JS. */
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
    } else throw new Error("unknown GLB chunk");
    offset += n;
  }
  need(json?.asset?.version === "2.0", "not glTF 2.0");
  // A scene with nothing but a UI has no geometry.
  need((json.buffers === undefined && binBytes === undefined) || Array.isArray(json.buffers) && json.buffers.length === 1 && !("uri" in json.buffers[0]) &&
    Number.isInteger(json.buffers[0].byteLength) && json.buffers[0].byteLength > 0 &&
    binBytes !== undefined && binBytes >= json.buffers[0].byteLength && binBytes - json.buffers[0].byteLength < 4,
    "GLB requires one embedded geometry buffer");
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
    "textured GLB unsupported; test local PNG separately with build:texture");
  need(!(json.meshes ?? []).some((m: any) => m.primitives?.some((p: any) => p.targets)), "morph targets unsupported");
  return json;
}
