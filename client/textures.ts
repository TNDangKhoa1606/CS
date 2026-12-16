import * as THREE from 'three';

function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function toRepeatTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Scratched dark weathered oak tabletop & chair PBR maps (albedo, bump, roughness).
 */
export function createDarkWoodTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512, 512);
  const [roughCanvas, rCtx] = createCanvas(512, 512);

  ctx.fillStyle = '#2d1c12';
  ctx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, 512, 512);

  // Rich oak wood grain planks
  for (let y = 0; y < 512; y++) {
    const wave = Math.sin(y * 0.085) * 10 + Math.sin(y * 0.29) * 5;
    const base = 36 + Math.floor(wave + (Math.random() - 0.5) * 10);
    ctx.fillStyle = `rgb(${base + 18}, ${base + 4}, ${Math.max(8, base - 7)})`;
    ctx.fillRect(0, y, 512, 1);

    const rv = 175 + Math.floor(wave * 1.4 + (Math.random() - 0.5) * 18);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y, 512, 1);
  }

  // Plank join seams
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  rCtx.fillStyle = '#ffffff';
  for (let i = 1; i < 6; i++) {
    ctx.fillRect(0, i * 85, 512, 3);
    rCtx.fillRect(0, i * 85, 512, 3);
  }

  // Deep scratches & knife gouges across the tabletop
  for (let i = 0; i < 65; i++) {
    ctx.strokeStyle = `rgba(145, 112, 82, ${0.12 + Math.random() * 0.18})`;
    ctx.lineWidth = 1 + Math.random() * 1.6;
    ctx.beginPath();
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const dx = (Math.random() - 0.5) * 110;
    const dy = (Math.random() - 0.5) * 40;
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();

    rCtx.strokeStyle = '#909090';
    rCtx.lineWidth = 1.5;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + dx, y + dy);
    rCtx.stroke();
  }

  // Dark damp/dried-blood grime rings (glossy low-roughness spots)
  for (let i = 0; i < 8; i++) {
    const cx = Math.random() * 512;
    const cy = Math.random() * 512;
    const rad = 35 + Math.random() * 55;
    const g = ctx.createRadialGradient(cx, cy, 6, cx, cy, rad);
    g.addColorStop(0, 'rgba(20, 7, 5, 0.45)');
    g.addColorStop(1, 'rgba(20, 7, 5, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);

    const rg = rCtx.createRadialGradient(cx, cy, 6, cx, cy, rad);
    rg.addColorStop(0, 'rgba(95, 95, 95, 0.7)');
    rg.addColorStop(1, 'rgba(200, 200, 200, 0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(0, 0, 512, 512);
  }

  return {
    map: toRepeatTexture(canvas, 2, 2, true),
    bumpMap: toRepeatTexture(canvas, 2, 2, false),
    roughnessMap: toRepeatTexture(roughCanvas, 2, 2, false),
  };
}

/**
 * Warm aged artist-mannequin birch wood grain PBR maps.
 */
export function createMannequinWoodTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#c49a6c';
  ctx.fillRect(0, 0, 256, 256);

  for (let x = 0; x < 256; x++) {
    const v = Math.sin(x * 0.16) * 11 + Math.sin(x * 0.52) * 5;
    const r = Math.min(255, Math.max(0, 194 + v + (Math.random() - 0.5) * 10));
    const g = Math.min(255, Math.max(0, 152 + v * 0.82 + (Math.random() - 0.5) * 8));
    const b = Math.min(255, Math.max(0, 106 + v * 0.65 + (Math.random() - 0.5) * 6));
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(x, 0, 1, 256);
  }

  // Fine horizontal lathe turning lines & subtle dark wood knots
  ctx.fillStyle = 'rgba(60, 38, 20, 0.08)';
  for (let y = 0; y < 256; y += 6) {
    ctx.fillRect(0, y, 256, 1);
  }

  for (let i = 0; i < 36; i++) {
    ctx.fillStyle = `rgba(42, 25, 12, ${0.06 + Math.random() * 0.11})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 4 + Math.random() * 24);
  }

  return {
    map: toRepeatTexture(canvas, 1, 1, true),
    bumpMap: toRepeatTexture(canvas, 1, 1, false),
  };
}

/**
 * Gritty damp basement concrete/brick walls with water seepage stains.
 */
export function createBasementWallTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#181614';
  ctx.fillRect(0, 0, 512, 512);

  const brickH = 32;
  const brickW = 64;
  for (let row = 0; row < 512 / brickH; row++) {
    const offset = (row % 2) * (brickW / 2);
    for (let col = -1; col < 512 / brickW + 1; col++) {
      const bx = col * brickW + offset;
      const by = row * brickH;
      const tone = 30 + Math.floor(Math.random() * 20);
      const redTint = Math.floor(Math.random() * 12);
      ctx.fillStyle = `rgb(${tone + redTint}, ${tone + 1}, ${tone - 2})`;
      ctx.fillRect(bx + 2, by + 2, brickW - 4, brickH - 4);
    }
  }

  // Damp seepage streaks running down the brick
  for (let i = 0; i < 48; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 220;
    const h = 90 + Math.random() * 260;
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, 'rgba(10, 14, 10, 0.5)');
    grad.addColorStop(1, 'rgba(10, 14, 10, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, 5 + Math.random() * 16, h);
  }

  // Plaster/grime noise
  for (let i = 0; i < 2600; i++) {
    const v = Math.random() > 0.5 ? 72 : 8;
    ctx.fillStyle = `rgba(${v},${v},${v},0.16)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  return {
    map: toRepeatTexture(canvas, 3, 2, true),
    bumpMap: toRepeatTexture(canvas, 3, 2, false),
  };
}

/**
 * Cracked damp basement concrete floor.
 */
export function createConcreteFloorTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(512, 512);
  ctx.fillStyle = '#1b1a18';
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 5000; i++) {
    const shade = 16 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgba(${shade}, ${shade}, ${shade - 1}, 0.35)`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    let x = Math.random() * 512;
    let y = Math.random() * 512;
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += (Math.random() - 0.5) * 48;
      y += (Math.random() - 0.5) * 48;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  return toRepeatTexture(canvas, 4, 4, true);
}

/**
 * Rusted iron / oxidized mechanical metal texture.
 */
export function createRustyMetalTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#3c3430';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 280; i++) {
    const r = 82 + Math.floor(Math.random() * 72);
    const g = 38 + Math.floor(Math.random() * 34);
    const b = 18 + Math.floor(Math.random() * 18);
    ctx.fillStyle = `rgba(${r},${g},${b},${0.14 + Math.random() * 0.28})`;
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 20, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 1100; i++) {
    ctx.fillStyle = `rgba(18,16,15,${0.2 + Math.random() * 0.25})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  return toRepeatTexture(canvas, 2, 2, true);
}

