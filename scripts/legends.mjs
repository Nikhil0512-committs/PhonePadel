// Build the three original players on the existing joint layout. One vertex-colored
// mesh per pivot, including the paddle, keeps cost independent of costume detail.
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {mergeGeometries,mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {readFileSync,writeFileSync} from 'node:fs';

globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend();}
};
const src=readFileSync('public/models/kai.glb');
const layout=JSON.parse(src.subarray(20,20+src.readUInt32LE(12))).nodes;
const kits=[
  ['zane','#aa583d','#102b53','#09dcf8','#bbff47','#142149'],
  ['aria','#e79973','#5b2376','#ff508f','#ffe69f','#351947'],
  ['rex','#703c2a','#372535','#ed4321','#ffc638','#261822'],
];
for(const [id,skin,base,bright,trim,hair] of kits){
  const aria=id==='aria',rex=id==='rex',zane=id==='zane';
  const white='#f8f8ee',ink='#151328',silver='#b0c8e0';
  const joints={};
  function skeleton(index){
    const node=layout[index],key=node.name.replace(/^kai_sunstrike_?/,'');
    const o=joints[key]=new T.Group();
    o.name=key?id+'_'+key:id;
    if(node.translation)o.position.fromArray(node.translation);
    if(node.rotation)o.quaternion.fromArray(node.rotation);
    for(const child of node.children??[])if(layout[child].mesh==null)o.add(skeleton(child));
    return o;
  }
  const hero=skeleton(layout.findIndex(n=>n.extras?.asset_role==='player'));
  hero.userData={asset_role:'player',front:'glTF +Z'};
  const batches=new Map();
  const material=new T.MeshStandardMaterial({roughness:.68});
  const jersey=material.clone();jersey.name='Jersey_'+id;
  function add(j,shape,color,x,y,z,w,h,d,roll=0,pitch=0,yaw=0){
    let geo=shape==='box'?new T.BoxGeometry():shape==='round'?new RoundedBoxGeometry(w,h,d,1,.028):
      shape==='spike'?new T.ConeGeometry(.5,1,8):new T.SphereGeometry(.5,12,8);
    if(geo.index)geo=geo.toNonIndexed();
    geo.deleteAttribute('uv');
    if(shape!=='round')geo.scale(w,h,d);
    geo.rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(x,y,z);
    const count=geo.attributes.position.count,c=new T.Color(color),colors=new Float32Array(count*3);
    for(let i=0;i<count;i++)c.toArray(colors,i*3);
    geo.setAttribute('color',new T.BufferAttribute(colors,3));
    if(!batches.has(j))batches.set(j,[]);
    batches.get(j).push(geo);
  }
  const head=(...args)=>add('Head',...args), body=(...args)=>add('Spine',...args);
  const breadth=rex?.49:aria?.378:.414;
  body('round',base,0,.155,0,breadth,.404,.262);
  body('round',bright,0,.323,0,breadth+.02,.108,.28);
  body('round',trim,0,.366,0,.236,.051,.21);
  body('ball',skin,0,.407,0,.174,.2,.17);
  add('Hips','round',base,0,.005,0,.39,.194,.255);
  add('Hips','round',trim,0,.064,0,.402,.046,.266);
  // Team crests are readable from both ends of the court.
  for(const side of [-1,1]){
    if(rex){
      for(const d of [-1,1]) body('box',bright,d*.143,.147,side*.135,.057,.259,.014,-d*.23);
      body('box',trim,0,.113,side*.14,.04,.118,.013);
    }else if(aria){
      for(const d of [-1,1])body('box',bright,d*.075,.153,side*.135,.075,.29,.014,d*.64);
    }else for(const sign of [-1,1]){
      body('box',bright,sign*.095,.195,side*.135,.218,.062,.012,sign*.49);
      body('box',trim,sign*.094,.119,side*.135,.202,.017,.013,sign*.49);
    }
    body('box',aria?white:trim,0,.233,side*.145,.074,.074,.014,Math.PI/4);
    body('box',base,0,.233,side*.154,.038,.038,.012,Math.PI/4);
  }
  for(const sign of [-1,1]){
    const suffix=sign===1?'_R':'_L';
    const arm='Shoulder'+suffix,fore='Elbow'+suffix,leg='Knee'+suffix;
    const size=rex?.184:.144;
    add(arm,'ball',skin,0,-.16,0,size,.345,size);
    add(arm,'ball',bright,0,-.05,0,size+.045,.246,size+.045);
    add(arm,'round',base,0,-.122,0,size+.021,.069,size+.021);
    add(fore,'ball',skin,0,-.108,0,size*.88,.306,size*.9);
    add(fore,'round',rex?ink:bright,0,-.158,0,.145,.104,.147);
    add(fore,'round',trim,0,-.183,0,.15,.03,.153);
    add(fore,'ball',skin,0,-.263,.014,.158,.174,.169);
    add('Hip'+suffix,'round',base,0,-.126,0,.188,.319,.211);
    add('Hip'+suffix,'round',bright,0,-.249,0,.193,.075,.215);
    add(leg,'round',skin,0,-.12,0,.135,.306,.152);
    add(leg,'round',white,0,-.254,0,.14,.18,.157);
    add(leg,'round',bright,0,-.201,0,.147,.035,.161);
    add(leg,'round',base,0,-.369,.047,.185,.157,.326);
    add(leg,'round',bright,0,-.402,.055,.19,.082,.337);
    add(leg,'round',white,0,-.446,.056,.195,.045,.343);
    add(leg,'box',trim,sign*.094,-.365,.048,.013,.036,.167,0,-.35);
  }
  // Face, expressions and ears.
  head('ball',skin,0,.064,0,.416,.468,.392);
  for(const d of [-1,1]){
    head('ball',skin,d*.197,.044,.005,.089,.133,.086);
    head('ball',white,d*.076,.073,.176,.079,.086,.041);
    head('ball',ink,d*.073,.07,.195,.049,.063,.022);
    head('ball',white,d*.073-.008,.084,.207,.014,.015,.009);
    head('ball',hair,d*.079,.133,.178,.103,.027,.028,d*(rex?.29:.105));
    if(aria)head('box',trim,d*.212,-.021,.043,.041,.041,.035,.785);
  }
  head('ball',skin,0,.026,.194,.053,.052,.044);
  head('ball',ink,0,-.038,.174,.101,.03,.018);
  if(!rex)head('ball',white,0,-.034,.18,.084,.019,.013);
  if(zane){
    // Swept ice crest, racing headphones and a citrus headband.
    head('ball',hair,0,.198,-.033,.46,.292,.425);
    for(let i=-2;i<=2;i++){
      head('spike',i%2?bright:'#afffff',i*.074,.32-.025*Math.abs(i),-.04,.192,.365,.251,-i*.18,-.6);
    }
    head('round',trim,0,.182,0,.443,.051,.398);
    for(const sign of [-1,1]){
      head('ball',base,.217*sign,.074,0,.113,.191,.169);
      head('ball',bright,.247*sign,.077,0,.077,.124,.12);
    }
  }else if(aria){
    // Twin buns, curved fringe and gold hairpins.
    head('ball',hair,0,.145,-.079,.503,.421,.421);
    for(const sign of [-1,1]){
      head('ball',bright,sign*.152,.246,-.057,.174,.171,.19);
      head('ball',hair,sign*.212,.309,-.105,.231,.227,.238);
      head('ball',base,sign*.21,.338,-.061,.201,.156,.174);
      head('ball',hair,sign*.178,.127,.09,.1,.274,.134,sign*.22);
      head('box',trim,sign*.188,.202,.153,.032,.1,.025,-sign*.55);
    }
    head('ball',hair,-.028,.227,.117,.34,.143,.182,.29);
    head('box',trim,0,.214,.215,.053,.053,.014,.785);
  }else{
    // Ember mohawk and cropped beard.
    head('ball',hair,0,.175,-.051,.443,.271,.393);
    for(let i=-2;i<=2;i++)head('spike',i%2?bright:trim,0,.319-.03*Math.abs(i),i*.059,.157,.218,.174,0,i*.19);
    for(const d of [-1,1])head('spike',bright,d*.073,.297,.021,.13,.187,.152,-d*.49);
    head('ball',hair,0,-.073,.036,.366,.221,.285);
    head('ball',skin,0,-.015,.116,.222,.139,.14);
    for(const sign of [-1,1])head('box',trim,sign*.119,.011,.157,.051,.017,.026,sign*.18);
  }
  const bat=(...args)=>add('PaddleSocket',...args);
  bat('round',ink,0,-.071,0,.043,.22,.048);
  bat('round',trim,0,-.252,0,.205,.242,.041);
  bat('round',base,0,-.252,0,.181,.221,.05);
  for(const d of [-1,1])bat('box',bright,0,-.248,d*.026,.086,.086,.006,.785);
  for(const [joint,parts] of batches){
    const mesh=new T.Mesh(mergeVertices(mergeGeometries(parts)),joint==='Spine'?jersey:material);
    mesh.name=id+'_'+joint+'_mesh';
    joints[joint].add(mesh);
  }
  const glb=await new GLTFExporter().parseAsync(hero,{binary:true});
  writeFileSync('public/models/'+id+'.glb',new Uint8Array(glb));
  console.log(id,glb.byteLength,batches.size);
}
