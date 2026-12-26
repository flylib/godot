// An actor made only of code: the body is built from shapes, the performance is a function of time.
import * as T from "three";
export const V=(x:number,y:number,z:number)=>new T.Vector3(x,y,z);
export const clamp=(x:number,a=0,b=1)=>Math.min(b,Math.max(a,x));
export const ease=(t:number,a:number,b:number)=>{const x=clamp((t-a)/(b-a));return x*x*x*(x*(6*x-15)+10);};
/** 1 between a and b, with soft edges. */
export const during=(t:number,a:number,b:number,i=.3,o=.3)=>ease(t,a,a+i)*(1-ease(t,b-o,b));
const steps=new T.DataTexture(new Uint8Array([120,190,255]),3,1,T.RedFormat); steps.needsUpdate=true;
export const toon=(c:number)=>new T.MeshToonMaterial({color:c,gradientMap:steps});
const add=(p:T.Object3D,g:T.BufferGeometry,m:T.Material,x=0,y=0,z=0,s:[number,number,number]=[1,1,1])=>{const o=new T.Mesh(g,m);o.position.set(x,y,z);o.scale.set(...s);o.castShadow=o.receiveShadow=true;p.add(o);return o;};
const lathe=(p:number[][])=>new T.LatheGeometry(p.map(([r,y])=>new T.Vector2(r,y)),40);
const ball=new T.SphereGeometry(1,32,24), DOWN=V(0,-1,0);
export type Look={skin:number;hair:number;iris:number;shirt:number;skirt:number;tie:number};
export type Face={smile:number;surprise:number;mouth:number;blink:number;eyeX:number;eyeY:number};
export class Actor{
  root=new T.Group(); hips=new T.Group(); chest=new T.Group(); head=new T.Group();
  private eyes:T.Group[]=[]; private iris:T.Group[]=[]; private brows:T.Mesh[]=[]; private open:T.Mesh; private arc:T.Mesh; private limbs:Record<string,T.Mesh>={};
  constructor(name:string,l:Look){
    this.root.name=name; const skin=toon(l.skin),hair=toon(l.hair),shirt=toon(l.shirt),skirt=toon(l.skirt),tie=toon(l.tie),dark=toon(0x3a2430),white=toon(0xffffff),shoe=toon(0x4a2f27);
    this.root.add(this.hips); this.hips.add(this.chest); this.chest.add(this.head);
    // Clothes
    add(this.hips,lathe([[.1,-.05],[.235,-.27],[.245,-.27],[.19,-.12],[.135,0],[.125,.06]]),skirt); 
    for(let i=0;i<16;i++){const a=i/16*Math.PI*2,o=add(this.hips,new T.BoxGeometry(.012,.24,.02),skirt,Math.sin(a)*.197,-.135,Math.cos(a)*.197);o.rotation.set(-.43,a,0,"YXZ");}
    add(this.chest,lathe([[0,-.02],[.128,0],[.125,.1],[.15,.24],[.145,.33],[.1,.385],[.05,.4],[0,.4]]),shirt,0,0,0,[1,1,.78]);
    add(this.chest,lathe([[.14,.32],[.1,.37],[.155,.27],[.15,.33],[.105,.392],[.062,.405]]),skirt,0,.004,0,[1.03,1,.84]);
    for(const s of [-1,1]){const o=add(this.chest,new T.ConeGeometry(.034,.13,4),tie,s*.026,.2,.126);o.rotation.z=s*.3;} add(this.chest,ball,tie,0,.268,.122,[.026,.022,.018]);
    add(this.chest,new T.CylinderGeometry(.042,.05,.1,20),skin,0,.42,0);
    // Head: a sphere with a chin
    const R=.215, hg=new T.SphereGeometry(R,48,36), p=hg.attributes.position; for(let i=0;i<p.count;i++){const y=p.getY(i)/R,k=y<0?1-.33*Math.pow(-y,2.1):1; p.setXYZ(i,p.getX(i)*k*.97,y*R*(y<0?1.06:1.02),p.getZ(i)*(y<0?1-.25*Math.pow(-y,2):1)*.95);} hg.computeVertexNormals();
    this.head.position.y=.66; const face=add(this.head,hg,skin); face.updateMatrixWorld(true);
    const ray=new T.Raycaster(); const on=(x:number,y:number,o:T.Object3D,lift=0)=>{ray.set(V(x,y,1),V(0,0,-1)); const h=ray.intersectObject(face)[0]; o.position.copy(h.point).addScaledVector(h.face!.normal,lift); o.quaternion.setFromUnitVectors(V(0,0,1),h.face!.normal.clone().lerp(V(0,0,1),.35).normalize()); this.head.add(o);};
    for(const s of [-1,1]){
      const e=new T.Group(); on(s*.083,-.02,e,-.006); this.eyes.push(e); add(e,ball,white,0,0,0,[.043,.058,.013]);
      const i=new T.Group(); e.add(i); this.iris.push(i); add(i,ball,toon(l.iris),0,-.002,.007,[.031,.046,.01]); add(i,ball,dark,0,0,.0125,[.018,.028,.007]); add(i,ball,new T.MeshBasicMaterial({color:0xffffff}),.011,.02,.018,[.01,.012,.004]);
      const lash=add(e,new T.TorusGeometry(.047,.0062,8,24,Math.PI*.8),dark,0,.008,.006,[1,1.12,1]); lash.rotation.z=Math.PI*.1;
      const b=new T.Mesh(new T.CapsuleGeometry(.0065,.055,4,10),hair); b.castShadow=false; on(s*.083,.075,b,.004); b.rotateZ(Math.PI/2); this.brows.push(b);
      const c=new T.Mesh(ball,toon(0xffb3a8)); c.scale.set(.026,.012,.003); on(s*.115,-.092,c,0);
      add(this.head,ball,skin,s*.205,-.03,-.01,[.022,.042,.03]);
    }
    const n=new T.Mesh(new T.ConeGeometry(.008,.02,8),skin); on(0,-.066,n,.003);
    this.open=new T.Mesh(ball,toon(0x9c3038)); on(0,-.122,this.open,0); this.arc=new T.Mesh(new T.TorusGeometry(.034,.0045,8,24,Math.PI*.8),dark); on(0,-.104,this.arc,.002); this.arc.rotateZ(Math.PI*1.1);
    // Hair: a cap, a bob at the back, bangs
    const cap=new T.SphereGeometry(R*1.09,40,24,0,Math.PI*2,0,Math.PI*.5); const co=add(this.head,cap,hair,0,.012,-.016); co.rotation.x=-.42;
    add(this.head,ball,hair,0,-.035,-.066,[.222,.235,.17]);
    for(let i=0;i<9;i++){const a=(i-4)/4, o=add(this.head,ball,hair,a*.165,.112-.018*Math.abs(a)-.016*(i%2),.172-.105*a*a,[.034,.078,.022]); o.rotation.set(-.22,a*.85,a*.28,"YXZ");}
    for(const s of [-1,1]){const o=add(this.head,ball,hair,s*.198,-.07,.045,[.026,.165,.05]);o.rotation.z=s*.05;}
    const bow=toon(l.tie); for(const s of [-1,1]){const o=add(this.head,new T.ConeGeometry(.04,.085,4),bow,.15+s*.038,.185,.03);o.rotation.z=s*Math.PI/2-.5;}
    // Limbs: every part goes straight from one joint to the next
    const limb=(n:string,m:T.Material,a:number,b:number,len:number)=>{const g=new T.CapsuleGeometry(1,1,6,16); const q=g.attributes.position; for(let i=0;i<q.count;i++){const y=q.getY(i),top=y>0,r=top?a:b; q.setXYZ(i,q.getX(i)*r,(top?(y-.5)*a:(y+.5)*b-len),q.getZ(i)*r);} g.computeVertexNormals(); this.limbs[n]=add(this.root,g,m);};
    for(const s of ["L","R"]){limb("arm"+s,shirt,.05,.043,.215);limb("fore"+s,skin,.034,.026,.2);limb("thigh"+s,skin,.062,.046,.34);limb("shin"+s,toon(l.skirt),.046,.032,.34);
      const h=this.limbs["hand"+s]=add(this.root,ball,skin,0,0,0,[.038,.055,.02]); for(let i=0;i<4;i++)add(h,new T.CapsuleGeometry(.24,.9,4,8),skin,(i-1.5)*.52,-1.15-.12*(i%3?1:0),0,[1,1,1.7]); const th=add(h,new T.CapsuleGeometry(.25,.6,4,8),skin,s==="L"?-1.1:1.1,-.3,0,[1,1,1.7]);th.rotation.z=s==="L"?-.6:.6;
      const f=this.limbs["foot"+s]=add(this.root,ball,shoe,0,0,0,[.046,.04,.092]); f.geometry=f.geometry.clone().translate(0,0,.35);}
  }
  private place(n:string,a:T.Vector3,b:T.Vector3){const o=this.limbs[n];o.position.copy(a);o.quaternion.setFromUnitVectors(DOWN,b.clone().sub(a).normalize());}
  /** Two-bone IK: bends the joint towards `pole`. */
  private reach(a:T.Vector3,b:T.Vector3,l1:number,l2:number,pole:T.Vector3){const d=b.clone().sub(a),L=clamp(d.length(),.05,(l1+l2)*.999),dir=d.normalize(),x=(l1*l1-l2*l2+L*L)/(2*L),h=Math.sqrt(Math.max(0,l1*l1-x*x)),up=pole.clone().addScaledVector(dir,-pole.dot(dir)).normalize();return [a.clone().addScaledVector(dir,x).addScaledVector(up,h),a.clone().addScaledVector(dir,L)];}
  /** Puts the whole body into one pose. Hands are in the space of the chest, feet in that of the root. */
  pose(o:{pos:T.Vector3;yaw:number;bob:number;lean:number;twist:number;breath:number;headYaw:number;headPitch:number;headRoll:number;handL:T.Vector3;handR:T.Vector3;palm:number;feet:{p:T.Vector3;pitch:number}[];face:Face}){
    this.root.position.copy(o.pos); this.root.rotation.y=o.yaw; this.hips.position.set(0,.755+o.bob,0); this.hips.rotation.y=-o.twist*.5; this.chest.position.y=.02; this.chest.rotation.set(o.lean,o.twist*1.5,0); this.chest.scale.set(1,1+.012*o.breath,1+.02*o.breath);
    this.head.rotation.set(o.headPitch-o.lean,o.headYaw,o.headRoll,"YXZ"); this.root.updateMatrixWorld(true);
    const inv=this.root.matrixWorld.clone().invert(), at=(v:T.Vector3,g:T.Object3D)=>g.localToWorld(v.clone()).applyMatrix4(inv);
    for(const [i,s] of ["L","R"].entries()){const k=i?-1:1; // The actor's left is +x: it faces +z.
      const sh=at(V(k*.155,.325,0),this.chest),[el,wr]=this.reach(sh,at(i?o.handR:o.handL,this.chest),.215,.2,V(k*.9,-.5,-.6)); this.place("arm"+s,sh,el); this.place("fore"+s,el,wr);
      const h=this.limbs["hand"+s],d=wr.clone().sub(el).normalize(); h.position.copy(wr).addScaledVector(d,.035); h.quaternion.setFromUnitVectors(DOWN,d); if(!i)h.quaternion.multiply(new T.Quaternion().setFromAxisAngle(V(0,1,0),(1-o.palm)*1.4)); else h.quaternion.multiply(new T.Quaternion().setFromAxisAngle(V(0,1,0),-1.4*(1-o.palm)));
      const hip=at(V(k*.072,-.03,0),this.hips),f=o.feet[i],[kn,an]=this.reach(hip,f.p.clone().add(V(0,.055,0)),.34,.34,V(0,0,1)); this.place("thigh"+s,hip,kn); this.place("shin"+s,kn,an); const ft=this.limbs["foot"+s]; ft.position.copy(an).add(V(0,-.02,0)); ft.rotation.set(f.pitch,0,0);}
    const f=o.face; for(const [i,e] of this.eyes.entries()){const w=1+.2*f.surprise; e.scale.set(w,Math.max(.07,(1-f.blink)*w*(1-.12*f.smile)),1); const s=1-.22*f.surprise; this.iris[i].scale.set(s,s,1); this.iris[i].position.set(f.eyeX*.013,f.eyeY*.012,0); this.brows[i].position.y=.075+.028*f.surprise+.006*f.smile;}
    const m=Math.max(f.mouth,f.surprise*.62); this.open.scale.set(.012+.02*f.smile*(m>.05?1:0)+.012*m,Math.max(.0005,.034*m),.006*Math.min(1,m*8)+.0005); this.arc.scale.setScalar(m>.08?.001:1); this.root.updateMatrixWorld(true);
  }
}
/** Feet for a walk of `dist` metres; a foot on the ground does not slide. */
export function walk(d:number,total:number,rest:number,L=.42){return [0,1].map(i=>{const p=d/(2*L)+i*.5,n=Math.floor(p),f=p-n,plant=(k:number)=>clamp((k-i*.5+.25)*2*L,0,total); let at=plant(n),lift=0,pitch=0; if(f>.5){const x=(f-.5)*2,s=x*x*(3-2*x);at=plant(n)+(plant(n+1)-plant(n))*s;lift=Math.sin(Math.PI*x)*.075;pitch=Math.sin(Math.PI*2*x)*.35;} const z=(at-d)*(1-rest); return {p:V((i?-1:1)*.07,lift*(1-rest)+Math.sin(Math.PI*rest)*.02*(rest<1?1:0),z),pitch:pitch*(1-rest),planted:f<=.5};});}
