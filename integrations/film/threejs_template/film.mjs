// Shows the film in the browser and writes the video. Run: node film.mjs [port]
// Needs Node.js 22.13 or later and nothing else.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";

const root = import.meta.dirname;
const output = path.join(root, "output");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".ts": "text/javascript", ".wav": "audio/wav", ".png": "image/png" };
const FOLDERS = ["src", "vendor", "sound"];
const pages = new Set();

function findBlender() {
  const names = [process.env.BLENDER, "/Applications/Blender.app/Contents/MacOS/Blender"];
  const windows = "C:/Program Files/Blender Foundation";
  if (fs.existsSync(windows)) names.push(...fs.readdirSync(windows).sort().reverse().map((name) => `${windows}/${name}/blender.exe`));
  for (const folder of (process.env.PATH ?? "").split(path.delimiter)) names.push(path.join(folder, "blender"));
  return names.find((name) => name && fs.existsSync(name));
}

/** Resolves to the text shown on the page. */
function makeMp4() {
  const blender = findBlender();
  if (!blender) return Promise.resolve("图片和声音已写进 output/。没有找到 Blender，装好后再点一次「出片」就能得到 MP4。");
  return new Promise((resolve, reject) => {
    const video = path.join(output, "film.mp4");
    let log = "";
    const run = spawn(blender, ["-b", "--factory-startup", "--python-exit-code", "1", "-P", path.join(root, "make_mp4.py")]);
    run.stdout.on("data", (data) => (log += data));
    run.stderr.on("data", (data) => (log += data));
    run.on("error", reject);
    run.on("close", (code) => (code === 0 && fs.existsSync(video) ? resolve(`完成：${video}`) : reject(new Error(`Blender 没有写出 MP4。\n${log.slice(-600)}`))));
  });
}

async function write(name, body) {
  if (name === "start") {
    fs.mkdirSync(output, { recursive: true });
    for (const file of fs.readdirSync(output)) if (/^(f\d{8}\.png|f\.wav|film\.mp4)$/.test(file)) fs.rmSync(path.join(output, file));
  } else if (name === "sound") {
    fs.writeFileSync(path.join(output, "f.wav"), body);
  } else if (name === "finish") {
    return makeMp4();
  } else if (/^\d{1,8}$/.test(name)) {
    fs.writeFileSync(path.join(output, `f${name.padStart(8, "0")}.png`), body);
  } else {
    throw new Error(`Unknown request: ${name}`);
  }
  return "";
}

function read(url, response) {
  const file = path.join(root, url === "/" ? "index.html" : decodeURIComponent(url));
  const inside = path.relative(root, file).split(path.sep);
  const type = TYPES[path.extname(file)];
  if (!type || !(url === "/" || (inside.length > 1 && FOLDERS.includes(inside[0]))) || !fs.existsSync(file)) return response.writeHead(404).end();
  let body = fs.readFileSync(file);
  if (file.endsWith(".ts")) body = stripTypeScriptTypes(body.toString());
  response.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" }).end(body);
}

const server = http.createServer(async (request, response) => {
  const home = `127.0.0.1:${server.address().port}`;
  try {
    // Other web pages must not be able to read the project or write files.
    if (request.headers.host !== home) return response.writeHead(403).end();
    const url = new URL(request.url, `http://${home}`).pathname;
    if (url === "/changes") {
      response.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" }).write(":\n\n");
      pages.add(response);
      return request.on("close", () => pages.delete(response));
    }
    if (request.method === "GET") return read(url, response);
    if (request.method !== "POST" || request.headers.origin !== `http://${home}` || !url.startsWith("/output/")) return response.writeHead(403).end();
    const parts = [];
    for await (const part of request) parts.push(part);
    response.end(await write(url.slice(8), Buffer.concat(parts)));
  } catch (error) {
    console.error(error.message);
    if (!response.headersSent) response.writeHead(500);
    response.end(error.message);
  }
});

let timer;
for (const folder of ["src", "sound"]) fs.watch(path.join(root, folder), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => pages.forEach((page) => page.write("data: changed\n\n")), 150);
});
// main.gd holds the other end of the input, which closes even if Godot is stopped by force.
if (process.argv.includes("--from-godot")) process.stdin.on("end", () => process.exit()).on("error", () => process.exit()).resume();
server.listen(Number(process.argv[2]) || 0, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/`));
