import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The original characters have many separate solid-color details attached to
// each joint. Keep every pivot (including the paddle) independently animatable.
export function batchAvatarParts(model: THREE.Group): void {
  for (const joint of ['body','head','armL','armR','legL','legR','paddle']) {
    const parent = model.getObjectByName(joint);
    if (!parent) continue;
    const details = parent.children.filter((obj): obj is THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial> =>
      obj instanceof THREE.Mesh && /^mesh_\d+$/.test(obj.name) && !obj.children.length && !(obj instanceof THREE.SkinnedMesh) &&
      !obj.morphTargetInfluences && obj.material instanceof THREE.MeshStandardMaterial &&
      obj.material.side===THREE.FrontSide && !obj.material.transparent && !obj.material.map && !obj.material.vertexColors);
    if (details.length < 2) continue;
    const first = details[0]!.material;
    if (!details.every(({material:m}) => m.roughness===first.roughness && m.metalness===first.metalness &&
      m.side===first.side && m.emissive.equals(first.emissive))) continue;
    const pieces = details.map(mesh => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrix);
      const vertexCount = geometry.getAttribute('position').count;
      if (!geometry.index) geometry.setIndex(Array.from({length:vertexCount},(_,i)=>i));
      const colors = new Float32Array(vertexCount*3);
      for (let n=0;n<colors.length;n+=3) mesh.material.color.toArray(colors,n);
      geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
      return geometry;
    });
    const merged = mergeGeometries(pieces);
    if (!merged) continue;
    const material = first.clone();
    material.color.set(0xffffff);
    material.vertexColors = true;
    parent.remove(...details);
    parent.add(new THREE.Mesh(merged,material));
  }
}
