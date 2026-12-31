import * as T from 'three';
const {sin,cos}=Math;

// Tiny instanced dioramas surround the playable court. Only the selected
// world needs a full board. Use enlarged invisible hit areas for touch.
export function createOrbits(camera:T.Camera,canvas:HTMLCanvasElement){
  const orbit=new T.Group();
  camera.add(orbit);orbit.position.z=-10;
  const rock=new T.DodecahedronGeometry(.57);
  const cube=new T.BoxGeometry();
  const material=new T.MeshBasicMaterial();
  const colors=[0xff48b2,0xffba60,0xff5532,0xff94e0,0x76faff,0xa992ff,0x48ffbf,0xff874b,0xcfff47];
  const stamp=new T.Object3D();
  const hit=new T.SphereGeometry(.72,8,6);
  const pick=new T.MeshBasicMaterial({visible:false});
  const targets=colors.map((color,id)=>{
    const island=new T.Mesh(hit,pick);
    island.userData.id=id;orbit.add(island);
    const pieces=new T.InstancedMesh(cube,material,32);
    const rocks=new T.InstancedMesh(rock,material,10);
    island.add(pieces,rocks);
    function part(mesh:T.InstancedMesh,c:number,x:number,y:number,z:number,w:number,h:number,d:number){
      stamp.position.set(x,y,z);stamp.scale.set(w,h,d);stamp.updateMatrix();
      mesh.setMatrixAt(mesh.count,stamp.matrix);mesh.setColorAt(mesh.count++,new T.Color(c));
    }
    pieces.count=rocks.count=0;
    part(rocks,0x373174,0,-.17,0,1.47,.65,.87);
    part(pieces,color,0,-.07,0,1.42,.1,.84);
    part(pieces,0x25448a,0,0,0,1.42,.06,.84);
    for(const s of [-1,1]){
      part(pieces,0xcdecff,0,.04,s*.32,1.2,.02,.025);
      part(pieces,0xcdecff,s*.59,.04,0,.02,.02,.63);
    }
    part(pieces,0xffffff,0,.12,0,.02,.035,.77);
    for(let j=-2;j<=2;j++){
      const h=.17+.26*Math.abs(sin(j*7+id*8));
      part(pieces,0x453976,j*.26,h/2,-.36,.17,h,.16);
      part(id===0||id===7||id===8?pieces:rocks,color,j*.26,h,-.36,.22,id===4?.38:.14,.24);
    }
    return island;
  });
  const ray=new T.Raycaster(),mouse=new T.Vector2();
  function select(e:MouseEvent){
    if(!orbit.visible)return false;
    const rect=canvas.getBoundingClientRect();
    mouse.set((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height);
    ray.setFromCamera(mouse,camera);
    const found=ray.intersectObjects(targets.filter(o=>o.visible),false)[0];
    if(!found)return false;
    document.querySelector<HTMLButtonElement>('[data-world="'+found.object.userData.id+'"]')!.click();
    return true;
  }
  function update(p:number,clock:number,current:number){
    const strength=T.MathUtils.smoothstep(p,6.55,7)*(1-T.MathUtils.smoothstep(p,8,8.55));
    orbit.visible=strength>.01;
    if(orbit.visible){
      let k=0;
      for(const target of targets){
        target.visible=target.userData.id!==current;
        if(!target.visible)continue;
        const a=k++*Math.PI/4+.08*sin(clock*.5);
        target.position.set(3.16*cos(a),2.06*sin(a)+.08*cos(clock+a*2),.4);
        target.rotation.set(.41,.45+.23*cos(clock*.6+a),0);
        target.scale.setScalar(strength*.76);
      }
    }
    return strength;
  }
  return {select,update};
}
