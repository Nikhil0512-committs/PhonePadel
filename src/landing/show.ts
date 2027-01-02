import { signaturePaddle } from './paddle.js';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GAME_CONFIG } from '../shared/config.js';

const {cos,sin,PI}=Math;
const ease=(x:number)=>T.MathUtils.smoothstep(x,0,1);
const windowAt=(p:number,a:number,b:number)=>ease((p-a)*1.8)*ease((b-p)*1.8);
const lime=0xccff37;
const basic=(color:number|string)=>new T.MeshBasicMaterial({color});

// Analytic perforations in staggered latitude bands. Back faces shade the hollow interior.
function pickle(){
  return new T.Mesh(new T.SphereGeometry(1,80,48),new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`varying vec3 local,n;
      void main(){local=position;n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 local,n;
      void main(){
        vec3 p=normalize(local),v=normalize(n);
        float row=floor(acos(clamp(p.y,-1.,1.))*1.90986+.5);
        float count=row==0.||row==6.?1.:row==1.||row==5.?5.:row==3.?10.:9.;
        float stepA=6.283185/count;
        float lon=atan(p.z,p.x)/stepA;
        float a=(floor(lon+.5+mod(row,2.)*.5)-mod(row,2.)*.5)*stepA;
        float lat=row*.523599;
        vec3 center=vec3(cos(a)*sin(lat),cos(lat),sin(a)*sin(lat));
        float d=length(p-center);
        if(d<.144)discard;
        vec3 light=normalize(vec3(-.55,.82,.48));
        float diffuse=dot(v,light);
        float shine=pow(max(0.,dot(v,normalize(light+vec3(0.,0.,1.)))),38.);
        vec3 c=mix(vec3(.018,.12,.015),vec3(.72,1.,.016),smoothstep(-.72,.57,diffuse));
        c+=vec3(.33,.4,.16)*shine;
        c+=vec3(.32,.75,.25)*pow(1.-abs(v.z),2.8);
        c+=vec3(.2,.4,.06)*smoothstep(.42,.99,diffuse);
        c*=.72+.28*smoothstep(.144,.161,d);
        c+=.018*fract(sin(dot(floor(p*390.),vec3(12.98,78.23,54.7)))*43758.54);
        if(!gl_FrontFacing)c=vec3(.006,.013,.001)+vec3(.045,.079,.002)*max(0.,-diffuse);
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }));
}

export function createShow(camera:T.PerspectiveCamera,stage:HTMLElement,wake:()=>void){
  const root=new T.Group();
  root.position.z=-10;camera.add(root);
  const ball=pickle(),kit=new T.Group(),device=new T.Group(),podium=new T.Group();
  const hero=signaturePaddle();
  kit.add(hero,ball);root.add(kit,device,podium);

  const screen=document.createElement('canvas');screen.width=384;screen.height=768;
  const ctx=screen.getContext('2d')!;
  const bg=ctx.createLinearGradient(0,0,360,768);
  bg.addColorStop(0,'#203660');bg.addColorStop(1,'#080e21');ctx.fillStyle=bg;ctx.fillRect(0,0,384,768);
  ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='italic 900 43px Arial';ctx.fillText('PhonePadel',192,124);
  ctx.fillStyle='#c6fa38';ctx.font='bold 22px Arial';ctx.fillText('●   CONNECTED',192,175);
  ctx.lineWidth=3;
  for(let j=0;j<4;j++){ctx.strokeStyle='#a5eaff40';ctx.beginPath();ctx.arc(192,390,80+j*27,0,PI*2);ctx.stroke();}
  ctx.save();ctx.translate(192,390);ctx.rotate(.46);ctx.fillRect(-12,18,24,90);
  ctx.beginPath();ctx.roundRect(-63,-94,126,145,37);ctx.fill();
  ctx.fillStyle='#101a34';ctx.font='italic 1000 92px Arial';ctx.fillText('P',-2,8);ctx.restore();
  ctx.fillStyle='#fff';ctx.font='bold 27px Arial';ctx.fillText('Ready to swing',192,641);
  ctx.fillStyle='#b4d0ff';ctx.fillRect(110,724,164,6);
  const map=new T.CanvasTexture(screen);map.colorSpace=T.SRGBColorSpace;
  const phone=new T.Group(),paddle=new T.Group();
  device.add(phone,paddle);
  function box(parent:T.Object3D,w:number,h:number,d:number,y:number,z:number,c:number,r:number){
    const mesh=new T.Mesh(new RoundedBoxGeometry(w,h,d,4,r),new T.MeshStandardMaterial({color:c,roughness:.33}));
    mesh.position.set(0,y,z);parent.add(mesh);return mesh;
  }
  box(phone,2.49,4.91,.3,0,0,0x899bb4,.145);
  box(phone,2.45,4.87,.19,0,.09,0x050918,.09);
  const display=new T.Mesh(new T.PlaneGeometry(2.28,4.61),new T.MeshBasicMaterial({map}));
  display.position.z=.19;phone.add(display);
  box(phone,.55,.12,.04,2.12,.204,0x000000,.02);
  const demoPaddle=hero.clone();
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

  let launch=0,launched=false,swipe=2,strike=2,smash=2,previous=0;
  const launchBtn=stage.querySelector<HTMLButtonElement>('.launch')!;
  function fire(){
    launched=!launched;launchBtn.textContent=launched?'Paddle view ↺':'Serve now ↗';wake();
  }
  launchBtn.onclick=fire;
  document.querySelector<HTMLButtonElement>('.demo')!.onclick=()=>{swipe=0;wake();};
  preview.onclick=()=>{if(!model.children.length)requested='';else strike=0;wake();};
  document.querySelector<HTMLButtonElement>('.replay')!.onclick=()=>{smash=0;wake();};
  const sceneState={court:1,active:false,fire,launched:()=>launched};
  function update(p:number,dt:number,clock:number,turn:number,tilt:number,reduce:boolean){
    if(reduce){stage.classList.remove("show-kit","in-court");root.visible=false;sceneState.court=1;sceneState.active=false;return;}
    root.visible=true;
    if(p>=10.55&&previous<10.55)smash=0;
    previous=p;
    launch=T.MathUtils.clamp(launch+(launched?1:-1)*dt*1.55,0,1);
    swipe+=dt;strike+=dt;smash+=dt*.76;
    const intro=Math.max(launch,ease(p/.54));
    const demo=ease((p-.72)*3.6)*ease((2.72-p)*1.8),show=windowAt(p,4.38,6.72);
    const end=ease((p-10.45)*1.8);
    const flight=ease((smash-.32)/.65);
    document.getElementById('finish')!.classList.toggle('hit',flight>.42);
    sceneState.court=intro*(1-demo)*(1-show)*(1-ease(end*flight/.62));
    sceneState.active=launch!==Number(launched)||swipe<1.2||strike<1.3||smash<1.4;
    // Wind up, strike, then carry the eye down to the court.
    const opening=1-ease((intro-.28)/.69);
    const closing=ease((end*flight-.52)/.48);
    const size=Math.max(opening,closing);
    kit.visible=size>.001;
    if(kit.visible){
      const hit=ease((intro-.1)/.36);
      kit.position.set(.24+hit*1.8*opening,.23+.08*sin(clock*1.8),-intro*opening*2);
      kit.scale.setScalar(size*(.96-.04*Math.min(1,Math.abs(turn))));
      kit.rotation.set(.08+tilt*.13,turn*2.94,-.04*tilt);
      hero.position.set(.25,.09,0);
      hero.rotation.set(.19+.09*sin(clock*1.25),-.49+.23*sin(clock*.84)+hit*1.2*opening,
        -.58+.065*cos(clock*1.45)+(.22*sin(intro*PI*2)-hit*.85)*opening,'ZXY');
      ball.scale.setScalar(.575);
      ball.rotation.set(.38+clock*.34,clock*.92+intro*6,.45);
      ball.position.set(-1.79+.12*sin(clock*1.7)+opening*(1.9*sin(hit*PI)-hit*2.5),
        .41+.3*cos(clock*1.7)+opening*hit*1.36,1.17+opening*(2*sin(hit*PI)-hit*4));
    }
    device.visible=demo>.01||end>0&&smash<.67;
    if(end>0&&device.visible){
      const swing=ease(smash/.48);
      device.scale.setScalar(end*(1-ease((smash-.4)/.27))*.78);
      device.position.set(2.6-swing*3.6,1.8-swing*2,-1+swing*2);
      device.rotation.set(-.6+swing*1.1,.77-swing,.8-swing*1.5);
      phone.visible=false;paddle.visible=true;paddle.scale.setScalar(1);
    }else if(device.visible){
      const beat=sin(PI*Math.min(1,swipe));
      const morph=Math.max(beat,ease((p-1.32)*1.72),ease(Math.abs(turn)*1.64));
      device.scale.setScalar(demo*(1+.08*sin(morph*PI)));
      const lean=(-.34+turn*.8+sin(clock)*.24)*cos(morph*PI)**2;
      device.rotation.set(.03+tilt*.25,lean+morph*PI,-.19+.15*sin(clock*.75)-beat*.56,'ZXY');
      device.position.set(beat*.86,.1*sin(clock*2),0);
      // Swap silhouettes edge-on, with the grip growing out of the phone.
      phone.scale.setScalar(1);paddle.scale.setScalar(.88+.12*ease((morph-.5)*2));
      phone.visible=morph<.5;paddle.visible=!phone.visible;
    }
    podium.visible=show>.001;
    if(p>3.65&&p<6.8&&requested!==stage.dataset.player)void load(stage.dataset.player!);
    if(podium.visible){
      podium.scale.setScalar(show);
      const hit=sin(PI*Math.min(1,strike*1.7));
      model.rotation.y=.22*sin(clock)+turn*3.7+hit*.87;
      model.rotation.z=-hit*.17;
      if(arm)arm.rotation.x=rest-hit*1.5;
    }
    shot.visible=dots.visible=(show>.25&&strike<1.2)||(end>.01&&smash<.52)||(demo>.25&&swipe<1);
    if(shot.visible){
      const t=show>.25?strike:demo>.25?swipe:smash;
      for(let j=0;j<=22;j++){
        const f=T.MathUtils.clamp((t-.25-j*.009)*1.46,0,1);
        const y=style==='smash'?1.55-3*f:style==='slice'?-.6+f:sin(f*PI)*1.47;
        stamp.position.set(-1.1+f*4.3,(show>.25?y:sin(f*PI))+.14,1+f*3.6);
        if(end>.01)stamp.position.set(1.32-f,1.05-f,-1.1+f*2.8);
        if(!j)shot.position.copy(stamp.position);
        else{stamp.scale.setScalar(1-j/23);stamp.updateMatrix();dots.setMatrixAt(j-1,stamp.matrix);}
      }
      dots.instanceMatrix.needsUpdate=true;
    }
    stage.classList.toggle('show-kit',intro<.8||end>.64||show>.5);
    stage.classList.toggle('in-court',intro>=.8&&p<.5);
  }
  return {update,sceneState};
}
