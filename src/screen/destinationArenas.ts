import * as T from 'three';
import { GAME_CONFIG } from '../shared/config.js';
import { buildArenaCourt, createArenaKit, makeCrowd, makeStand, rndGen, type ArenaHandle, type ArenaKit, type SeatInfo } from './arenaKit.js';

type Destination = 'sakura'|'fjord'|'orbit';
const tau = Math.PI*2;
const shapes = {
  box:new T.BoxGeometry(), rock:new T.DodecahedronGeometry(.5),
  cone:new T.ConeGeometry(.5,1,9), pole:new T.CylinderGeometry(.5,.5,1,10),
  roof:new T.CylinderGeometry(.22,.5,1,4,1,false,Math.PI/4),
  lantern:new T.SphereGeometry(.5,12,9)
};
type Shape = keyof typeof shapes;

// All static scenery of the same shape and shading shares a draw call.
class Scenery {
  private buckets = new Map<string,{shape:Shape; lit:boolean; transforms:T.Matrix4[]; colors:T.Color[]}>();
  private dummy = new T.Object3D();
  add(shape:Shape,color:string,x:number,y:number,z:number,w:number,h:number,d:number,rz=0,ry=0,rx=0) {
    const lit = !color.startsWith('!');
    const key=shape+lit;
    if(!this.buckets.has(key)) this.buckets.set(key,{shape,lit,transforms:[],colors:[]});
    const batch=this.buckets.get(key)!;
    const o=this.dummy;
    o.position.set(x,y,z);
    o.rotation.set(rx,ry,rz,'YXZ');
    o.scale.set(w,h,d);
    o.updateMatrix();
    batch.transforms.push(o.matrix.clone());
    batch.colors.push(new T.Color(lit?color:color.slice(1)));
  }
  finish(group:T.Group) {
    for (const {shape,lit,transforms,colors} of this.buckets.values()) {
      const material=lit ? new T.MeshStandardMaterial({roughness:.84,flatShading:true}) : new T.MeshBasicMaterial({toneMapped:false});
      const mesh=new T.InstancedMesh(shapes[shape],material,transforms.length);
      transforms.forEach((m,i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,colors[i]!);});
      group.add(mesh);
    }
  }
}

function sky(k:ArenaKit,id:Destination,rnd:()=>number) {
  const texture=k.tex(3072,1536,(g)=>{
    const w=2048,h=1024;
    g.scale(1.5,1.5);
    const grad=g.createLinearGradient(0,0,0,h);
    const palette=id==='sakura'?['#2b3764','#85518a','#ef7f8d','#ffbb87','#ffdea4']:
      id==='fjord'?['#020721','#071039','#102359','#2c5582','#6699be']:
      ['#020418','#0a0730','#211043','#311456','#562466'];
    [0,.36,.445,.478,.504].forEach((y,i)=>grad.addColorStop(y,palette[i]!));
    g.fillStyle=grad;g.fillRect(0,0,w,h);
    if(id==='sakura'){
      // Feather the sunset into long peach and rose cloud banks.
      const haze=rndGen(143);
      for(let x=75;x<w-75;x+=128){
        const y=434+haze()*50;
        for(let i=0;i<45;i++){
          const offset=haze()*88-44;
          g.fillStyle=i<30?'#be45631c':'#ffedb334';
          g.beginPath();g.ellipse(x+offset,y+haze()*5+(i<30?0:4),8+haze()*23,1+haze()*2,-.04,0,tau);g.fill();
        }
      }
      for(let i=0;i<180;i++){
        g.fillStyle='rgba(255,221,192,.26)';
        g.beginPath();g.ellipse(rnd()*w,415+rnd()*92,12+rnd()*90,.7+rnd()*3,0,0,tau);g.fill();
      }
    } else {
      if(id==='orbit'){
        const dust=rndGen(203);
        for(let i=0;i<170;i++){
          const x=dust()*w,y=467+28*Math.sin(tau*x/w*5)+dust()*32;
          const cloud=g.createRadialGradient(x,y,0,x,y,20+dust()*48);
          cloud.addColorStop(0,i%3?'#9134df30':'#487bff44');cloud.addColorStop(1,'#7617bb00');
          g.fillStyle=cloud;g.fillRect(x-70,y-70,140,140);
        }
      }
      for(let i=0;i<5500;i++){
        g.fillStyle='rgba(230,250,255,'+(.25+rnd()*.7)+')';
        const s=.5+rnd()**6*1.8;
        g.fillRect(rnd()*w,265+rnd()*410,s,s);
      }
      if(id==='fjord'){
        g.globalCompositeOperation='screen';
        for(let x=0;x<w;x++){
          const ribbon=499+9*Math.sin(x*tau*7/w)+5*Math.cos(x*tau*17/w);
          const veil=g.createLinearGradient(0,ribbon-42,0,ribbon);
          veil.addColorStop(0,'#9549ff00');veil.addColorStop(.8,'#4afee966');veil.addColorStop(1,'#72ffad00');
          g.fillStyle=veil;g.fillRect(x,ribbon-42,1,42);
          const y=488+13*Math.sin(x*.016)+8*Math.sin(x*.042);
          const beam=g.createLinearGradient(x,y-65-rnd()*24,x,y+6);
          beam.addColorStop(0,'#9327f100');beam.addColorStop(.45,'#5c75ff55');
          beam.addColorStop(.85,'#00ffc898');beam.addColorStop(1,'#00ef8800');
          g.fillStyle=beam;g.fillRect(x,y-95,1,104);
        }
      }
    }
  });
  texture.wrapS=T.RepeatWrapping;
  return new T.Mesh(new T.SphereGeometry(300,64,40),new T.MeshBasicMaterial({map:texture,side:T.BackSide,fog:false,toneMapped:false,depthWrite:false}));
}

