/*
 * Local Chromium/SWGL smoke for the exact generated game.js and assets.
 * Only wx API shell is mocked. This is NOT the WeChat simulator/device result.
 * Isolated Chrome profile; no login, no upload, no server, no network content.
 */
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const name=process.argv[2]??"robot-lights";
const imageAt=process.argv.indexOf("--image"); // Save the first frame of the scene as PNG, or the last one that the game check asked for.
const gameAt=process.argv.indexOf("--game"); // Run the game code in this folder instead of the project's own.
const image=imageAt>0?resolve(process.argv[imageAt+1]):null;
// Exported projects open in the orientation chosen in the preset.
const gameConfig=/[\\/]/.test(name)?JSON.parse(await readFile(join(resolve(name),"game.json"),"utf8")):null;
const sizeAt=process.argv.indexOf("--size"); // For example 390x844.
const size=sizeAt>0?process.argv[sizeAt+1].split("x").map(Number):gameConfig?.deviceOrientation==="landscape"?[480,320]:[320,480];
// Accepts a dist/ build name, or the path of a project exported by the Godot addon.
const exported=/[\\/]/.test(name);
if(!exported && !/^[A-Za-z][A-Za-z0-9_-]*$/.test(name))throw new Error("invalid project name");
const project=exported?resolve(name):join(root,"dist",name);
const info=exported
  ?{mode:"robot",files:[{path:"manifest.json"},...JSON.parse(await readFile(join(project,"manifest.json"),"utf8")).files]}
  :JSON.parse(await readFile(join(root,"dist",name+".build-info.json"),"utf8"));
