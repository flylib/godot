import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { loadLiteScene, findUniqueNode } from "../src/model";
import { inspectGLB } from "../src/contract";
const dir = process.env.LITE_FIXTURE_DIR!;
const expected = Number(process.env.LITE_DIRECTIONAL_LIGHTS);
const read = async(path:string)=>Uint8Array.from(await readFile(join(dir,path))).buffer;
test("actual Godot GLB: GLTFLoader uses exported camera and directional light exactly once; tap drives real Nod rotation",async()=>{
  const json=inspectGLB(await read("assets/robot.glb"));
  assert.equal(json.scenes[0].nodes.length,1);
  assert.equal(json.nodes.filter((n:any)=>n.name==="Cam").length,1);
  const app=await loadLiteScene(read);
  try{
    const cameras:any[]=[], directional:any[]=[], ambient:any[]=[];
    app.scene.traverse((n:any)=>{if(n.isCamera)cameras.push(n); if(n.isDirectionalLight)directional.push(n);if(n.isAmbientLight)ambient.push(n);});
    assert.equal(cameras.length,1);
    assert.equal(app.camera,cameras[0]);
    assert.equal(directional.length,expected);
    assert.equal(ambient.length,1);
    app.camera.aspect=320/480;app.camera.updateProjectionMatrix();
    const model=app.models.get("robot")!;
    const head=findUniqueNode(model.target,"Head");
    const original=head.quaternion.clone();
    assert.equal(app.tap(2,2),null);
    let hit:string|null=null;
    for(const x of [0,-0.2,0.2,-0.4,0.4]){for(const y of [0,-0.2,0.2,-0.4,0.4]){if((hit=app.tap(x,y)))break;}if(hit)break;}
    assert.equal(hit,"nod");
    const rotations=[];
    for(let i=0;i<4;i++){app.update(0.1);rotations.push(head.quaternion.angleTo(original));}
    assert.ok(rotations.some(a=>a>0.01),"exported Head rotation did not change");
    console.log("camera",app.camera.name,"directional",directional.length,"ambient",ambient.length,"nod delta rad",rotations);
  }finally{app.dispose();}
});
test("actual Godot sidecar missing clip is explicitly rejected",async()=>{
  const spec=JSON.parse(Buffer.from(await read("scene.json")).toString("utf8"));
  spec.clips[0].name="NoSuchNod";
  const scene=new TextEncoder().encode(JSON.stringify(spec));
  const manifest=JSON.parse(Buffer.from(await read("manifest.json")).toString("utf8"));
  manifest.files.find((entry:any)=>entry.path==="scene.json").bytes=scene.byteLength;
  const m=new TextEncoder().encode(JSON.stringify(manifest));
  await assert.rejects(()=>loadLiteScene(async(path:string)=>path==="scene.json"?scene.buffer:path==="manifest.json"?m.buffer:read(path)),/missing, duplicate, or empty clip/);
});