function mountains(s:Scenery,rnd:()=>number,snow:boolean){
  for(let layer=0;layer<2;layer++) for(let i=-8;i<=8;i++){
    const x=i*6+rnd()*3, h=3+rnd()*7+layer*3, z=-29-layer*18-rnd()*6;
    const w=10+rnd()*10;
    const col=snow?(layer?'#63799c':'#344974'):(layer?'#ab7387':'#82506b');
    s.add('cone',col,x,h/2-1,z,w,h,w);
    if(snow) s.add('cone','#d4e7ff',x,h*.82-1,z,w*.37,h*.36,w*.37);
  }
}

function shrine(s:Scenery,rnd:()=>number){
  mountains(s,rnd,false);
  // Gate and lacquered footbridge across the reflecting pool.
  for(const x of [-2.4,2.4]){
    s.add('pole','#c92f20',x,2.25,-17,.45,5,.45,-Math.sign(x)*-.04);
    s.add('pole','#28152d',x,.34,-17,.55,1.35,.55);
  }
  s.add('box','#cf3626',0,3.77,-17,6.9,.28,.44);
  s.add('box','#ff5330',0,4.76,-17,7.45,.36,.54);
  s.add('box','#251630',0,5.02,-17,7.65,.22,.76);
  s.add('box','#ffc66b',0,4.23,-16.7,.56,.86,.12);
  for(const d of [-1,1]) s.add('box','#281831',d*4.07,5.12,-17,.64,.23,.76,d*.29);
  for(let i=-16;i<=16;i++){
    const x=i*.47,y=.18-.003*i*i;
    s.add('box','#7a302e',x,y,-14,.5,.32,2);
    if(i%2===0)s.add('box','#cc3219',x,y+.55,-13.1,.12,1,.12);
    s.add('box','#fa4c25',x,y+.94,-13.1,.51,.12,.14,-.013*i);
  }
  for(let j=0;j<5;j++){
    const y=1.05+j*1.6,w=7.2-.72*j;
    s.add('box','#9d3127',-9,y,-22,w*.58,1.55,w*.52);
    s.add('roof','#251e38',-9,y+.98,-22,w*1.45,1.12,w*1.45);
    for(let n=-2;n<=2;n++)s.add('box','!#ffbd69',-9+n*w*.106,y,-21.98+w*.26,w*.07,.66,.05);
    s.add('box','#df4824',-9,y+.39,-22,w,.16,w);
  }
  s.add('cone','#432335',-9,9.7,-22,.35,2.8,.35);
  for(const d of [-1,1])for(let i=0;i<10;i++){
    const x=d*(i<3?9.2+rnd():10.5+rnd()*6),z=i<3?-6-i*3.7:3-i*2.8;
    const y=3+rnd()*1.55;
    s.add('pole','#492234',x,y/2-.4,z,.53,y+1,.56,d*.11);
    for(let b=-1;b<=1;b++){
      s.add('pole','#512239',x+b*.61,y-.6,z,.23,2.2,.23,-b*.84);
      for(let j=0;j<14;j++){
        const col=['#ffc1cd','#f17ca6','#ff9abb','#ffd5dd'][j%4]!;
        s.add('rock',col,x+b*1.48+(rnd()-.5)*2,y+.62-Math.abs(b)*.45+rnd()*1.3,z+rnd()*2-1,1.3+rnd()*1.7,1.25+rnd(),1.8,rnd(),rnd());
      }
    }
  }
  for(const d of [-1,1])for(let i=0;i<10;i++){
    const x=d*(4.3+i*.86),y=3.22+.035*(i-5)**2,z=-12.4;
    s.add('box','#362030',x,y+.4,z,.95,.045,.055,d*.07*(i-5));
    s.add('lantern','!#ff8246',x,y,z,.44,.56,.44);
    for(const u of [-1,1])s.add('pole','#48202d',x,y+u*.28,z,.24,.09,.24);
  }
}

