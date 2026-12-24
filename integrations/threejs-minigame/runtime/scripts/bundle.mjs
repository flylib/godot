import { build } from "esbuild";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Scene content is read at run time, so one "robot" bundle serves every export. */
export const bundleRuntime = (outfile, mode) => build({
  entryPoints: [join(root,"src/main.ts")], outfile,
  bundle: true, platform: "browser", format: "iife", target: ["es2020"],
  minify: true, sourcemap: false, legalComments: "eof",
  // A literal require at the top level of the file, so that DevTools packs game/main.js. Called once the scene is ready.
  ...(mode === "robot" ? { banner: { js: 'function __liteGame(){return require("./game/main.js")}' } } : {}),
  define: { __LITE_MODE__: JSON.stringify(mode) },
  logLevel: "info"
});
