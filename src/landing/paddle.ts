import * as T from 'three';

// One baked face map for both sides. The bevels catch the live court lighting.
export function signaturePaddle(){
  const group=new T.Group();
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=1024;
  const c=canvas.getContext('2d')!;
  const fade=c.createLinearGradient(0,0,680,1000);
  fade.addColorStop(0,'#394560');fade.addColorStop(.46,'#141930');fade.addColorStop(1,'#06091b');
  c.fillStyle=fade;c.fillRect(0,0,768,1024);
  const tile=document.createElement('canvas');tile.width=tile.height=16;
  const weave=tile.getContext('2d')!;
  weave.fillStyle='#a1c2ff26';weave.fillRect(0,0,7,8);weave.fillRect(8,8,7,8);
  c.save();c.rotate(.75);c.fillStyle=c.createPattern(tile,'repeat')!;c.fillRect(-1200,-1200,2400,2400);c.restore();
  c.save();c.transform(1,-.44,0,1,0,300);
  for(let i=0;i<19;i++){
    c.fillStyle=i===15?'#daeaff':'#6261ff';
    c.fillRect(0,364+i*15,768,1+i*.56);
  }
  c.restore();
  c.fillStyle='#ccff31';
  c.save();c.transform(1,0,-.29,1,261,232);
  c.beginPath();c.moveTo(0,0);c.lineTo(261,0);c.bezierCurveTo(483,0,475,313,254,313);
  c.lineTo(140,313);c.lineTo(140,442);c.lineTo(0,442);c.lineTo(0,204);c.lineTo(223,204);
  c.bezierCurveTo(294,204,294,115,223,115);c.lineTo(0,115);c.fill();
  c.fillRect(-89,143,290,32);c.restore();
  c.textAlign='center';c.fillStyle='#fafcff';c.font='italic 1000 53px Arial';c.fillText('PhonePadel',384,159);
  c.font='bold 25px monospace';c.fillText('M O T I O N   /   0 1',384,843);
  c.fillStyle='#caff37';c.fillRect(335,868,98,6);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const outline=new T.Shape();
  outline.moveTo(0,2.58);
  outline.bezierCurveTo(1.27,2.58,1.46,2.5,1.46,1.74);
  outline.lineTo(1.39,.03);
  outline.bezierCurveTo(1.36,-.74,.36,-.78,.28,-1.37);
  outline.lineTo(-.28,-1.37);
  outline.bezierCurveTo(-.36,-.78,-1.36,-.74,-1.39,.03);
  outline.lineTo(-1.46,1.74);
  outline.bezierCurveTo(-1.46,2.5,-1.27,2.58,0,2.58);
  const shell=new T.ExtrudeGeometry(outline,{depth:.18,bevelThickness:.055,bevelSize:.055,bevelSegments:4,curveSegments:20});
  shell.translate(0,0,-.09);
  const guard=new T.Mesh(shell,new T.MeshStandardMaterial({color:0x263150,roughness:.25}));
  group.add(guard);
  const seam=new T.Mesh(shell,new T.MeshStandardMaterial({color:0xbbff28}));
  seam.scale.set(1.004,1.004,.19);group.add(seam);
  const face=new T.ShapeGeometry(outline,20),uv=face.attributes.uv!;
  for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/2.92+.5,(uv.getY(i)+1.37)/3.95);
  const surface=new T.MeshStandardMaterial({map,roughness:.52,emissiveMap:map,emissive:0x666666});
  for(const side of [1,-1]){
    const panel=new T.Mesh(face,surface);
    panel.position.z=side*.148;panel.rotation.y=side===1?0:Math.PI;group.add(panel);
  }
  function band(y:number,r:number,h:number,color:number){
    const part=new T.Mesh(new T.CylinderGeometry(r,r+.007,h,32),new T.MeshStandardMaterial({color,roughness:.48}));
    part.position.y=y;group.add(part);
  }
  band(-2,.235,1.8,0x9ba7bb);
  const wrap=new T.InstancedMesh(new T.CylinderGeometry(.25,.259,.142,32),new T.MeshStandardMaterial({color:0xfafaff}),11);
  for(let i=0;i<11;i++)wrap.setMatrixAt(i,new T.Matrix4().makeRotationZ(-.23).setPosition(0,-1.33-i*.15,0));
  group.add(wrap);
  band(-1.2,.292,.24,0x12162a);band(-1.24,.299,.05,0xcaff30);
  band(-2.96,.285,.15,0x151935);band(-3.04,.29,.055,0xcaff30);
  return group;
}
