import test from "node:test";
import assert from "node:assert/strict";
import { decodeUtf8, installAbortController, installTextDecoder, inspectGLB, parseManifest, parseScene, verifyManifestScene, localPath } from "../src/contract";
import { createTapRecognizer, createWechatHost, ndc } from "../src/platform-wechat";
import { loadLiteScene } from "../src/model";
import { fixture } from "./fixture.mjs";
import projectConfig from "../template/project.config.json";
import gameConfig from "../template/game.json";
const byId = (app: any, id: string) => app.nodes.get(app.spec.nodes.find((n: any) => n.id === id).path);
const arrayBuffer = (b: Uint8Array) => Uint8Array.from(b).buffer;
test("UTF-8 fallback handles Chinese/emoji and refuses invalid bytes", () => {
  const str="robot/点头🤖";
  const bytes = new TextEncoder().encode(str);
  assert.equal(decodeUtf8(bytes),str);
  const scope:any={}; installTextDecoder(scope);
  assert.equal(new scope.TextDecoder().decode(bytes),str);
  assert.throws(()=>decodeUtf8(new Uint8Array([0xff])));
});
test("scene/manifest contract rejects unsupported schema, path traversal, duplicate IDs, engine scripts and cross-model actions", () => {
  const { spec, map } = fixture();
  const manifest = parseManifest(JSON.parse(map["manifest.json"].toString()));
  verifyManifestScene(manifest,parseScene(spec));
  for(const p of ["../escape.glb","/tmp/file","https://example.org","assets/%2e%2e/x","assets/a\\b"]) assert.throws(()=>localPath(p));
  assert.throws(()=>parseScene({...spec,runtimeVersion:"unknown"}));
  assert.throws(()=>parseScene({...spec,models:[...spec.models,...spec.models]}));
  assert.throws(()=>parseScene({...spec,script:"bad.js"}));
  assert.throws(()=>parseScene({...spec,schemaVersion:2}),/export again/);
  assert.throws(()=>parseScene({...spec,clips:[{...spec.clips[0],loop:"forever"}]}));
  assert.throws(()=>parseScene({...spec,background:[0,0,2]}));
  assert.throws(()=>parseScene({...spec,interactions:[{...spec.interactions[0],action:{type:"playClip",clip:"other"}}]}));
  assert.throws(()=>parseScene({...spec,clips:[{...spec.clips[0],autoplay:true},{...spec.clips[0],id:"b",name:"B",autoplay:true}]}),/autoplay/);
  assert.throws(()=>parseScene({...spec,nodes:[...spec.nodes,{id:"other",path:"Robot",visible:true}]}),/node paths/);
  assert.throws(()=>parseScene({...spec,nodes:spec.nodes.slice(0,1)}),/camera node missing/);
  assert.throws(()=>parseScene({...spec,nodes:spec.nodes.slice(1)}),/interaction target missing/);
  parseScene({...spec,clips:[],interactions:[]}); // a scene to look at is valid
  assert.throws(()=>verifyManifestScene({...manifest,files:manifest.files.slice(0,1)},parseScene(spec)));
});
test("GLB validator rejects invalid header and unsupported textures/URI", () => {
  const {map} = fixture();
  const b=arrayBuffer(map["assets/main.glb"]);
  assert.equal(inspectGLB(b).asset.version,"2.0");
  assert.throws(()=>inspectGLB(b.slice(0,50)));
  // Rewrite JSON with an external image URI and update GLB header/chunk lengths.
  const v=new DataView(b), n=v.getUint32(12,true), json=inspectGLB(b); json.images=[{uri:"https://example.org/evil.png"}];
  const raw=Buffer.from(JSON.stringify(json)), data=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
  const header=Buffer.from(b.slice(0,20));header.writeUInt32LE(data.length,12);
  const bad=Buffer.concat([header,data,Buffer.from(b.slice(20+n))]);bad.writeUInt32LE(bad.length,8);
  assert.throws(()=>inspectGLB(arrayBuffer(bad)),/textured GLB unsupported/);
});
test("a model may have no geometry, as in a scene with only a UI",()=>{
  const glb=(json:object,bin=0)=>{
    const raw=Buffer.from(JSON.stringify({asset:{version:"2.0"},...json})), data=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
    const out=Buffer.alloc(20+data.length+(bin?8+bin:0)); data.copy(out,20);
    [0x46546c67,2,out.length,data.length,0x4e4f534a].forEach((n,i)=>out.writeUInt32LE(n,i*4));
    if(bin){out.writeUInt32LE(bin,20+data.length);out.writeUInt32LE(0x004e4942,24+data.length);}
    return arrayBuffer(out);
  };
  assert.equal(inspectGLB(glb({})).asset.version,"2.0");
  for(const bad of [glb({buffers:[]}),glb({buffers:[{byteLength:4}]}),glb({},4)]) assert.throws(()=>inspectGLB(bad),/one embedded geometry buffer/);
});
test("Godot single-root marker is permitted only as optional, valid single-root marker",()=>{
  const {map}=fixture();const b=arrayBuffer(map["assets/main.glb"]); const n=new DataView(b).getUint32(12,true);
  function patch(json:any) {
    const raw=Buffer.from(JSON.stringify(json)), data=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]);
    const header=Buffer.from(b.slice(0,20));header.writeUInt32LE(data.length,12);
    const out=Buffer.concat([header,data,Buffer.from(b.slice(20+n))]);out.writeUInt32LE(out.length,8);return arrayBuffer(out);
  }
  const json=inspectGLB(b);
  json.nodes.push({name:"Scene",children:[0,1]});json.scenes=[{nodes:[2]}];json.extensionsUsed.push("GODOT_single_root");
  assert.equal(inspectGLB(patch(json)).scenes[0].nodes.length,1);
  json.extensionsRequired=["GODOT_single_root"];assert.throws(()=>inspectGLB(patch(json)),/unsupported required/);
  delete json.extensionsRequired;json.scenes=[{nodes:[0,1]}];assert.throws(()=>inspectGLB(patch(json)),/single_root marker/);
});
test("touch recognizer maps NDC and rejects drag, cancellation, multitouch",()=>{
  const calls:any[]=[]; let now=0; const t=createTapRecognizer((x,y)=>[x,y],at=>calls.push(at),()=>now);
  const p={identifier:1,clientX:150,clientY:200};
  t.start({touches:[p]});now=50;t.end({touches:[],changedTouches:[{...p,clientX:155}]}); // Where it went down counts.
  assert.deepEqual(calls,[[150,200]]);assert.deepEqual(ndc(150,200,300,400),[0,0]);
  t.start({touches:[p]});t.move({touches:[{...p,clientX:200}]});t.end({touches:[],changedTouches:[p]});
  t.start({touches:[p,{identifier:2}]});t.end({touches:[],changedTouches:[p]});
  t.start({touches:[p]});t.cancel();t.end({touches:[],changedTouches:[p]});
  t.start({touches:[p]});now=700;t.end({touches:[],changedTouches:[p]});
  assert.equal(calls.length,1);
});
test("WeChat host capability failure is explicit; local PNG/FS are isolated", async()=>{
  const bad:any={createCanvas:()=>({getContext:()=>null}),getFileSystemManager:()=>({})};
  assert.throws(()=>createWechatHost(bad,{}),/WebGL2/);
  const data=new Uint8Array([1,2,3]).buffer;
  const good:any={createCanvas:()=>({getContext:()=>({texImage3D(){},createVertexArray(){},drawBuffers(){}})}),
    getWindowInfo:()=>({windowWidth:300,windowHeight:500,pixelRatio:3}),
    getFileSystemManager:()=>({readFile({filePath,success}:any){assert.equal(filePath,"assets/main.glb");success({data})}}),
    createImage:()=>({width:2,height:2,set src(v){assert.equal(v,"assets/probe.png");queueMicrotask(()=>this.onload?.())}})};
  const h=createWechatHost(good,{requestAnimationFrame(){return 1},cancelAnimationFrame(){}});
  assert.equal(await h.readBytes("assets/main.glb"),data);assert.equal((await h.readImage("assets/probe.png")).width,2);
  await assert.rejects(()=>Promise.resolve().then(()=>h.readImage("https://example.org/a.png")));
  assert.equal(h.size().dpr,2);
});
test("real GLTFLoader parses synthetic GLB, raycast plays Nod and mixer changes transform",async()=>{
  const {map}=fixture();
  const scene=await loadLiteScene(async path=>arrayBuffer(map[path]));
  try {
    const robot=byId(scene,"robot");
    assert.equal(robot.name,"Left_Arm01"); // three.js renamed it; lite_id still finds it
    assert.equal(scene.tap(2,2),null);
    assert.equal(scene.tap(0,0),"nod");scene.animator.update(0.5);
    assert.ok(robot.position.y>0.1 && robot.position.y<0.2);
    assert.equal(scene.animator.actions.get("nod").isRunning(),true);
  } finally {scene.dispose();}
  assert.equal(scene.scene.children.length,0);
});
test("DevTools template uses the Mini Game tourist AppID, not the Mini Program one", () => {
  // DevTools picks the compiler from attr.gameApp, which "touristappid" never sets: it would compile as a Mini Program and demand app.json.
  assert.equal(projectConfig.compileType, "game");
  assert.equal(projectConfig.isGameTourist, true);
  assert.equal(projectConfig.appid, "wx6ac3f5090a6b99c5");
  assert.ok(!("pages" in gameConfig));
});
test("GLB loads on a host without AbortController (WeChat Mini Game)", async () => {
  const { map } = fixture(), host: any = globalThis, original = host.AbortController;
  const read = async (path: string) => arrayBuffer(map[path]);
  try {
    delete host.AbortController;
    await assert.rejects(loadLiteScene(read), /AbortController is not defined/);
    installAbortController(host);
    (await loadLiteScene(read)).dispose();
    const c = new host.AbortController();
    c.abort("stop"); c.abort("again");
    assert.deepEqual(c.signal, { aborted: true, reason: "stop" });
  } finally { host.AbortController = original; }
});
const twoClips = (loop: string, autoplay: boolean) => fixture((gltf: any, spec: any) => {
  gltf.animations.push({ ...gltf.animations[0], name: "Idle" });
  spec.clips.push({ id: "idle", model: "main", name: "Idle", player: "p", loop, autoplay, source: "Idle", playerPath: "AnimationPlayer" });
});
const load = ({ map }: any) => loadLiteScene(async path => arrayBuffer(map[path]));
test("loop modes match Godot, and a finished clip keeps its last pose", async () => {
  const y = async (loop: string, seconds: number) => {
    const scene = await load(twoClips(loop, true));
    try { scene.animator.update(seconds); return byId(scene, "robot").position.y; } finally { scene.dispose(); }
  };
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + " != " + b);
  near(await y("none", 1.25), 0.3); near(await y("linear", 1.25), 0.075); near(await y("pingpong", 1.25), 0.225);
});
test("one animation at a time per player; other players keep going", async () => {
  const scene = await load(twoClips("linear", true));
  try {
    assert.ok(scene.animator.actions.get("idle").isRunning());
    scene.tap(0, 0);
    assert.ok(scene.animator.actions.get("nod").isRunning() && !scene.animator.actions.get("idle").isRunning());
  } finally { scene.dispose(); }
  const data = twoClips("linear", true);
  const spec = JSON.parse(data.map["scene.json"].toString()); spec.clips[1].player = "other";
  const bytes = Buffer.from(JSON.stringify(spec)), manifest = JSON.parse(data.map["manifest.json"].toString());
  manifest.files.find((f: any) => f.path === "scene.json").bytes = bytes.length;
  const both = await load({ map: { ...data.map, "scene.json": bytes, "manifest.json": Buffer.from(JSON.stringify(manifest)) } });
  try { both.tap(0, 0); assert.ok(both.animator.actions.get("nod").isRunning() && both.animator.actions.get("idle").isRunning()); } finally { both.dispose(); }
});
test("an object in front blocks the tap target behind it", async () => {
  const scene = await load(fixture((gltf: any) => {
    gltf.nodes.push({ name: "Wall", mesh: 0, translation: [0, 0, 1] }); gltf.scenes[0].nodes.push(2);
  }));
  try { assert.equal(scene.tap(0, 0), null); } finally { scene.dispose(); }
});
test("a missing or repeated lite_id is an error", async () => {
  await assert.rejects(load(fixture((gltf: any) => { delete gltf.nodes[0].extras; })), /no node with lite_id robot/);
  await assert.rejects(load(fixture((gltf: any) => { gltf.nodes[1].extras.lite_id = "robot"; })), /several nodes with lite_id robot/);
});
