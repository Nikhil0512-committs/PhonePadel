import { createOrbits } from './orbits.js';
import { createShow } from './show.js';
import { createTour } from './tour.js';
import * as T from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const {sin,cos,PI}=Math;
type Shape='cube'|'soft'|'sphere'|'rock'|'cone'|'disc';
type Part={matrix:T.Matrix4;color:T.Color};
const white='#fcffff',ink='#12142e',yellow='#ecff37';
const limit=(v:number,r:number)=>Math.max(-r,Math.min(r,v));

export function mountCourt(stage:HTMLElement,index:number){
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});
  const canvas=renderer.domElement;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.1,85);
  const world=new T.Group();
  scene.add(world,camera);
  scene.fog=new T.FogExp2(0x141a45,.012);
  const light=new T.DirectionalLight(0xfff1dd,2.15);
  light.position.set(-4,11,6);
  const rim=new T.DirectionalLight(0xbcafff,2);
  rim.position.set(2,5,-9);
  scene.add(new T.HemisphereLight(0xe6f0ff,0xb8a0e8,1.7),light,rim);
  const shapes={
    cube:new T.BoxGeometry(),soft:new RoundedBoxGeometry(1,1,1,2,.13),
    sphere:new T.SphereGeometry(.5,18,12),rock:new T.DodecahedronGeometry(.54),
    cone:new T.ConeGeometry(.5,1,8),disc:new T.CylinderGeometry(.5,.5,1,32),
  };
  const matte=new T.MeshStandardMaterial({roughness:.74}),lit=new T.MeshBasicMaterial();
  const batches=new Map<Shape,Part[]>(),neons=new Map<Shape,Part[]>();
  const stamp=new T.Object3D();
  // Share geometry and instance the scenery so the skyline needs only a few draw calls.
  function part(shape:Shape,color:string,x:number,y:number,z:number,w:number,h:number,d:number,
                glow=false,roll=0,yaw=0){
    const group=glow?neons:batches;
    if(!group.has(shape))group.set(shape,[]);
    stamp.position.set(x,y,z);stamp.scale.set(w,h,d);stamp.rotation.set(0,yaw,roll);
    stamp.updateMatrix();
    group.get(shape)!.push({matrix:stamp.matrix.clone(),color:new T.Color(color)});
  }
  function batch(){
    const root=new T.Group();
    for(const list of [batches,neons]){
      for(const [shape,parts] of list){
        const mesh=new T.InstancedMesh(shapes[shape],list===neons?lit:matte,parts.length);
        parts.forEach((p,i)=>{mesh.setMatrixAt(i,p.matrix);mesh.setColorAt(i,p.color);});
        root.add(mesh);
      }
      list.clear();
    }
    return root;
  }
  const box=(c:string,x:number,y:number,z:number,w:number,h:number,d:number,on=false,r=0)=>part('cube',c,x,y,z,w,h,d,on,r);
  // A single radial texture supplies light bloom without a full-screen postprocessing pass.
  const sheet=document.createElement('canvas');
  sheet.width=sheet.height=96;
  const ctx=sheet.getContext('2d')!;
  const grad=ctx.createRadialGradient(48,48,0,48,48,48);
  for(const [d,c] of [[0,1],[.12,.68],[.38,.21],[1,0]] as const)grad.addColorStop(d,'rgba(255,255,255,'+c+')');
  ctx.fillStyle=grad;ctx.fillRect(0,0,96,96);
  const flare=new T.CanvasTexture(sheet);
  function halo(parent:T.Object3D,color:string,x:number,y:number,z:number,w:number,h:number){
    const glow=new T.Sprite(new T.SpriteMaterial({map:flare,color,blending:T.AdditiveBlending,depthWrite:false}));
    glow.position.set(x,y,z);glow.scale.set(w,h,1);parent.add(glow);
    return glow;
  }
  // Bake a subtle surface grid, edge falloff and reflected floodlights once.
  const surface=document.createElement('canvas');
  surface.width=1024;surface.height=512;
  const paint=surface.getContext('2d')!;
  const shade=paint.createLinearGradient(0,0,0,512);
  shade.addColorStop(0,'#08052480');shade.addColorStop(.42,'#130e3500');shade.addColorStop(1,'#05062666');
  paint.fillStyle=shade;paint.fillRect(0,0,1024,512);
  paint.fillStyle='#ffffff16';
  for(let i=0;i<1024;i+=32){
    paint.fillRect(i,0,1,512);paint.fillRect(0,i,1024,1);
  }
  for(const x of [70,954])paint.drawImage(sheet,x-190,-260,380,660);
  const glaze=new T.Mesh(new T.PlaneGeometry(13.4,6.1),new T.MeshBasicMaterial({
    map:new T.CanvasTexture(surface),transparent:true,depthWrite:false,opacity:.74,
  }));
  glaze.rotation.x=-PI/2;glaze.position.y=.044;world.add(glaze);
  const debris=new T.Group();
  const stars:number[]=[];
  for(let j=0;j<460;j++){
    const a=j*2.39996,r=11+(j%17);
    stars.push(cos(a)*r,12*sin(89*j),sin(a)*r);
  }
  const dust=new T.BufferGeometry();
  dust.setAttribute('position',new T.Float32BufferAttribute(stars,3));
  debris.add(new T.Points(dust,new T.PointsMaterial({color:0xb5deff,size:.118,map:flare,transparent:true,depthWrite:false})));
  for(let j=0;j<26;j++){
    const a=j*2.39996,w=.13+.47*(j%5)/5;
    part('rock',j%3?'#494284':'#8859b5',10.5*cos(a),2.6*sin(35*j)-.5,6.8*sin(a),w,w*1.31,w,false,a,j);
  }
  debris.add(batch());world.add(debris);
  function arena(id:number){
    const city=id===0||id===7,royal=id===1;
    const accent=['#4df4ff','#ffda81','#ff733b','#ffadcf','#98fbff','#ab92ff','#47ffdd','#ffa46a','#93ff31'][id]!;
    const edge=city?'#ff469f':royal?'#f98bad':'#ffdb47';
    const floor=city?'#282464':royal?'#764761':'#51252c';
    const deck=['#5850c2','#258c93','#b84136','#a4518d','#3b79af','#5049ae','#118ea6','#9f547b','#155655'][id]!;
    const zone=id>2?accent:city?'#119dbc':royal?'#45c8ad':'#ed7934';
    let seed=74;
    const random=()=>((seed=seed*16807%2147483647)/2147483647);
    // Floating court, light strips, lines, kitchen and woven net.
    part('soft',ink,0,-.72,0,15.45,1.1,8.85);
    for(const y of [-.68,-.31])part('soft',y<-.4?accent:edge,0,y,0,15.59,.062,8.93,true);
    part('soft',floor,0,-.16,0,15.68,.32,9.03);
    // Suspended basalt and light rails beneath the playing surface.
    for(let j=0;j<60;j++){
      const a=j*2.4,r=Math.sqrt((j+.5)/60),h=1.2+(1-r)*3+random();
      part('rock',j%3?'#201e49':'#413074',6.74*r*cos(a),-.37-h*.52,3.45*r*sin(a),2.2,h,2,false,.3*sin(j),j);
    }
    for(const sign of [-1,1]){
      for(let j=0;j<7;j++){
        const x=(j-3)*2;
        box('#3d3666',x,-.69,sign*4.32,1.92,.58,.28);
        box(accent,x,-.59,sign*4.47,1.84,.07,.03,true);
        box(edge,x,-.96,sign*4.47,1.47,.037,.03,true);
      }
      box(accent,sign*7.74,-.59,0,.06,.075,7.3,true);
      box(edge,sign*7.74,-.96,0,.06,.047,7,true);
    }
    box(deck,0,.01,0,13.4,.035,6.1);
    box(zone,0,.033,0,4.28,.015,6.1);
    for(const s of [-1,1]){
      box(white,0,.05,s*3.05,13.45,.017,.065,true);
      box(white,s*4.42,.05,0,4.57,.017,.064,true);
      for(const x of [2.14,6.7])box(white,x*s,.05,0,.065,.017,6.1,true);
      box(ink,0,.6,s*3.28,.12,1.17,.12);
      box(accent,0,1.2,s*3.28,.14,.1,.14,true);
      for(let i=0;i<4;i++)box(accent,s*(4.55+i*.56),-.12,4.517,.38,.035,.015,true);
    }
    for(let i=0;i<37;i++)box(ink,0,.64,(i-18)*.18,.019,1,.018);
    for(let i=0;i<8;i++)box(ink,0,.13+.14*i,0,.02,.025,6.52);
    box(white,0,1.14,0,.075,.075,6.54,true);
    // Back line rail and floodlights.
    for(const x of [-7.3,-5,-2.5,0,2.5,5,7.3])box(ink,x,.45,-4.17,.07,.91,.07);
    for(let j=0;j<3;j++)box(j===2?accent:ink,0,.32+j*.29,-4.17,14.7,.046,.045,j===2);
    for(const s of [-1,1]){
      const x=s*6.93;
      box(ink,x,1.82,-3.8,.105,3.64,.105);
      box(ink,x,3.68,-3.8,1.45,.49,.19);
      for(let i=-2;i<=2;i++)box(white,x+i*.26,3.72,-3.69,.21,.32,.1,true);
    }
    for(let i=0;i<13;i++){
      const x=(i-6)*1.05,z=-5.12-random()*.6;
      if(city){
        const h=1.55+random()*(i>=2&&i<=5?1:3.35);
        box(i%2?'#292658':'#393473',x,h*.5-.58,z,1,h,1.3);
        box(i%2?accent:edge,x,h-.56,z,1.03,.065,1.31,true);
        for(let j=0;j<3;j++)for(let k=0;k<(h-.9)/.34;k++){
          if(random()<.48)box(random()>.5?'#b4dfff':edge,x-.3+j*.3,.1+k*.34,z+.655,.17,.13,.03,true);
        }
        if(i%3===0)box('#827fce',x,h-.23,z,.045,.8,.045);
      }else if(royal){
        const turret=i%4===0,h=turret?3.6:1.8;
        box('#ffce9b',x,h/2-.4,-5,1.07,h,1.22);
        if(turret){
          part('cone','#8d306d',x,h+.66,-5,1.95,2.25,1.95);
          part('sphere',accent,x,h+1.82,-5,.24,.24,.24,true);
          box('#512754',x,2.4,-4.38,.28,.66,.03);
        }else box('#f89370',x,1.52,-5,.65,.32,1.26);
      }else{
        if(id>2){
          if(id===4){
            part('cone',i%2?'#7eafce':'#496792',x,1,-6,3,5+sin(i*3),3);
            part('cone',white,x,2.92+.38*sin(i*3),-6,.95,1.64,.95);
          }else if(id===5){
            part('rock',accent,x,2+cos(i)*1.65,-6,.36,.36,.36,true,i);
          }else if(id===8){
            box('#172c44',x,.84,-5,1,2.1,1);
            box(accent,x,1.99,-5,1,.08,1,true);
          }else if(i%2===0){
            box('#823a42',x,1.4,-5,.2,3,.22);
            for(let j=0;j<7;j++)part('rock',id===3?(j%2?'#ff92c8':'#ffd1d9'):'#21a876',x+cos(j)*.85,3+random()*.69,-5+sin(j)*.53,1.25,id===3?1.65:.36,1.2,false,j);
          }
          continue;
        }
        const h=1+random()*2.5;
        part('rock','#532e47',x,h*.25,z,2.3,h,2,false,x);
        part('rock','#ff8134',x,h*.32,z+.42,1.4,h*.75,1.3,true,x);
      }
    }
    if(id===5){
      part('sphere','#8f5de7',0,3,-6,4,4,4);
      for(let j=0;j<60;j++)part('sphere',accent,3.2*cos(j*PI/30),3+cos(j*PI/30),-6+sin(j*PI/30)*2.8,.29,.1,.29,true);
    }
    if(id===0){
      for(let j=0;j<22;j++){
        const x=(j-11)*.91,h=1.45+random()*3.6;
        box('#252050',x,h/2-1,-8,.83,h,.95);
        box(j%3?edge:accent,x-.32,h*.5-1,-7.5,.046,h,.05,true);
        for(let i=0;i<h/.41;i++)if(random()<.6)box('#9986e9',x,i*.39-1,-7.51,.35,.07,.05,true);
      }
      // Lattice tower and illuminated spire.
      for(const s of [-1,1]){
        box('#ff4a77',-2.8+s*.69,2.35,-5.1,.19,5.95,.22,true,s*.208);
        box('#ff9382',-2.8+s*.22,5.72,-5.1,.113,2.02,.13,true,s*.14);
        for(let j=0;j<5;j++)box('#ff7586',-2.8,1.6+j*.72,-4.99,.09,2.22-j*.3,.12,true,s*(1.15-j*.108));
      }
      box('#fa76a8',-2.8,6.9,-5.1,.085,1.85,.09,true);
      for(const h of [4.66,6.48])box('#fff3c0',-2.8,h,-5.08,h<5?1.42:.65,.23,.55,true);
    }else if(id===2){
      for(let i=0;i<8;i++){
        const w=5.7-i*.55;
        part('disc',i===7?'#ff4910':'#432238',-1.8,i*.58,-5.7,w,.62,w*.76,i===7);
        for(let j=0;j<3;j++)box('#ff691a',-1.8+(j-1)*w*.26,i*.58,-5.69+w*(j===1?.38:.326),.17,.68,.14,true,(j-1)*.39);
      }
      for(let j=0;j<22;j++)part('rock',edge,-1.8+random()*3-1.5,4.5+random()*2.4,-5.4,.12,.23,.13,true,j);
    }
    for(const x of [-5.9,-4.5,3.8,5.45]){
      box('#392648',x,.79,-3.95,.19,1.5,.19);
      for(let i=0;i<6;i++){
        const c=royal?['#f871a6','#ffbfca']:city?['#eb56b3','#9644b5']:['#ac3946','#ed5b3a'];
        part('rock',c[i%2]!,x+cos(i*2)*.53,1.62+random()*.7,-3.97+sin(i*2)*.22,1.16,1,1,false,i);
      }
    }
    const island=batch();
    for(const sign of [-1,1]){
      halo(island,'#a4ddff',sign*6.93,3.72,-3.5,3.8,1.86);
      halo(island,accent,sign*4,-.6,4.54,6,1.06);
      halo(island,edge,sign*4,-1,4.54,5,1.4);
    }
    halo(island,city?'#ff627c':edge,city?-2.8:-1.8,city?6.5:4.6,-4.85,3,3);
    // One instanced crowd with a gentle wave.
    for(let j=0;j<35;j++){
      const x=j*.38-6.45;
      part('sphere',j%2?'#edb197':'#ac6d51',x,.87,-4.48,.25,.28,.26);
      part('soft',j%3?accent:edge,x,.53,-4.48,.32,.46,.27);
    }
    const crowd=batch();crowd.name='crowd';island.add(crowd);
    return island;
  }

  function player(shirt:string,cap:string,skin:string){
    part('soft',shirt,0,1,0,.69,.81,.59);
    part('soft',ink,0,.62,0,.67,.28,.57);
    part('sphere',skin,0,1.81,0,.87,.92,.87);
    part('sphere',cap,0,2.04,0,1,.67,1);
    part('soft',cap,.34,2.01,0,.72,.11,.96);
    for(const sign of [-1,1]){
      part('sphere',ink,.393,1.82,sign*.17,.075,.145,.084);
      part('soft',white,0,.37,.19*sign,.24,.48,.25);
      part('soft',cap,.075,.16,.19*sign,.48,.23,.32);
    }
    part('sphere',skin,-.23,.99,.42,.28,.55,.28);
    box(white,.351,1,0,.015,.085,.58,true);
    const root=batch();
    part('soft',skin,.34,0,0,.8,.245,.26);
    part('disc',ink,.77,.15,0,.12,.66,.12);
    part('soft',yellow,.77,.64,0,.16,.88,.69,true);
    part('soft',ink,.77,.64,0,.18,.76,.55);
    const arm=batch();arm.position.set(.1,1.19,-.31);root.add(arm);
    const feet=new T.Mesh(shapes.disc,new T.MeshBasicMaterial({transparent:true,opacity:.29,color:ink}));
    feet.scale.set(1.22,.01,.88);
    world.add(root,feet);
    return {root,arm,feet};
  }
  const players=[player('#fb435c','#ffcc3e','#bc6b44'),player('#5a44e5','#39efe5','#ffbd7e'),
    player('#ff7d32','#e9ff86','#dda580'),player('#fa518c','#c6adff','#ab7354')];
  const ball=new T.Mesh(shapes.sphere,new T.MeshBasicMaterial({color:yellow}));
  ball.scale.setScalar(.39);world.add(ball);
  const shadow=new T.Mesh(shapes.disc,new T.MeshBasicMaterial({transparent:true,opacity:.25,color:ink}));
  shadow.scale.set(.42,.01,.32);world.add(shadow);
  const tail=new T.InstancedMesh(shapes.sphere,new T.MeshBasicMaterial({color:yellow,transparent:true,opacity:.6}),13);
  tail.frustumCulled=false;world.add(tail);
  halo(ball,'#eaff37',0,0,0,3.5,3.5);
  const pulse=halo(world,'#fffca3',0,0,0,1,1);
  const boards=new Map<number,T.Group>();
  const reduced=()=>motion.matches;
  let visible=true,paused=reduced(),drag=false,start=0,angle=0,aim=0,tilt=0,goal=0;
  let frame=0,last=0,clock=.37,transition=1;
  const fly=stage.querySelector<HTMLButtonElement>('.fly')!;
  let inside=false,zoom=0,intro=reduced()?1:0;
  fly.onclick=()=>{
    if(!show.sceneState.launched()&&!reduced())show.sceneState.fire();
    inside=!inside;
    fly.setAttribute('aria-pressed',String(inside));
    fly.querySelector('span')!.textContent=inside?'Orbit view':'Courtside';
    aim=goal=0;last=0;wake();
  };
  const point=new T.Vector3(),look=new T.Vector3(),center=new T.Vector3(0,.6,0);
  const tour=createTour(stage,canvas,wake);
  const show=createShow(camera,stage,wake);
  const islands=createOrbits(camera,canvas);
  let selected=index;
  let board:T.Group;
  let quality=1,slow=0,good=0;
  function path(t:number){
    const leg=Math.floor(t),u=t-leg,s=leg%2?-1:1;
    // Parabolic flights meet at the same height on both sides of the bounce.
    const contact=1.46,low=.25,land=.76,gravity=10;
    const y=u<land
      ? contact+(low-contact)*u/land+gravity*u*(land-u)
      : low+(contact-low)*(u-land)/(1-land)+gravity*(u-land)*(1-u);
    return point.set((u*2-1)*4.57*s,y,1.4*s*(1-2*u));
  }
  function draw(now:number){
    frame=0;
    const dt=last?Math.min(.05,(now-last)/1000):0;
    last=now;
    const moving=!paused;
    if(moving)clock+=dt*.71;
    const ease=reduced()?1:1-Math.exp(-dt*10);
    angle+=(aim-angle)*ease;tilt+=(goal-tilt)*ease;
    transition=Math.min(1,transition+dt*2.6);
    intro=paused||reduced()?1:Math.min(1,intro+dt*.8);
    zoom=reduced()?Number(inside):Math.min(1,Math.max(0,zoom+(inside?1:-1)*dt*.85));
    const mix=zoom*zoom*(3-2*zoom),entry=(1-intro)**3;
    const orbit=.43+(.085*sin(clock*.78))+.18*(1-transition)**3-.45*entry;
    const a=orbit*(1-mix)-1.29*mix+angle*(1-.72*mix);
    const radius=21.7-9.1*mix+entry*6;
    camera.position.set(radius*sin(a),11.2-6.1*mix+tilt*(1-.65*mix)+entry*4,radius*cos(a));
    path(clock);
    look.set(mix*point.x*.12,.92+mix*.22,-.65+mix*(.65+point.z*.18));
    const traveling=tour.update(dt,camera,look);
    const p=tour.state.position;
    show.update(p,dt,clock,angle,tilt,reduced());
    const orbitStrength=islands.update(p,clock,selected);
    const amount=show.sceneState.court*(1-.48*orbitStrength)*(1-.7*sin(transition*PI));
    if(orbitStrength>0)camera.lookAt(look.lerp(center,orbitStrength));
    world.visible=amount>.005;
    world.scale.setScalar(Math.max(.001,amount));
    if(board&&world.visible)board.getObjectByName('crowd')!.position.y=.055*sin(clock*6);
    const doubles=T.MathUtils.smoothstep(p,3.06,3.55)*(1-T.MathUtils.smoothstep(p,8,9));
    debris.rotation.y=.18*sin(clock*.28);
    debris.position.y=.24*sin(clock*.8);
    debris.position.y-=mix*12;
    debris.visible=camera.position.lengthSq()>150;
    const u=clock%1;
    if(world.visible){
      players.forEach(({root,arm,feet},i)=>{
        const s=i%2===0?1:-1,t=(clock+i)%2;
        root.visible=feet.visible=i<2||doubles>.01;
        const size=i<2?1:Math.max(.01,doubles);
        root.scale.setScalar(size);
        feet.material.opacity=.29*size;
        const swing=Math.max(0,1-Math.min(t,2-t)/.22)**2;
        const step=sin(t*PI*4)*sin(t*PI);
        root.position.set(-s*(5.82-.16*swing),.055+.055*step*step,s*(.64+1.08*cos(t*PI)));
        if(!root.visible)return;
        if(i>=2)root.position.set(-s*3.65,.06,-s*(1.8+.5*sin(t*PI)));
        feet.position.set(root.position.x+.09,.063,root.position.z);
        root.rotation.y=i*PI-.32*(1-swing);
        root.rotation.z=-swing*.035+.03*step;
        arm.rotation.z=.19-.62*swing;
        arm.rotation.y=(i?-.65:.55)*(1-swing);
      });
      ball.position.copy(path(clock));
      pulse.position.copy(ball.position);
      pulse.material.opacity=Math.max(0,1-u*7);
      pulse.scale.setScalar(1.4+u*14);
      shadow.position.set(point.x,.07,point.z);
      for(let i=0;i<13;i++){
        stamp.position.copy(path(clock-Math.min(u,(i+1)*.013)));
        stamp.scale.setScalar(Math.min(1,u*40)*(.195-i*.013));
        stamp.updateMatrix();tail.setMatrixAt(i,stamp.matrix);
      }
      tail.instanceMatrix.needsUpdate=true;
    }
    renderer.render(scene,camera);
    if(moving&&dt>0){
      slow=dt>.025?slow+1:Math.max(0,slow-1);
      good=dt<.019?good+1:0;
      if(slow>24&&quality>.68){quality-=.16;slow=0;resize();}
      else if(good>360&&quality<1){quality=Math.min(1,quality+.16);good=0;resize();}
    }
    if(show.sceneState.active||traveling||moving||zoom!==Number(inside)||transition<1||Math.abs(aim-angle)+Math.abs(goal-tilt)>.0005)wake();
  }
  function wake(){
    if(!frame&&visible&&!document.hidden)frame=requestAnimationFrame(draw);
  }
  function resize(){
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    camera.aspect=w/h;
    camera.fov=2*Math.atan(Math.max(21.9/camera.aspect,16.1)/47)*180/PI;
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(w,h,quality*Math.min(Math.max(1.25,devicePixelRatio),1.8,Math.sqrt(1150000/(w*h))));
    wake();
  }
  function select(id:number){
    selected=id;
    if(!reduced()&&tour.state.position<.4&&!show.sceneState.launched()&&board)show.sceneState.fire();
    for(const board of boards.values())board.visible=false;
    if(!boards.has(id)){const board=arena(id);boards.set(id,board);world.add(board);}
    board=boards.get(id)!;board.visible=true;
    transition=paused||reduced()?1:0;last=0;wake();
  }
  const pause=stage.querySelector<HTMLButtonElement>('.freeze')!;
  function sync(){
    for(const button of [pause,tour.pause]){
      button.textContent=paused?'▶':'Ⅱ';
      button.setAttribute('aria-label',paused?'Play rally':'Pause rally');
    }
    wake();
  }
  tour.pause.onclick=pause.onclick=()=>{paused=!paused;last=0;sync();};
  new MutationObserver(wake).observe(stage,{attributes:true,attributeFilter:['data-player']});
  motion.onchange=()=>{paused=reduced();sync();};
  let down=0;
  canvas.onclick=e=>{
    if(Math.abs(e.clientX-down)>=6||reduced()||islands.select(e))return;
    if(tour.state.position<.3)show.sceneState.fire();
    else if(tour.state.position<2.6)document.querySelector<HTMLButtonElement>('.demo')!.click();
    else if(tour.state.position>4.6&&tour.state.position<6.55)document.querySelector<HTMLButtonElement>('.preview')!.click();
    else if(tour.state.position>10.6)document.querySelector<HTMLButtonElement>('.replay')!.click();
  };
  canvas.onpointerdown=e=>{down=e.clientX;drag=true;start=e.clientX-angle*stage.clientWidth/3;canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{
    if(!drag&&e.pointerType!=='mouse')return;
    if(drag)aim=limit((e.clientX-start)/stage.clientWidth*3,1.08);
    else{
      const rect=canvas.getBoundingClientRect();
      aim=(e.clientX-rect.left-rect.width/2)/rect.width*.42;
      goal=(e.clientY-rect.top-rect.height/2)/rect.height*3;
    }
    wake();
  };
  canvas.onpointerleave=canvas.onlostpointercapture=()=>{drag=false;aim=goal=0;wake();};
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label','3D preview. Use left and right arrow keys to rotate, Home to reset.');
  canvas.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;
    e.preventDefault();
    aim=e.key==='Home'?0:limit(aim+(e.key==='ArrowLeft'?-.18:.18),1.08);
    wake();
  };
  canvas.addEventListener('webglcontextlost',()=>{stage.classList.remove('live');visible=false;});
  canvas.addEventListener('webglcontextrestored',()=>{visible=true;stage.classList.add('live');wake();});
  document.addEventListener('visibilitychange',()=>{last=0;wake();});

  new ResizeObserver(resize).observe(stage);

  select(index);resize();sync();
  requestAnimationFrame(()=>stage.classList.add('live'));
  return select;
}