function fjord(s:Scenery,rnd:()=>number){
  mountains(s,rnd,true);
  for(let i=0;i<130;i++){
    const x=(rnd()-.5)*62,z=-19-rnd()*11,h=1.6+rnd()*4.6;
    s.add('pole','#172940',x,0,z,.24,2,.24);
    for(let j=0;j<3;j++){
      const w=h*(.51-.09*j),y=h*(.34+j*.19);
      s.add('cone','#073847',x,y,z,w,h*.51,w);
      s.add('cone','#b4e1fd',x,y+.059*h,z,w*.81,h*.42,w*.81);
    }
  }
  for(const d of [-1,1])for(let i=0;i<14;i++){
    const x=d*(8.9+rnd()*5),z=3-i*1.5,y=rnd()*1.4;
    s.add('rock','#629aca',x,y-.7,z,2.8,2.5,3,rnd(),rnd());
    s.add('rock','#d1f6ff',x,y+.05,z,2.55,1.36,2.55);
    if(i%3===0)for(let j=0;j<5;j++)
      s.add('cone',j%2?'#71edff':'#378dc8',x+j*.33,1.1,z,.85,2+rnd()*4,.92,(rnd()-.5)*.8);
  }
  for(const x of [-8,-3,6,10]){
    const z=-17-Math.abs(x%3);
    s.add('box','#5d3031',x,.62,z,3.5,2.36,3);
    for(const d of [-1,1]){
      s.add('box','#dcf4ff',x+d*.92,2.25,z,2.68,.32,3.93,-d*.65);
      s.add('box','#231e32',x+d*.92,2,z,2.68,.24,3.87,-d*.65);
      for(let j=0;j<2;j++)s.add('box','!#ffba60',x+d*(.86+j*.37),1,z+1.51,.31,.76,.05);
    }
    s.add('box','#573545',x,1.97,z,2.16,1,3);
    s.add('box','!#ffd690',x,2.18,z+1.51,.66,.44,.05);
    s.add('box','#321e33',x,.49,z+1.51,.82,1.8,.06);
  }
}

