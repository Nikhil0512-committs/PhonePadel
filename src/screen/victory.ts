import * as THREE from 'three';
import { mastery } from '../shared/progression.js';
import type { AvatarRig } from './courtScene.js';

// A result-only camera and pose. Never change physics, gear or the live camera.
export class Victory {
  private start=performance.now();
  private camera=new THREE.PerspectiveCamera(43,1,.1,650);
  private caption=document.createElement('div');
  private materials=new Map<THREE.Mesh,THREE.Material|THREE.Material[]>();
  private reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  private tier:number;
  private blade=new THREE.MeshStandardMaterial({color:'#ffb727',metalness:.48,roughness:.3,emissive:0x482400});
  private shirt=new THREE.MeshStandardMaterial({color:'#6244ed',roughness:.65,emissive:0x180742});

  constructor(private rig:AvatarRig,wins:number,name:string) {
    const rank=mastery(wins);
    this.tier=rank.tier;
    this.caption.className='victory-caption';
    this.caption.textContent=name+'  ·  '+rank.title;
    document.body.append(this.caption);
    document.body.classList.add('victory-show');
    const dress=(node:THREE.Object3D,material:THREE.Material)=>{
      if(!(node instanceof THREE.Mesh))return;
      this.materials.set(node,node.material);
      node.material=material;
    };
    if(rank.tier>=2){
      if(rig.articulated) rig.root.traverse(node=>{
        if(node instanceof THREE.Mesh && node.material?.name?.startsWith('Jersey_')) dress(node,this.shirt);
      });
      else rig.body.children.forEach(node=>dress(node,this.shirt));
    }
    if(rank.tier>=1 && rig.paddleGroup!==rig.rightArm)
      rig.paddleGroup.traverse(node=>dress(node,this.blade));
  }

  dispose(){
    for(const [mesh,material] of this.materials)mesh.material=material;
    this.shirt.dispose();
    this.blade.dispose();
    this.caption.remove();
    document.body.classList.remove('victory-show');
  }

  render(renderer:THREE.WebGLRenderer,scene:THREE.Scene,aspect:number,hidden:THREE.Object3D[]){
    const t=(performance.now()-this.start)/1000;
    if(t>2.75)return false;
    const {root,rightArm,leftArm,facingZ}=this.rig;
    const side=-facingZ;
    const visible=hidden.map(obj=>obj.visible);
    const pos=root.position.clone(),rot=root.quaternion.clone();
    const poses=new Map<THREE.Object3D,THREE.Quaternion>();
    const pose=(joint:THREE.Object3D|undefined,x:number,z:number)=>{
      if(!joint)return;
      poses.set(joint,joint.quaternion.clone());
      joint.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(x,0,z,'ZXY')),lift);
    };
    const ease=(x:number)=>{const u=Math.min(1,Math.max(0,x));return u*u*(3-2*u);};
    const lift=this.reduced?1:ease(t/.4)*(1-ease((t-2.25)/.5));
    const spin=this.tier===3&&!this.reduced?ease((t-.45)/1.1):0;
    const air=this.tier>=2&&!this.reduced?Math.max(0,1-((t-.79)/.29)**2):0;
    try {
      hidden.forEach(obj=>obj.visible=false);
      root.position.set(0,air*.41,side*4.7);
      root.rotation.y=Math.PI+spin*Math.PI*2;
      const art=this.rig.articulated;
      const both=this.tier>=2, southpaw=this.rig.hand==='left';
      if(art){
        pose(rightArm,-.22,both||!southpaw?2.55:1.12);
        pose(leftArm??undefined,-.22,both||southpaw?-2.55:-1.12);
        pose(art.joints.Elbow_R,-.24,0);
        pose(art.joints.Elbow_L,-.24,0);
        pose(art.paddleSocket??undefined,0,0);
      }else{
        poses.set(rightArm,rightArm.quaternion.clone());
        rightArm.rotateX(-2.3*lift);
        if(leftArm){
          poses.set(leftArm,leftArm.quaternion.clone());
          leftArm.rotateX(-(both?2.2:1.05)*lift);
        }
      }
      if(this.camera.aspect!==aspect){this.camera.aspect=aspect;this.camera.updateProjectionMatrix();}
      this.camera.position.set(this.reduced?0:side*(.75-.55*t),1.32,side*(4.7+Math.max(4,2.6/aspect)));
      this.camera.lookAt(0,1.17,side*4.7);
      renderer.render(scene,this.camera);
    } finally {
      root.position.copy(pos);root.quaternion.copy(rot);
      for(const [joint,rotation] of poses)joint.quaternion.copy(rotation);
      hidden.forEach((obj,i)=>obj.visible=visible[i]!);
    }
    return true;
  }
}
