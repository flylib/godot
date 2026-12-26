// The film. Change a number here and the film changes.
import * as T from "three"; import { Actor,V,clamp,ease,during,toon,walk } from "./actor";
export const FPS=24, FRAMES=240; const CUE={arrive:2.5,wave:[2.9,4.9],voice:5.1,turn:5.35,cut:[2.75,6.3],speak:7.3};
export const CUES=CUE;
export function build(voice:number[]){
  const S=new T.Scene(); S.background=new T.Color(0xbfe3f5); const box=(w:number,h:number,d:number,c:T.Material,x:number,y:number,z:number,p:T.Object3D=S)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),c);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;p.add(o);return o;};
  // Set: a classroom
  const wall=toon(0xf3ead8),wood=toon(0xc98f5a),top=toon(0xe2b077),steel=toon(0x8b98a5),green=toon(0x2f6b55),frame=toon(0x9a6a43),trim=toon(0xb9c7a8);
  const fl=box(9,.1,9,toon(0xd8a873),0,-.05,2.8); for(let i=0;i<18;i++)box(.012,.004,9,toon(0xb98652),-4.25+i*.5,.001,2.8).castShadow=false; void fl;
  box(9,3.2,.1,wall,0,1.6,-1.25); box(9,.9,.02,trim,0,.45,-1.19); box(4.4,1.35,.05,green,0,1.65,-1.17); for(const [w,h,x,y] of [[4.56,.08,0,2.36],[4.56,.08,0,.94],[.08,1.5,-2.24,1.65],[.08,1.5,2.24,1.65]])box(w,h,.09,frame,x,y,-1.16);
  for(let i=0;i<5;i++)box(.5-.06*(i%3),.02,.01,toon(0xe8f3ea),-1.5+.1*(i%2),2.05-i*.17,-1.135).castShadow=false; const sunny=new T.Mesh(new T.TorusGeometry(.17,.012,8,32),toon(0xffe08a)); sunny.position.set(1.45,1.8,-1.135); S.add(sunny); for(let i=0;i<8;i++){const a=i*Math.PI/4,r=box(.012,.09,.01,toon(0xffe08a),1.45+Math.sin(a)*.27,1.8+Math.cos(a)*.27,-1.135);r.rotation.z=-a;}
  // Left wall with windows; the sun comes through them
  box(.1,.9,9,wall,-4.2,.45,2.8); box(.1,.6,9,wall,-4.2,2.9,2.8); for(let i=0;i<5;i++){box(.12,1.8,.35,wall,-4.2,1.75,-1.1+i*1.95); if(i<4){box(.05,1.8,.05,frame,-4.2,1.75,-.12+i*1.95);box(.05,.05,1.6,frame,-4.2,1.9,-.12+i*1.95);}}
  box(.1,3.2,9,wall,4.2,1.6,2.8); box(.02,.9,9,trim,4.14,.45,2.8); const door=box(.06,2.1,1,frame,4.13,1.05,.2); void door;
  const desk=(x:number,z:number)=>{const g=new T.Group();g.position.set(x,0,z);S.add(g);box(.68,.04,.46,top,0,.7,0,g);box(.6,.12,.4,wood,0,.62,0,g);for(const a of [-.3,.3])for(const b of [-.19,.19])box(.025,.66,.025,steel,a,.33,b,g);box(.4,.03,.38,top,0,.42,.52,g);box(.4,.26,.025,top,0,.74,.71,g);for(const a of [-.18,.18]){box(.022,.42,.022,steel,a,.21,.36,g);box(.022,.85,.022,steel,a,.425,.7,g);}};
  for(const x of [-2.6,-1.05,1.05,2.6])for(const z of [1.75,3.2,4.65])desk(x,z); const books=[0xd9534f,0x4f86d9,0x57b38a]; books.forEach((c,i)=>box(.2,.03,.27,toon(c),-1.05,.735+i*.03,1.72).rotation.y=i*.16);
  // Light
  const sky=new T.HemisphereLight(0xdfeeff,0xd9b48c,1.75),sun=new T.DirectionalLight(0xffe2b0,3.1); sun.position.set(-7,5.2,3.6); sun.target.position.set(0,.8,.8); sun.castShadow=true; sun.shadow.mapSize.set(4096,4096); Object.assign(sun.shadow.camera,{left:-6,right:6,top:5,bottom:-5,near:.5,far:20}); sun.shadow.normalBias=.02; sun.shadow.radius=3;
  const rim=new T.DirectionalLight(0x9fc4ff,.0); rim.position.set(3,2.5,-1); S.add(sky,sun,sun.target,rim);
  const girl=new Actor("Mei",{skin:0xffdcc6,hair:0x4b3142,iris:0x4a7fb5,shirt:0xffffff,skirt:0x2f4a7d,tie:0xe2474b}); S.add(girl.root);
  const cams=["wide","medium","close"].map(n=>{const c=new T.PerspectiveCamera(30,16/9,.05,60);c.name="Cam_"+n;S.add(c);return c;}); const lens=(c:T.PerspectiveCamera,mm:number)=>{c.fov=2*Math.atan(36*9/16/2/mm)*180/Math.PI;c.updateProjectionMatrix();};
  const FROM=-2.7,TO=-.1,Z=.35,DIST=TO-FROM;
  /** Everything on screen at time t depends on t alone, so any frame can be drawn first. */
  function at(frame:number){
    const t=frame/FPS, go=clamp(t/CUE.arrive), d=DIST*(go<.8?go*1.1111:1-Math.pow((1-go)/.2,2)*.1111), moving=1-ease(t,CUE.arrive-.35,CUE.arrive+.15), phase=d/.84*Math.PI*2;
    const face0=ease(t,CUE.arrive-.25,CUE.arrive+.45), yaw=Math.PI/2*(1-face0)+.12*face0, wave=during(t,CUE.wave[0],CUE.wave[1],.35,.4), turn=ease(t,CUE.turn,CUE.turn+.38), shock=ease(t,CUE.turn+.22,CUE.turn+.5)*(1-.45*ease(t,CUE.speak+.9,CUE.speak+1.5)), talk=voice[frame]??0;
    const swing=Math.sin(phase)*.17*moving, wag=Math.sin((t-CUE.wave[0])*Math.PI*2*2.1), breath=Math.sin(t*2.1), blinks=[.9,2.65,4.3,6.75,8.9,9.05]; let blink=0; for(const b of blinks)blink=Math.max(blink,1-Math.abs(t-b)/.085);
    const rest=V(.215,-.07,.045), up=V(.41+.08*wag,.60,.13), hop=shock*Math.sin(Math.PI*clamp((t-CUE.turn-.2)/.35))*.03;
    girl.pose({pos:V(FROM+d,0,Z),yaw,bob:-.04*moving*(.5+.5*Math.cos(phase*2))-.006+hop,lean:.05*moving-.07*shock,twist:Math.sin(phase)*.11*moving+.12*turn,breath,
      headYaw:.06*wag*wave+.72*turn,headPitch:.02*breath*.5-.03*shock+.05*wave,headRoll:-.09*wave+.05*wag*wave+.05*ease(t,8.6,9.2),
      handL:rest.clone().add(V(0,Math.abs(swing)*.25,swing)).lerp(up,wave).lerp(V(.12,.17,.2),shock*.9), handR:V(-.215,-.07+Math.abs(swing)*.25,.045-swing).lerp(V(-.11,.14,.21),shock*.75), palm:Math.max(wave,.0),
      feet:walk(d,DIST,face0), face:{smile:clamp(.35+.65*wave)*(1-shock),surprise:shock*(1-.7*clamp(talk*2)),mouth:Math.max(talk,.35*wave),blink:clamp(blink),eyeX:.75*ease(t,CUE.voice+.12,CUE.voice+.25)*(1-.55*turn),eyeY:.1*shock}});
    const [w,m,c]=cams, k=ease(t,0,3), h=girl.head.getWorldPosition(V(0,0,0));
    lens(w,32); w.position.set(1.9-.5*k,1.62,4.3-.45*k); w.lookAt(-1.1+.75*k,1.02,.2);
    lens(m,45); m.position.set(.35-.1*ease(t,2.7,6.3),1.36,3.1-.35*ease(t,2.7,6.3)); m.lookAt(-.04,1.24,.35);
    lens(c,70); const z=ease(t,CUE.cut[1],10); c.position.set(.62-.1*z,1.44,2.0-.42*z); c.lookAt(-.02,1.4,.38); void h;
    const mood=ease(t,CUE.cut[1]-.1,8.6); sun.color.set(0xffe2b0).lerp(new T.Color(0xffb478),mood); sun.intensity=3.1-.5*mood; sky.intensity=1.75-.55*mood; rim.intensity=1.6*mood;
    const cam=t<CUE.cut[0]?w:t<CUE.cut[1]?m:c; S.updateMatrixWorld(true); return cam;
  }
  return {scene:S,at,cams,girl};
}