function orbit(s:Scenery,group:T.Group,k:ArenaKit,rnd:()=>number) {
  const map=k.tex(1024,512,(g,w,h)=>{
    // Wind-sheared bands wrap seamlessly around the sphere.
    const stripes=g.createImageData(w,h);
    const bands:number[]=[];
    for(let y=0;y<h;y++){
      bands.push(Math.sin(y*.12)+.5*Math.sin(y*.47)+rnd()*.35);
    }
    for(let x=0;x<w;x++){
      const u=x*tau/w;
      for(let y=0;y<h;y++){
        const v=y+2.3*Math.sin(5*u+y*.04)+1.1*Math.sin(13*u+y*.15);
        const j=Math.floor(v),a=v-j;
        const f=(bands[j]??0)*(1-a)+(bands[j+1]??0)*a;
        const i=4*(y*w+x);
        stripes.data[i]=242+f*14;stripes.data[i+1]=148+f*57;
        stripes.data[i+2]=85+f*49;stripes.data[i+3]=255;
      }
    }
    g.putImageData(stripes,0,0);
  });
  const planet=new T.Group();
  planet.position.set(-3.3,4.1,-46);planet.rotation.z=.26;
  group.add(planet);
  planet.add(new T.Mesh(new T.SphereGeometry(7.55,56,40),new T.MeshStandardMaterial({map,fog:false,roughness:1})));
  for(const [a,b] of [[8.6,9.1],[9.25,11.4],[11.62,12.55],[12.9,13.1]] as const){
    const ring=new T.Mesh(new T.RingGeometry(a,b,96),new T.MeshBasicMaterial({color:'#ffdabb',side:T.DoubleSide,transparent:true,opacity:a===9.25?.76:.45,fog:false}));
    ring.rotation.x=1.32;planet.add(ring);
  }
  for(let i=0;i<90;i++){
    const size=.12+rnd()**4*1.5;
    s.add('rock','#6a568b',(rnd()-.5)*88,rnd()*22-8,-28-rnd()*27,size,size*.87,size*1.3,rnd(),rnd());
  }
  for(const d of [-1,1]){
    for(let i=0;i<7;i++){
      const x=d*(6.8+i*.9),y=3.4+Math.sin(i)*1.2;
      s.add('box','#19264e',x,y/2,-14,.79,y,1.65);
      s.add('box','!#52eaff',x,y*.72,-13.15,.5,.08,.08);
      s.add('box','!#dd65f7',x,y-.2,-13.15,.7,.12,.07);
    }
    for(let j=0;j<4;j++){
      const z=-12+j*4;
      s.add('box','#27345c',d*6.4,2.25,z,.48,5.25,.58,-d*.27);
      s.add('box','!#56fcff',d*6.4,2.25,z+.31,.12,5.1,.04,-d*.27);
      s.add('box','#383363',d*6.2,5.1,z,2.8,.46,.62,-d*.5);
      s.add('box','!#ec75fc',d*6.2,4.87,z,2.8,.08,.64,-d*.5);
    }
  }
  for(let i=-10;i<=10;i++){
    s.add('box','#181a33',i*.62,.22,-10.6,.56,.75,.41);
    s.add('box','!#13d5ef',i*.62,.62,-10.6,.52,.075,.42);
  }
}


