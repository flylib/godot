import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
/** Synthetic unit-test-only triangle and one clip; not a Godot export. */
export function fixture(edit = (_gltf, _spec) => {}) {
  const blob = Buffer.alloc(68);
  [ -1,-1,0, 1,-1,0, 0,1,0, 0,1, 0,0,0, 0,0.3,0 ].forEach((n,i)=>blob.writeFloatLE(n,i*4));
  const gltf = {
    asset:{version:"2.0"}, scene:0, scenes:[{nodes:[0,1]}],
    nodes:[{name:"Left Arm.01",mesh:0,extras:{lite_id:"robot"}},{name:"Cam",camera:0,translation:[0,0,3],extras:{lite_id:"cam"}}],
    cameras:[{type:"perspective",perspective:{aspectRatio:1,yfov:0.8,znear:0.1,zfar:100}}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
    materials:[{pbrMetallicRoughness:{baseColorFactor:[0.05,0.65,0.85,1],metallicFactor:0,roughnessFactor:1},extensions:{KHR_materials_unlit:{}}}],
    extensionsUsed:["KHR_materials_unlit"],
    animations:[{name:"Nod",samplers:[{input:1,output:2,interpolation:"LINEAR"}],channels:[{sampler:0,target:{node:0,path:"translation"}}]}],
    buffers:[{byteLength:blob.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8},{buffer:0,byteOffset:44,byteLength:24}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[-1,-1,0],max:[1,1,0]},{bufferView:1,componentType:5126,count:2,type:"SCALAR",min:[0],max:[1]},{bufferView:2,componentType:5126,count:2,type:"VEC3"}]
  };
  const spec = {schemaVersion:4,runtimeVersion:"0.4.0",entryScene:"main",models:[{id:"main",file:"assets/main.glb"}],nodes:[{id:"robot",path:"Robot",visible:true},{id:"cam",path:"Cam",visible:true}],camera:{model:"main",node:"cam"},background:[0.01,0.02,0.04],ambientLight:{color:[1,1,1],intensity:0.7},
    clips:[{id:"nod",model:"main",name:"Nod",player:"p",loop:"none",autoplay:false,source:"Nod",playerPath:"AnimationPlayer"}],interactions:[{event:"tap",target:"robot",action:{type:"playClip",clip:"nod"}}],ui:{size:[540,960],nodes:[]}};
  edit(gltf, spec);
  const json = Buffer.from(JSON.stringify(gltf)), jsonPadded=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);
  const header=Buffer.alloc(12), j=Buffer.alloc(8), b=Buffer.alloc(8);
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+jsonPadded.length+8+blob.length,8);
  j.writeUInt32LE(jsonPadded.length,0);j.writeUInt32LE(0x4e4f534a,4);
  b.writeUInt32LE(blob.length,0);b.writeUInt32LE(0x004e4942,4);
  const glb = Buffer.concat([header,j,jsonPadded,b,blob]);
  const scene = Buffer.from(JSON.stringify(spec));
  const map = {"assets/main.glb":glb,"scene.json":scene};
  map["manifest.json"] = Buffer.from(JSON.stringify({schemaVersion:1,files:Object.entries(map).map(([path,bytes])=>({path,bytes:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex")}))}));
  return {spec,gltf,map};
}
if (process.argv[2] === "--write" && process.argv[3]) {
  const out=process.argv[3], ui=process.argv[4]&&JSON.parse(await readFile(process.argv[4],"utf8")).ui; // A third argument adds controls, for example ui-godot.json.
  await mkdir(join(out,"assets"),{recursive:true});
  for (const [name,bytes] of Object.entries(fixture((_gltf,spec)=>{ if(ui)spec.ui=ui; }).map)) await writeFile(join(out,name),bytes);
}
