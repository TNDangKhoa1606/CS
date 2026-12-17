import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MechanicalCrocodile } from '../client/crocodile.js';

async function load(name: string) {
  const bytes = readFileSync(new URL('../client/public/models/' + name + '.glb', import.meta.url));
  expect(bytes.subarray(0, 4).toString()).toBe('glTF');
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  return { scene, size: bytes.length };
}

vi.mock('../client/textures.js', () => ({
  surface: () => new THREE.MeshStandardMaterial(),
}));
vi.mock('../client/models.js', async (original) => ({
  ...(await original<typeof import('../client/models.js')>()),
  model: async (name: string) => (await load(name)).scene,
}));

it.each([
  ['crocodile_head', 4, 25000, 35000, ['upper', 'lower']],
  [
    'mannequin',
    3,
    15000,
    20000,
    [
      'head',
      'chest',
      'pelvis',
      ...['R', 'L'].flatMap((s) => ['Arm', 'Fore', 'Thigh', 'Shin'].map((part) => s + part)),
    ],
  ],
  ['middle_finger_hand', 2, 10000, 15000, ['palm', 'middle0', 'middle1', 'middle2', 'thumb0']],
] as const)('loads %s locally with the required pivots and budget', async (name, mb, min, max, parts) => {
  const { scene, size } = await load(name);
  expect(size).toBeLessThan(mb * 1e6);
  let triangles = 0;
  scene.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    expect(m.geometry.attributes.uv).toBeDefined();
    triangles += m.geometry.index.count / 3;
  });
  expect(triangles).toBeGreaterThanOrEqual(min);
  expect(triangles).toBeLessThanOrEqual(max);
  for (const part of parts) expect(scene.getObjectByName(part)).toBeInstanceOf(THREE.Mesh);
});

it('moves the scanned upper jaw and its teeth independently through twitch, bite and reset', async () => {
  const trap = new MechanicalCrocodile();
  await vi.waitFor(() => expect(trap.root.getObjectByName('upper')).toBeDefined());
  const upper = trap.root.getObjectByName('upper')!.parent!;
  const lower = trap.root.getObjectByName('lower')!.parent!;
  expect(trap.toothMeshes.filter((m) => m.parent === upper)).toHaveLength(8);
  expect(trap.toothMeshes.filter((m) => m.parent === lower)).toHaveLength(8);
  trap.update(0.01);
  expect(upper.rotation.x).toBeCloseTo(-0.63, 1);
  trap.triggerFakeoutTwitch();
  trap.update(0.07);
  expect(upper.rotation.x).toBeGreaterThan(-0.55);
  trap.update(0.1);
  expect(upper.rotation.x).toBeCloseTo(-0.63);
  trap.triggerTrapBite();
  trap.update(0.06);
  expect(upper.rotation.x).toBeCloseTo(0.03);
  expect(lower.rotation.x).toBe(0);
  trap.triggerCrankOpen();
  trap.update(0.7);
  expect(upper.rotation.x).toBeCloseTo(-0.63);
});
