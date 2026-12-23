import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, copyFile, realpath, lstat, readdir, mkdtemp, rename } from "node:fs/promises";
import { join, dirname, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
await mkdir(dist, { recursive: true });
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i], value = process.argv[i + 1];
  if (!["--mode", "--fixture", "--name"].includes(key) || !value || options[key] !== undefined) throw new Error("usage: node scripts/build.mjs --mode primitive|texture|robot [--fixture directory] [--name output-name]");
  options[key] = value;
}
const mode = options["--mode"] ?? "robot";
if (!["primitive", "texture", "robot"].includes(mode)) throw new Error("invalid mode");
const name = options["--name"] ?? mode;
if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(name)) throw new Error("invalid output name");
if ((mode === "robot") !== Boolean(options["--fixture"])) throw new Error("robot requires --fixture directory; primitive/texture require no fixture");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const out = join(dist, name);
try { await lstat(out); throw new Error("output exists; choose a fresh --name: " + out); } catch (err) { if (err.code !== "ENOENT") throw err; }
// Bundle the same validation contract used on-device; no external module loading.
const toolsDir = await mkdtemp(join(dist, ".contract-"));
const contractPath = join(toolsDir, "contract.mjs");
await build({ entryPoints: [join(root, "src/contract.ts")], outfile: contractPath, platform: "node", format: "esm", bundle: true });
const { parseManifest, parseScene, verifyManifestScene, inspectGLB } = await import("file://" + contractPath);
let fixtureFiles = [];
if (mode === "robot") {
  const fixture = await realpath(resolve(options["--fixture"]));
  async function checkedFile(path) {
    const candidate = join(fixture, path);
    const safe = await realpath(candidate);
    if (!safe.startsWith(fixture + sep) || safe !== candidate || !(await lstat(candidate)).isFile()) throw new Error("unsafe fixture file: " + path);
    return readFile(candidate);
  }
  const manifestBytes = await checkedFile("manifest.json");
  if (manifestBytes.length > 128 * 1024) throw new Error("manifest too large");
  const manifest = parseManifest(JSON.parse(manifestBytes));
  for (const f of manifest.files) {
    const bytes = await checkedFile(f.path);
    if (bytes.length !== f.bytes || hash(bytes) !== f.sha256) throw new Error("fixture integrity mismatch: " + f.path);
    fixtureFiles.push({ path: f.path, bytes });
  }
  const scene = parseScene(JSON.parse(fixtureFiles.find(f => f.path === "scene.json").bytes));
  verifyManifestScene(manifest, scene);
  for (const m of scene.models) {
    const bytes = fixtureFiles.find(f => f.path === m.file).bytes;
    const json = inspectGLB(Uint8Array.from(bytes).buffer);
    const named = [m.targetNode, ...(m.id === scene.camera.model ? [scene.camera.node] : [])];
    for (const name of named) if ((json.nodes ?? []).filter(n => n.name === name).length !== 1) throw new Error("missing/duplicate GLB node: " + name);
    for (const clip of scene.clips.filter(c => c.model === m.id)) if ((json.animations ?? []).filter(a => a.name === clip.name).length !== 1) throw new Error("missing/duplicate GLB animation: " + clip.name);
  }
  fixtureFiles.push({ path: "manifest.json", bytes: manifestBytes });
}
// Deterministic 2x2 PNG to exercise wx.createImage independently of the GLTF loader.
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const b of bytes) { crc ^= b; for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(tag, data) {
  const type = Buffer.from(tag), n = Buffer.alloc(4), crc = Buffer.alloc(4);
  n.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([n, type, data, crc]);
}
function probePng() {
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(2,0);hdr.writeUInt32BE(2,4); hdr[8]=8; hdr[9]=6;
  const pixels = Buffer.from([0,255,40,40,255,40,255,40,255,0,40,40,255,255,255,255,255,255]);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a","hex"),pngChunk("IHDR",hdr),pngChunk("IDAT",deflateSync(pixels)),pngChunk("IEND",Buffer.alloc(0))]);
}
if (mode === "texture") fixtureFiles.push({ path: "assets/probe.png", bytes: probePng() });
const stage = await mkdtemp(join(dist, ".build-"));
await copyFile(join(root,"template/game.json"),join(stage,"game.json"));
await copyFile(join(root,"template/project.config.json"),join(stage,"project.config.json"));
await copyFile(join(root,"node_modules/three/LICENSE"),join(stage,"THREE-LICENSE.txt"));
for (const f of fixtureFiles) {
  const path = join(stage, f.path);
  await mkdir(dirname(path), { recursive: true }); await writeFile(path, f.bytes);
}
await build({
  entryPoints: [join(root,"src/main.ts")], outfile: join(stage,"game.js"),
  bundle: true, platform: "browser", format: "iife", target: ["es2020"],
  minify: true, sourcemap: false, legalComments: "eof",
  define: { __LITE_MODE__: JSON.stringify(mode) },
  logLevel: "info"
});
const all = [];
async function collect(directory) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a,b)=>a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await collect(path);
    else {
      const bytes = await readFile(path);
      all.push({ path: relative(stage,path).split(sep).join("/"), bytes: bytes.length, sha256: hash(bytes) });
    }
  }
}
await collect(stage);
await rename(stage,out); // publish only complete, verified project
const info = { mode, project: out, three:"0.188.0", runtime:"0.1.0", files:all, totalBytes: all.reduce((n,f)=>n+f.bytes,0) };
await writeFile(join(dist,name+".build-info.json"),JSON.stringify(info,null,2)+"\n");
console.log(JSON.stringify(info,null,2));