const chrome=process.env.CHROME_BIN??"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
await mkdir(join(root,"dist"),{recursive:true});
const temp=await mkdtemp(join(root,"dist",".chrome-smoke-"));
const profile=join(temp,"profile"); await mkdir(profile);
const data={};
for(const f of info.files) if(f.path==="scene.json" || f.path==="manifest.json" || f.path.startsWith("assets/")) data[f.path]=(await readFile(join(project,f.path))).toString("base64");
// Stands in for the module loader of WeChat, which runs a module once: game.js requires game/main.js, which DevTools compiles from JS or TS.
const gameBuild=info.mode!=="robot"?null:await build({entryPoints:[join(gameAt>0?resolve(process.argv[gameAt+1]):join(project,"game"),"main")],bundle:true,format:"cjs",write:false,logLevel:"error"});
const gameModule=gameBuild?"let loadedGame;function require(id){if(id!=='./game/main.js')throw Error('unexpected require '+id);if(loadedGame)return loadedGame.exports;const module=loadedGame={exports:{}};(function(module,exports){"+gameBuild.outputFiles[0].text+"\n})(module,module.exports);return module.exports}\n":"";
const bundle=(gameModule+await readFile(join(project,"game.js"),"utf8")).replace(/<\/script/gi,"<\\/script");
const shim = `
// Chromium has these but WeChat Mini Game may not (AbortController confirmed missing in DevTools, lib 3.18.3).
for(const name of ["AbortController","AbortSignal","TextDecoder"]) delete window[name];
const mode = ${JSON.stringify(info.mode)}, CLIPS = ${JSON.stringify(data["scene.json"]?JSON.parse(Buffer.from(data["scene.json"],"base64")).interactions.map(i=>i.action.clip):[])}, HAS_UI = ${Boolean(data["scene.json"]&&JSON.parse(Buffer.from(data["scene.json"],"base64")).ui.nodes.length)}, PACKAGE = ${JSON.stringify(data)};
const canvas = document.getElementById("surface"), handlers = new Map();
// A check may set __FRAME_MS__ to get through long games with fewer frames.
canvas.requestAnimationFrame=fn=>setTimeout(()=>{fn(performance.now());if(captureNextFrame && capture){captureNextFrame=false;capture();}},window.__FRAME_MS__??16);
canvas.cancelAnimationFrame=id=>clearTimeout(id);
const nativeContext=canvas.getContext.bind(canvas);
let readback=null, png=null, capture=null, captureNextFrame=false;
canvas.getContext=(...args)=>{
  const gl=nativeContext(...args);
  if(gl && !gl.__liteInstrumented) {
    const getError=gl.getError.bind(gl);
    capture=()=>{
      const w=canvas.width,h=canvas.height;
      if(w<2||h<2)return;
      const pixels=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const corner=pixels.slice(0,4);
      let count=0,minX=w,minY=h,maxX=-1,maxY=-1,checksum=2166136261;
      for(let p=0;p<pixels.length;p+=4){
        for(let j=0;j<4;j++)checksum=Math.imul(checksum^pixels[p+j],16777619)>>>0;
        if(Math.abs(pixels[p]-corner[0])+Math.abs(pixels[p+1]-corner[1])+Math.abs(pixels[p+2]-corner[2])>12){
          count++;const x=(p/4)%w,y=h-1-Math.floor(p/4/w);
          minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
        }
      }
      png=canvas.toDataURL("image/png");
      readback={count,bounds:[minX,minY,maxX,maxY],checksum,corner:[...corner]};
    };
    gl.getError=()=>{
      const error=getError();
      // Called explicitly by M0 immediately after first render of each scene.
      if(error===gl.NO_ERROR)capture();
      return error;
    };
    gl.__liteInstrumented=true;
  }
  return gl;
};
function bytes(path){
  if(!Object.hasOwn(PACKAGE,path))throw Error("not packaged: "+path);
  return Uint8Array.from(atob(PACKAGE[path]),c=>c.charCodeAt(0)).buffer;
}
window.wx={
 // Only the first canvas is on screen.
 createCanvas(){if(this.made)return document.createElement("canvas");this.made=true;return canvas;}, getMenuButtonBoundingClientRect:()=>({}), getWindowInfo:()=>({windowWidth:${size[0]},windowHeight:${size[1]},pixelRatio:1}),
 getFileSystemManager:()=>({readFile({filePath,success,fail}){queueMicrotask(()=>{try{success({data:bytes(filePath)})}catch(e){fail({errMsg:e.message})}})}}),
 createImage(){
   const i=new Image(), setter=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,"src").set;
   Object.defineProperty(i,"src",{set(path){setter.call(i,"data:image/png;base64,"+PACKAGE[path])}});
   return i;
 },
 showModal(o){console.error("modal",o.content);}
};
for(const name of ["Show","Hide","WindowResize","TouchStart","TouchMove","TouchEnd","TouchCancel"]){
 window.wx["on"+name]=f=>{if(!handlers.has(name))handlers.set(name,new Set());handlers.get(name).add(f)};
 window.wx["off"+name]=f=>handlers.get(name)?.delete(f);
}
function emit(name,event){for(const f of handlers.get(name)??[])f(event);}
const nap=ms=>new Promise(resolve=>setTimeout(resolve,ms));
window.onerror=(m)=>document.getElementById("result").textContent=JSON.stringify({pass:false,error:String(m)});
window.addEventListener("unhandledrejection",e=>document.getElementById("result").textContent=JSON.stringify({pass:false,error:String(e.reason)}));
`;
const validate = `
(async()=>{
 const s=window.__THREE_LITE_M0__;
 if(!s)throw Error("runtime state missing");
 const expected=mode==="robot"?"robot_ready":mode==="texture"?"texture_ready":"primitive_ready";
 for(let i=0;i<50 && s.status!==expected && s.status!=="error";i++)await nap(20);
 if(s.status!==expected)throw Error("status="+s.status+" "+s.error);
 if((!s.drawCalls && !HAS_UI) || !readback || readback.count<20) throw Error("no visible model pixel: "+JSON.stringify(readback));
 const pixels=readback;let image=png;
 const shot=async()=>{captureNextFrame=true;for(let i=0;i<50 && captureNextFrame;i++)await nap(20);image=png;}; // Replaces the picture for --image.
 if(mode==="texture" && (!s.textureSize || s.textureSize[0]!==2 || s.textureSize[1]!==2))throw Error("PNG size mismatch");
 if(mode==="robot" && CLIPS.length && !${gameAt>0}){
   const [x0,y0,x1,y1]=pixels.bounds;
   const points=[];
   for(const u of [0.5,0.3,0.7,0.1,0.9])for(const v of [0.5,0.3,0.7,0.1,0.9])points.push([x0+(x1-x0)*u,y0+(y1-y0)*v]);
   for(const [x,y] of points){
     const p={identifier:1,clientX:x,clientY:y};
     emit("TouchStart",{touches:[p]});emit("TouchEnd",{touches:[],changedTouches:[p]});
     if(s.taps)break;
   }
   if(s.taps!==1 || !CLIPS.includes(s.clip))throw Error("no tap target found");
   await nap(200);captureNextFrame=true;await nap(80);
   if(readback.checksum===pixels.checksum)throw Error("tap animation did not change rendered pixels");
   s.tapFrameChecksum=readback.checksum;
 }
 // Game code made for this check drives itself through these.
 if(window.__GAME_CHECK__)s.game=await window.__GAME_CHECK__({emit,nap,shot,state:s});
 else if(${gameAt>0})throw Error("the game code did not set __GAME_CHECK__");
 if(s.error)throw Error("runtime error: "+s.error);
 await nap(150);
 const beforeHide=s.frames;emit("Hide",{});await nap(100);
 if(s.frames!==beforeHide)throw Error("hide failed to pause frame loop");
 emit("Show",{});await nap(150);
 if(s.frames<=beforeHide)throw Error("show failed to resume frame loop");
 const snapshot={...s,readback:pixels};delete snapshot.dispose;
 s.dispose();await nap(100);
 const count=[...handlers.values()].reduce((n,set)=>n+set.size,0);
 if(count || !s.disposed)throw Error("listener disposal failed: "+count);
 document.getElementById("result").textContent=JSON.stringify({pass:true,image,kind:"Chromium WebGL2 with mocked wx APIs",snapshot,listenerCount:count});
})().catch(err=>document.getElementById("result").textContent=JSON.stringify({pass:false,error:String(err),runtimeError:window.__THREE_LITE_M0__?.error}));
`;
const html='<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; img-src data:; style-src \'unsafe-inline\'"><canvas id="surface"></canvas><pre id="result">pending</pre><script>'+shim+'</script><script>'+bundle+'</script><script>'+validate+'</script>';
const page=join(temp,"smoke.html");await writeFile(page,html);
const run=spawnSync(chrome,["--headless=new","--no-first-run","--no-default-browser-check","--disable-background-networking","--disable-component-update","--disable-sync","--disable-extensions","--use-gl=angle","--use-angle=swiftshader","--enable-unsafe-swiftshader","--user-data-dir="+profile,"--window-size="+size.join(","),"--virtual-time-budget="+(gameAt>0?60000:4000),"--dump-dom",pathToFileURL(page).href],{encoding:"utf8",timeout:40000,maxBuffer:16*1024*1024});
let result;
try {
 const match=run.stdout?.match(/<pre id="result">([^<]+)<\/pre>/);
 if(!match)throw Error("Chrome did not return smoke result; status="+run.status+" "+(run.error?.message??""));
 result=JSON.parse(match[1].replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">"));
}catch(err){result={pass:false,error:String(err),chromeStderr:run.stderr?.slice(-2000)};}
const png=result.image;delete result.image;
if(image && png)await writeFile(image,Buffer.from(png.split(",")[1],"base64"));
if(!exported)await writeFile(join(root,"dist",name+".browser-smoke.json"),JSON.stringify(result,null,2)+"\n");
console.log(JSON.stringify(result,null,2));
process.exitCode=result.pass?0:1;
