import { createOpening } from './opening.js';
import { signaturePaddle } from './paddle.js';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GAME_CONFIG } from '../shared/config.js';

const {cos,sin,PI}=Math;
const ease=(x:number)=>T.MathUtils.smoothstep(x,0,1);
const windowAt=(p:number,a:number,b:number)=>ease((p-a)*1.8)*ease((b-p)*1.8);
const lime=0xccff37;
const basic=(color:number|string)=>new T.MeshBasicMaterial({color});

export function createShow(camera:T.PerspectiveCamera,stage:HTMLElement,wake:()=>void){
  const root=new T.Group();
  root.position.z=-10;camera.add(root);
  const device=new T.Group(),podium=new T.Group();
  root.add(device,podium);

  const screen=document.createElement('canvas');screen.width=384;screen.height=768;
  const ctx=screen.getContext('2d')!;
  const bg=ctx.createLinearGradient(0,0,310,768);
  bg.addColorStop(0,'#1a1f42');bg.addColorStop(.48,'#3442a3');bg.addColorStop(1,'#080c1d');
  ctx.fillStyle=bg;ctx.fillRect(0,0,384,768);
  ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='italic 1000 36px Arial';ctx.fillText('PhonePadel',192,112);
  ctx.fillStyle='#ccff48';ctx.font='bold 17px Arial';ctx.fillText('●   CONNECTED',192,154);
  for(let j=-24;j<25;j++){
    const a=j*.09;
    ctx.save();ctx.translate(192,370);ctx.rotate(a);
    ctx.fillStyle=j%4?'#cedbff88':'#fff';ctx.fillRect(-1,-163,2,j%4?8:17);ctx.restore();
  }
  ctx.save();ctx.translate(192,362);ctx.rotate(.48);
  ctx.shadowColor='#131547';ctx.shadowBlur=24;
  ctx.fillStyle='#ceff39';ctx.fillRect(-11,18,22,103);
  ctx.beginPath();ctx.roundRect(-69,-99,138,158,32);ctx.fill();
  ctx.shadowBlur=0;ctx.fillStyle='#101a34';ctx.font='italic 1000 101px Arial';ctx.fillText('P',-4,14);ctx.restore();
  ctx.fillStyle='#fff';ctx.font='bold 32px Arial';ctx.fillText('Ready to swing',192,572);
  ctx.fillStyle='#b5c1ed';ctx.font='bold 16px Arial';ctx.fillText('M O T I O N   /   A U T O',192,619);
  ctx.fillStyle='#ccff48';
  for(let i=0;i<22;i++)ctx.fillRect(63+i*12,659,8,12);
  ctx.fillStyle='#fff';ctx.fillRect(125,736,134,5);
  const glass=ctx.createLinearGradient(20,120,240,550);
  glass.addColorStop(0,'#ffffff06');glass.addColorStop(.43,'#ffffff16');glass.addColorStop(.44,'#ffffff00');
  ctx.fillStyle=glass;ctx.fillRect(0,0,384,768);
  const map=new T.CanvasTexture(screen);map.colorSpace=T.SRGBColorSpace;
  const phone=new T.Group(),paddle=new T.Group();
  device.add(phone,paddle);
  function box(parent:T.Object3D,w:number,h:number,d:number,y:number,z:number,c:number,r:number){
    const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,4,r),new T.MeshStandardMaterial({color:c,roughness:.33}));
    mesh.position.set(0,y,z);parent.add(mesh);return mesh;
  }
  box(phone,2.49,4.91,.3,0,0,0x899bb4,.145);
  box(phone,2.45,4.87,.19,0,.09,0x050918,.09);
  for(const y of [.41,.99])box(phone,.06,.39,.12,y,0,0xb5c9eb,.02).position.x=-1.25;
  box(phone,.06,.57,.11,.58,0,0xaabcdf,.02).position.x=1.25;
  const display=new T.Mesh(new T.PlaneGeometry(2.28,4.61),new T.MeshBasicMaterial({map}));
  display.position.z=.19;phone.add(display);
  box(phone,.55,.12,.04,2.12,.204,0x000000,.02);
  const demoPaddle=signaturePaddle();
  demoPaddle.scale.setScalar(.88);
  paddle.add(demoPaddle);
  const model=new T.Group();
  podium.add(model);
  const base=new T.Mesh(new T.CylinderGeometry(2,1.85,.3,64),new T.MeshStandardMaterial({color:0x182248}));
  base.position.y=-2.28;podium.add(base);
  const trim=new T.Mesh(new T.TorusGeometry(1.94,.038,6,80),basic(lime));
  trim.position.y=-2.14;trim.rotation.x=PI/2;podium.add(trim);
  const shot=new T.Mesh(new T.SphereGeometry(.16,16,10),basic(lime));root.add(shot);
  const dots=new T.InstancedMesh(shot.geometry,basic(lime),22),stamp=new T.Object3D();
  dots.frustumCulled=false;root.add(dots);
  let requested='',arm:T.Object3D|undefined,rest=0,style='';
  const preview=document.querySelector<HTMLButtonElement>('.preview')!;
  function dispose(obj:T.Object3D){
    obj.traverse(node=>{
      if(node instanceof T.Mesh){
        node.geometry.dispose();
        for(const mat of Array.isArray(node.material)?node.material:[node.material]){mat.map?.dispose();mat.dispose();}
      }
    });
  }
  async function load(id:string){
    const profile=GAME_CONFIG.characters.find(c=>c.id===id)!;
    requested=id;style=profile.superShot;
    preview.textContent='Loading '+profile.name+'…';preview.disabled=true;
    const accent=profile.accentColor;
    trim.material.color.set(accent);dots.material.color.set(accent);
    try{
      const [{GLTFLoader},{loadModel}]=await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'),import('../screen/loadModel.js')]);
      const {scene}=await loadModel(new GLTFLoader(),profile.modelUrl);
      if(requested!==id){dispose(scene);return;}
      dispose(model);model.clear();
      const bounds=new T.Box3().setFromObject(scene),center=bounds.getCenter(new T.Vector3());
      const scale=4.25/(bounds.max.y-bounds.min.y);
      scene.scale.multiplyScalar(scale);
      scene.position.sub(center).multiplyScalar(scale);
      model.add(scene);
      arm=scene.getObjectByName(id+'_Shoulder_R')??scene.getObjectByName('armR');
      if(!arm)scene.traverse(node=>{if(node.name.endsWith('_Shoulder_R'))arm=node;});
      rest=arm?.rotation.x??0;
      preview.textContent='Try '+profile.superName+' ↗';
    }catch(error){
      console.warn("Model preview unavailable",error);
      if(requested!==id)return;
      dispose(model);model.clear();preview.textContent='Retry 3D preview';
    }
    preview.disabled=false;wake();
  }

  let swipe=2,strike=2;
  document.querySelector<HTMLButtonElement>('.demo')!.onclick=()=>{swipe=0;wake();};
  preview.onclick=()=>{if(!model.children.length)requested='';else strike=0;wake();};
  const sceneState={court:1,active:false};
  function update(p:number,dt:number,clock:number,turn:number,tilt:number,reduce:boolean){
    if(reduce){
      stage.classList.remove('show-kit','in-court');
      root.visible=false;sceneState.court=1;sceneState.active=false;return;
    }
    root.visible=true;
    swipe+=dt;strike+=dt;
    const demo=ease((p-.46)/.54)*ease((2.85-p)/.85);
    const show=windowAt(p,4.28,6.82);
    sceneState.court=(1-demo)*(1-show);
    sceneState.active=swipe<1.2||strike<1.3;
    device.visible=demo>.001;
    if(device.visible){
      const beat=sin(PI*Math.min(1,swipe));
      const morph=Math.max(beat,ease((p-1.22)/.66),ease(Math.abs(turn)*1.64));
      const lean=(-.34+turn*.8+sin(clock)*.18)*cos(morph*PI)**2;
      device.scale.setScalar(.91+.06*sin(morph*PI));
      device.rotation.set(.03+tilt*.2,lean+morph*PI,-.19+.11*sin(clock*.75)-beat*.56,'ZXY');
      device.position.set(beat*.65+(1-demo)*(p<1?2:-2),.08*sin(clock*2),-14*(1-demo));
      // Cross the grip and face during the turn instead of swapping meshes in one frame.
      const reveal=ease((morph-.36)/.28);
      phone.visible=reveal<1;paddle.visible=reveal>0;
      phone.position.x=-.45*reveal;paddle.position.x=.45*(1-reveal);
      phone.scale.setScalar(1-.99*reveal);
      paddle.scale.setScalar(.01+.99*reveal);
    }
    podium.visible=show>.001;
    if(p>3.65&&p<6.8&&requested!==stage.dataset.player)void load(stage.dataset.player!);
    if(podium.visible){
      podium.scale.setScalar(.78+.22*show);
      podium.position.set(0,-4*(1-show),-9*(1-show));
      const hit=sin(PI*Math.min(1,strike*1.7));
      model.rotation.y=.22*sin(clock)+turn*3.7+hit*.87;
      model.rotation.z=-hit*.17;
      if(arm)arm.rotation.x=rest-hit*1.5;
    }
    shot.visible=dots.visible=(show>.25&&strike<1.2)||(demo>.25&&swipe<1);
    if(shot.visible){
      const t=show>.25?strike:swipe;
      for(let j=0;j<=22;j++){
        const f=T.MathUtils.clamp((t-.25-j*.009)*1.46,0,1);
        const y=style==='smash'?1.55-3*f:style==='slice'?-.6+f:sin(f*PI)*1.47;
        stamp.position.set(-1.1+f*4.3,(show>.25?y:sin(f*PI))+.14,1+f*3.6);
        if(!j)shot.position.copy(stamp.position);
        else{stamp.scale.setScalar(1-j/23);stamp.updateMatrix();dots.setMatrixAt(j-1,stamp.matrix);}
      }
      dots.instanceMatrix.needsUpdate=true;
    }
    stage.classList.toggle('show-kit',show>.5);
    stage.classList.toggle('in-court',p<.5);
  }
  return {update,sceneState,opening:createOpening(camera,phone,paddle)};
}
