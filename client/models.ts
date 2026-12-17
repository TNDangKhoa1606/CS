import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
export async function model(name: string) {
  return (await loader.loadAsync('/models/' + name + '.glb')).scene;
}

// Only batch rigid meshes in the same coordinate system. Moving pivots stay independent.
export function batch(parent: THREE.Object3D, material: THREE.Material, recursive = false) {
  const meshes: THREE.Mesh[] = [];
  const collect = (m: THREE.Object3D) => {
    if (m instanceof THREE.Mesh && m.material === material) meshes.push(m);
  };
  if (recursive) parent.traverse(collect);
  else parent.children.forEach(collect);
  if (meshes.length < 2) return;
  parent.updateWorldMatrix(true, true);
  const inv = parent.matrixWorld.clone().invert();
  const parts = meshes.map((m) => {
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    return g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
  });
  const combined = new THREE.Mesh(mergeGeometries(parts), material);
  combined.castShadow = meshes.some((m) => m.castShadow);
  combined.receiveShadow = meshes.some((m) => m.receiveShadow);
  meshes.forEach((m) => m.removeFromParent());
  parent.add(combined);
}