export function buildDestination(id:Destination):ArenaHandle {
  const cfg=GAME_CONFIG.themes[id],k=createArenaKit(),root=new T.Group(),roof=new T.Group();
  const rnd=rndGen(id==='sakura'?52:id==='fjord'?93:149);
  const dome=sky(k,id,rnd);
  root.add(dome,roof);
  const court=buildArenaCourt(k,root,{surface:cfg.inner,border:cfg.apron,kitchen:cfg.kitchen});
  const s=new Scenery();
  const accent=id==='sakura'?'#ffae78':id==='fjord'?'#73fff3':'#64eaff';
  const board=k.tex(1024,312,()=>{});
  const boardMat=new T.MeshBasicMaterial({map:board,toneMapped:false});
  let previous='';
  const setScoreboard:NonNullable<ArenaHandle['setScoreboard']>=(a,p,b,q)=>{
    const key=[a,p,b,q].join('|');
    if(key===previous)return;
    previous=key;
    const ctx=(board.image as HTMLCanvasElement).getContext('2d');
    if(!ctx)return;
    ctx.fillStyle='#081426';ctx.fillRect(0,0,1024,312);
    ctx.textAlign='center';
    ctx.font='bold 54px sans-serif';ctx.fillStyle=accent;
    ctx.fillText(cfg.label.toUpperCase(),512,66);
    ctx.font='bold 150px sans-serif';ctx.fillStyle='#ffffff';
    ctx.fillText(p+'   –   '+q,512,217);
    ctx.font='bold 62px sans-serif';ctx.fillStyle=accent;
    ctx.fillText(a.toUpperCase(),268,291,460);ctx.fillText(b.toUpperCase(),756,291,460);
    board.needsUpdate=true;
  };
  const seats:SeatInfo[]=[];
  const end=new T.Group();
  if(id==='sakura')shrine(s,rnd);
  else if(id==='fjord')fjord(s,rnd);
  else orbit(s,end,k,rnd);
  if(id!=='orbit'){
    const sun=new T.Mesh(new T.CircleGeometry(id==='sakura'?3.3:2.25,48),
      new T.MeshBasicMaterial({color:id==='sakura'?'#fff0bc':'#dafffe',fog:false,toneMapped:false}));
    sun.position.set(id==='sakura'?8:5,7.3,-37);end.add(sun);
    for(let i=0;i<380;i++){
      s.add('box',i%3?'#ffffff':cfg.fog,(rnd()-.5)*55,-.49,-9-rnd()*24,.12+rnd()*1.5,.014,.038);
    }
  }
  // The far board sits off the centre line so it never hides a high return.
  s.add('box','#0a1427',5.25,2.13,-10.9,4.38,1.46,.22);
  for(const x of [3.45,7.05])s.add('pole','#182238',x,.79,-10.9,.19,2.1,.19);
  for(const d of [-1,1])s.add('box','!'+accent,5.25,2.13+d*.68,-10.76,4.35,.045,.04);
  const face=new T.Mesh(new T.PlaneGeometry(4.23,1.29),boardMat);
  face.position.set(5.25,2.13,-10.76);end.add(face);
  const deck=id==='orbit'?'#181e42':id==='fjord'?'#416487':'#773c43';
  s.add('box',deck,0,-.27,-5.1,12,.49,10.2);
  for(const d of [-1,1]){
    s.add('box','!'+accent,d*5.15,-.009,-4.45,.058,.012,8.9);
    s.add('box','!'+accent,d*2.57,-.015,-8.9,5.18,.012,.058);
    for(let i=0;i<12;i++) {
      const z=-.42-i*.84;
      s.add('box',i%2?deck:cfg.apron,d*5.61,-.02,z,.72,.02,.81);
      if(i%2===1){
        s.add('pole',deck,d*5.88,.45,z,.1,1,.1);
        s.add('lantern','!'+accent,d*5.88,.99,z,.19,.31,.19);
      }
    }
    s.add('box',deck,d*5.87,.82,-5,.12,.11,10);
  }
  s.finish(end);root.add(end);
  const mirrored=end.clone();mirrored.rotation.y=Math.PI;root.add(mirrored);
  if(id!=='orbit')k.box(root,120,.15,120,cfg.grass,0,-.58,0,false);
  for(const d of [-1,1])makeStand(k,root,seats,rnd,{
    cx:d*7.1,cz:0,ry:d*Math.PI/2,width:12,rows:3,step:[cfg.apron,deck],seat:cfg.kitchen,front:deck,
    banner:cfg.label.toUpperCase(),bannerBg:deck,bannerFg:accent,
  });
  const crowd=makeCrowd(k,root,seats,rnd);
  const particles=new T.BufferGeometry();
  const pts=[];
  for(let i=0;i<300;i++){
    const x=(rnd()-.5)*34;
    pts.push(x,rnd()*9,(rnd()<.5?1:-1)*(10+rnd()*12));
  }
  particles.setAttribute('position',new T.Float32BufferAttribute(pts,3));
  const flakes=new T.Points(particles,new T.PointsMaterial({color:id==='sakura'?'#ffdff0':'#bfffff',
    size:id==='sakura'?.105:.055,transparent:true,opacity:.78,depthWrite:false}));
  if(id!=='orbit') root.add(flakes);
  const sun=new T.DirectionalLight(cfg.sunColor,cfg.sunIntensity);
  sun.position.set(...cfg.sunPos);sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-10,right:10,top:12,bottom:-12,near:1,far:65});
  sun.shadow.bias=-.0005;sun.shadow.normalBias=.018;
  const fill=new T.DirectionalLight(cfg.fillColor,cfg.fillIntensity);
  fill.position.set(-4,4,-8);
  root.add(new T.HemisphereLight(cfg.hemiSky,cfg.hemiGround,cfg.hemiIntensity),sun,fill);
  return {group:root,roof,label:cfg.label,spectators:crowd.N,sky:{bg:cfg.sky,fog:[cfg.fog,cfg.fogNear,cfg.fogFar]},
    setRuleset:court.setRuleset,updateCrowd:crowd.crowd,setScoreboard,
    update(t){
      if(id!=='sakura') dome.rotation.y=t*(id==='orbit'?.002:.008);
      if(id!=='orbit'){
        flakes.position.x=Math.sin(.4*t)*.6;
        const attr=particles.getAttribute('position');
        for(let i=0;i<attr.count;i++) attr.setY(i,9-((t*(.35+.04*(i%6))+i*1.739)%9));
        attr.needsUpdate=true;
      }
    }};
}
