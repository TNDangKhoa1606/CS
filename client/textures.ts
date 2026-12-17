import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

const loader = new THREE.TextureLoader();
export function surface(name: string, color = 0xffffff, u = 1, v = 1, metalness = 0) {
  const mapFor = (file: string) => {
    const tex = loader.load('/textures/' + name + '/' + file + '.jpg');
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(u, v);
    tex.anisotropy = 4;
    return tex;
  };
  const map = mapFor('Diffuse');
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    color,
    normalMap: mapFor('nor_gl'),
    roughnessMap: mapFor('Rough'),
    roughness: metalness ? 0.65 : 0.95,
    metalness,
  });
}

export function createBulbHaloTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255, 240, 195, 0.92)');
  grad.addColorStop(0.25, 'rgba(255, 198, 112, 0.45)');
  grad.addColorStop(0.6, 'rgba(220, 125, 45, 0.12)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft circular dust mote sprite texture (avoids square PointsMaterial artifacts).
 */
export function createDustParticleTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(64, 64);
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255, 236, 200, 0.95)');
  grad.addColorStop(0.45, 'rgba(255, 215, 155, 0.45)');
  grad.addColorStop(1, 'rgba(255, 215, 155, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
