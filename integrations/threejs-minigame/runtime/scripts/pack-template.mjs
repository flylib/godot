/*
 * Prebuild the runtime that ships inside the Godot addon, so exporting needs no Node.
 *   node scripts/pack-template.mjs          write the template
 *   node scripts/pack-template.mjs --check  fail if the committed template is stale
 */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { bundleRuntime, root } from "./bundle.mjs";
const args = process.argv.slice(2);
if (args.length > 1 || (args[0] && args[0] !== "--check")) throw new Error("usage: node scripts/pack-template.mjs [--check]");
const addon = resolve(root, "../demo/addons/wechat_lite");
const target = join(addon, "template");
const runtimeVersion = /RUNTIME_VERSION = "([^"]+)"/.exec(await readFile(join(root, "src/contract.ts"), "utf8"))[1];
const three = JSON.parse(await readFile(join(root, "node_modules/three/package.json"), "utf8")).version;
const temp = await mkdtemp(join(tmpdir(), "godot-lite-template-"));
const files = {};
try {
  await bundleRuntime(join(temp, "game.js"), "robot");
  files["game.js"] = await readFile(join(temp, "game.js"));
} finally { await rm(temp, { recursive: true, force: true }); }
files["game/main.js"] = await readFile(join(root, "template/game/main.js"));
files["game.json"] = await readFile(join(root, "template/game.json"));
files["project.config.json"] = await readFile(join(root, "template/project.config.json"));
files["THREE-LICENSE.txt"] = await readFile(join(root, "node_modules/three/LICENSE"));
files["template.json"] = Buffer.from(JSON.stringify({
  schemaVersion: 1, runtimeVersion, three,
  files: Object.entries(files).map(([path, b]) => ({ path, bytes: b.length, sha256: createHash("sha256").update(b).digest("hex") })),
}, null, 2) + "\n");
files[".gdignore"] = Buffer.alloc(0); // keep the editor from importing the template
// For the code editor of whoever writes the game. The addon replaces copies that still start with this first line.
files["../game_template/types/lite.d.ts"] = Buffer.from("// 由 WeChat Lite 插件生成，请勿修改。\n" + await readFile(join(root, "src/game-api.ts"), "utf8") + `
declare global {
  /** 微信小游戏接口。 */
  const wx: any;
  const console: Record<"log" | "info" | "warn" | "error", (...data: any[]) => void>;
}
`);
// The example is a project of its own, with the same files for the code editor.
files["../../../../examples/catch-the-robot/game/types/lite.d.ts"] = files["../game_template/types/lite.d.ts"];
files["../../../../examples/catch-the-robot/game/tsconfig.json"] = await readFile(join(addon, "game_template/tsconfig.json"));
if (args[0]) {
  for (const [path, bytes] of Object.entries(files)) {
    const current = await readFile(join(target, path)).catch(() => null);
    if (!current?.equals(bytes)) throw new Error("addon template is stale (" + path + "); run: npm run pack-template");
  }
  console.log("addon template is up to date");
} else {
  await mkdir(target, { recursive: true });
  for (const [path, bytes] of Object.entries(files)) {
    await mkdir(dirname(join(target, path)), { recursive: true });
    await writeFile(join(target, path), bytes);
  }
  console.log(files["template.json"].toString());
}