/**
 * Weathered mossy dark-green painted wood/metal crocodile scale texture.
 */
export function createCrocodileScaleTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(256, 256);
  ctx.fillStyle = '#2b4027';
  ctx.fillRect(0, 0, 256, 256);

  const cell = 16;
  for (let y = 0; y < 256; y += cell) {
    for (let x = 0; x < 256; x += cell) {
      const offset = ((y / cell) % 2) * (cell / 2);
      const g = 68 + Math.floor(Math.random() * 30);
      const r = 36 + Math.floor(Math.random() * 18);
      const b = 26 + Math.floor(Math.random() * 14);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.roundRect(x + offset + 1, y + 1, cell - 2, cell - 2, 4);
      ctx.fill();
      ctx.strokeStyle = 'rgba(8, 12, 8, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  // Chipped paint & metallic scratches
  for (let i = 0; i < 55; i++) {
    ctx.fillStyle = `rgba(120, 108, 86, ${0.12 + Math.random() * 0.18})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 6 + Math.random() * 16, 2 + Math.random() * 5);
  }

  return {
    map: toRepeatTexture(canvas, 2, 2, true),
    bumpMap: toRepeatTexture(canvas, 2, 2, false),
  };
}

/**
 * Soft warm radial halo sprite texture for the hanging tungsten lightbulb.
 */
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
