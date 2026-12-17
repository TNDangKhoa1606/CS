import { model, batch } from './models.js';
import * as THREE from 'three';
import { TOOTH_SPECS, type DecoyStyle } from '../shared/teeth.js';
import { seatAngle, type ToothPublicState } from '../shared/types.js';
import { TABLE_HEIGHT } from './scene.js';
import { surface } from './textures.js';

interface ToothMeshEntry {
  id: number;
  jaw: 'upper' | 'lower';
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseY: number;
  pressed: boolean;
  pressAnim: number; // 0 = up, 1 = fully pressed into gum
  decoyStyle: DecoyStyle;
}

const JAW_OPEN_ANGLE = -0.63; // wide open so all 4 clusters (16 teeth) are clearly clickable
const JAW_CLOSED_ANGLE = 0.03;

export class MechanicalCrocodile {
  public readonly root = new THREE.Group();
  public readonly toothMeshes: THREE.Mesh[] = [];

  private turntable = new THREE.Group();
  private upperJawPivot = new THREE.Group();
  private lowerJawGroup = new THREE.Group();
  private leftEyePivot = new THREE.Group();
  private rightEyePivot = new THREE.Group();

  private teeth: ToothMeshEntry[] = [];
  private hoveredToothId: number | null = null;

  // Turntable rotation animation (~0.6s)
  private currentTurntableYaw = 0;
  private targetTurntableYaw = 0;

  // Jaw state machine
  private jawAngle = JAW_OPEN_ANGLE;
  private jawMode: 'open' | 'fakeout' | 'bitten' | 'cranking' = 'open';
  private jawTimer = 0;
  private jawStartAngle = JAW_OPEN_ANGLE;

  private tempVec = new THREE.Vector3();

  constructor() {
    this.root.position.set(0, TABLE_HEIGHT, 0);

    this.root.scale.set(1.13, 1, 1.08);
    this.iron.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        #include <map_fragment>
        float oxide=dot(diffuseColor.rgb,vec3(.299,.587,.114));
        diffuseColor.rgb=mix(vec3(oxide)*vec3(.94,.98,1.06),diffuseColor.rgb,.52);
      `,
      );
    };
    this.iron.roughness = 0.52;
    this.iron.envMapIntensity = 1.35;
    this.iron.normalScale.setScalar(0.57);
    this.buildTurntableBase();
    this.buildCrocodileHead();
    this.buildSixteenTeeth();
    for (const g of [this.root, this.turntable, this.upperJawPivot, this.lowerJawGroup, ...this.gears]) {
      batch(g, this.steel);
      batch(g, this.iron);
    }
  }

  public setTargetSeat(seat: number): void {
    // Crocodile snout faces +Z in turntable local space; seatAngle(seat) points straight to that seat
    this.targetTurntableYaw = seatAngle(seat);
  }

  public syncTeeth(states: ToothPublicState[]): void {
    for (const st of states) {
      const entry = this.teeth[st.id];
      if (!entry) continue;
      entry.pressed = st.pressed;
      if (entry.decoyStyle !== st.decoyStyle) {
        entry.decoyStyle = st.decoyStyle;
        this.applyDecoyAppearance(entry);
      }
    }
  }

  public setHoveredTooth(toothId: number | null): void {
    this.hoveredToothId = toothId;
  }

  /**
   * 0.16s fake-out twitch: upper jaw twitches sharply downward by 15% then snaps back open.
   */
  public triggerFakeoutTwitch(): void {
    this.jawMode = 'fakeout';
    this.jawTimer = 0;
  }

  /**
   * 0.06s violent trap bite (PHẬP!).
   */
  public triggerTrapBite(): void {
    this.jawMode = 'bitten';
    this.jawTimer = 0;
    this.jawStartAngle = this.jawAngle;
  }

  /**
   * Mechanically crank jaws back open when resetting 16 teeth.
   */
  public triggerCrankOpen(): void {
    this.jawMode = 'cranking';
    this.jawTimer = 0;
    this.jawStartAngle = this.jawAngle;
  }

  public getToothWorldPosition(toothId: number): THREE.Vector3 | null {
    const entry = this.teeth[toothId];
    if (!entry) return null;
    entry.mesh.getWorldPosition(this.tempVec);
    return this.tempVec.clone();
  }

  public update(dt: number): void {
    // 1. Shortest-arc smooth turntable rotation (~0.6s settle)
    let diff = this.targetTurntableYaw - this.currentTurntableYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentTurntableYaw += diff * (1 - Math.exp(-7.5 * dt));
    this.turntable.rotation.y = this.currentTurntableYaw;

    // 2. Jaw animation state machine
    this.jawTimer += dt;
    if (this.jawMode === 'fakeout') {
      const duration = 0.16;
      if (this.jawTimer < duration * 0.45) {
        const t = this.jawTimer / (duration * 0.45);
        // Drop sharply downward by ~15% of total open span
        this.jawAngle = THREE.MathUtils.lerp(JAW_OPEN_ANGLE, JAW_OPEN_ANGLE + 0.16, t);
      } else if (this.jawTimer < duration) {
        const t = (this.jawTimer - duration * 0.45) / (duration * 0.55);
        this.jawAngle = THREE.MathUtils.lerp(JAW_OPEN_ANGLE + 0.16, JAW_OPEN_ANGLE, t);
      } else {
        this.jawAngle = JAW_OPEN_ANGLE;
        this.jawMode = 'open';
      }
    } else if (this.jawMode === 'bitten') {
      // Slam shut in 0.06s!
      const t = Math.min(1, this.jawTimer / 0.06);
      const eased = t * t * t;
      this.jawAngle = THREE.MathUtils.lerp(this.jawStartAngle, JAW_CLOSED_ANGLE, eased);
    } else if (this.jawMode === 'cranking') {
      const t = Math.min(1, this.jawTimer / 0.68);
      // Stepped mechanical ratchet feel
      const stepped = Math.min(1, t + Math.sin(t * Math.PI * 10) * 0.018);
      this.jawAngle = THREE.MathUtils.lerp(this.jawStartAngle, JAW_OPEN_ANGLE, stepped);
      if (t >= 1) {
        this.jawAngle = JAW_OPEN_ANGLE;
        this.jawMode = 'open';
      }
    } else {
      // Subtle eerie mechanical breath quiver
      this.jawAngle = JAW_OPEN_ANGLE + Math.sin(performance.now() * 0.0022) * 0.008;
    }
    this.upperJawPivot.rotation.x = this.jawAngle;
    this.gears.forEach(
      (g, i) => (g.rotation.x = (this.currentTurntableYaw + this.jawAngle) * (i % 2 ? -18 / 11 : 1)),
    );

    // 3. Tooth depression & hover glow
    const pressLerp = 1 - Math.exp(-22 * dt);
    for (const entry of this.teeth) {
      const targetPress = entry.pressed ? 1 : 0;
      entry.pressAnim += (targetPress - entry.pressAnim) * pressLerp;

      const travel = 0.096 * entry.pressAnim;
      // Upper teeth retract upward (+Y); lower teeth retract downward (-Y)
      entry.mesh.position.y = entry.jaw === 'upper' ? entry.baseY + travel : entry.baseY - travel;

      const isHovered = this.hoveredToothId === entry.id && !entry.pressed && this.jawMode === 'open';
      entry.material.emissive.setHex(
        isHovered ? 0xff4902 : entry.decoyStyle === 'gold' ? 0x261a04 : 0x000000,
      );
      entry.material.emissiveIntensity = isHovered ? 1.2 : entry.decoyStyle === 'gold' ? 0.25 : 0;
    }

    // 4. Creepy crocodile eye tracking toward currently hovered tooth!
    if (this.hoveredToothId !== null) {
      const worldTarget = this.getToothWorldPosition(this.hoveredToothId);
      if (worldTarget) {
        this.aimEye(this.leftEyePivot, worldTarget, dt);
        this.aimEye(this.rightEyePivot, worldTarget, dt);
      }
    } else {
      // Slowly drift back to staring dead ahead
      const k = 1 - Math.exp(-5 * dt);
      this.leftEyePivot.rotation.x += (0 - this.leftEyePivot.rotation.x) * k;
      this.leftEyePivot.rotation.y += (0 - this.leftEyePivot.rotation.y) * k;
      this.rightEyePivot.rotation.x += (0 - this.rightEyePivot.rotation.x) * k;
      this.rightEyePivot.rotation.y += (0 - this.rightEyePivot.rotation.y) * k;
    }
  }

  private aimEye(eyePivot: THREE.Group, worldTarget: THREE.Vector3, dt: number): void {
    const parent = eyePivot.parent!;
    const localTarget = parent.worldToLocal(worldTarget.clone()).sub(eyePivot.position);
    const desiredYaw = THREE.MathUtils.clamp(Math.atan2(localTarget.x, localTarget.z), -0.65, 0.65);
    const desiredPitch = THREE.MathUtils.clamp(
      -Math.atan2(localTarget.y, Math.hypot(localTarget.x, localTarget.z)),
      -0.55,
      0.55,
    );
    const k = 1 - Math.exp(-14 * dt);
    eyePivot.rotation.y += (desiredYaw - eyePivot.rotation.y) * k;
    eyePivot.rotation.x += (desiredPitch - eyePivot.rotation.x) * k;
  }

  private iron = surface('rusted_iron', 0xaccaef, 1.05, 1.05, 0.82);
  private steel = new THREE.MeshStandardMaterial({ color: 0x8e837b, roughness: 0.42, metalness: 0.79 });
  private cavity = new THREE.MeshStandardMaterial({ color: 0x240f0b, roughness: 0.72 });
  private gears: THREE.Group[] = [];

  private part(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  private plate(
    parent: THREE.Group,
    sections: number[][],
    y: number,
    depth: number,
    mat = this.iron,
    bevel = 0.009,
  ) {
    const path = new THREE.Shape();
    const points = sections.concat([...sections].reverse().map(([z, x]) => [z, -x]));
    points.forEach(([z, x], i) => (i ? path.lineTo(x, -z) : path.moveTo(x, -z)));
    path.closePath();
    const geo = new THREE.ExtrudeGeometry(path, {
      depth,
      bevelSize: bevel,
      bevelThickness: bevel,
      bevelSegments: 3,
    });
    geo.rotateX(-Math.PI / 2);
    return this.part(parent, geo, mat, 0, y, 0);
  }

  private bolt(parent: THREE.Object3D, x: number, y: number, z: number, r = 0.015) {
    return this.part(parent, new THREE.CylinderGeometry(r, r * 1.08, 0.014, 6), this.steel, x, y, z);
  }

  private buildTurntableBase() {
    this.root.add(this.turntable);
    this.part(this.root, new THREE.CylinderGeometry(0.389, 0.405, 0.036, 64), this.iron, 0, 0.018, 0);
    this.part(this.turntable, new THREE.CylinderGeometry(0.365, 0.374, 0.029, 64), this.steel, 0, 0.046, 0);
    this.plate(
      this.turntable,
      [
        [-0.336, 0.221],
        [-0.271, 0.298],
        [0.212, 0.289],
        [0.294, 0.204],
      ],
      0.061,
      0.028,
    );
    // Tapered cradle welded to the rotating plate. The scan has an open underside.
    this.plate(
      this.turntable,
      [
        [-0.254, 0.168],
        [-0.11, 0.205],
        [0.114, 0.181],
        [0.246, 0.119],
      ],
      0.092,
      0.044,
    );
    for (const side of [-1, 1]) {
      for (let j = 0; j < 4; j++) {
        const z = -0.11 + j * 0.085;
        this.bolt(this.turntable, side * (0.211 - j * 0.012), 0.117, z, 0.012).rotation.z = Math.PI / 2;
      }
    }
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      this.bolt(this.root, 0.382 * Math.cos(a), 0.038, 0.382 * Math.sin(a), 0.011);
    }
    for (const x of [-0.242, 0.242])
      for (const z of [-0.23, 0.212]) this.bolt(this.turntable, x, 0.106, z, 0.023);
  }

  private gear(x: number, y: number, z: number, r: number, n: number) {
    const wheel = new THREE.Group();
    this.turntable.add(wheel);
    wheel.position.set(x, y, z);
    this.gears.push(wheel);
    this.part(wheel, new THREE.CylinderGeometry(r, r, 0.032, 36), this.iron, 0, 0, 0).rotation.z =
      Math.PI / 2;
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n;
      this.part(
        wheel,
        new THREE.BoxGeometry(0.03, 0.016, 0.014),
        this.steel,
        0,
        Math.cos(a) * r,
        Math.sin(a) * r,
      ).rotation.x = a;
    }
    this.bolt(wheel, Math.sign(x) * 0.02, 0, 0, r * 0.49).rotation.z = Math.PI / 2;
  }

  private buildCrocodileHead() {
    const upper = this.upperJawPivot,
      lower = this.lowerJawGroup;
    this.turntable.add(upper, lower);
    upper.position.set(0, 0.246, -0.275);
    lower.position.set(0, 0.092, -0.275);
    // Recessed dark lining closes the open mandible without obscuring the steel rails.
    const liner = this.iron.clone();
    liner.color.set(0x593c35);
    this.plate(
      lower,
      [
        [0.005, 0.145],
        [0.194, 0.184],
        [0.369, 0.148],
        [0.532, 0.088],
        [0.615, 0.042],
      ],
      0.055,
      0.029,
      liner,
    );
    this.part(
      lower,
      new THREE.CylinderGeometry(0.046, 0.046, 0.31, 16),
      this.cavity,
      0,
      0.119,
      0.045,
    ).rotation.z = Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      this.part(
        lower,
        new THREE.CylinderGeometry(0.009, 0.009, 0.262 - i * 0.022, 8),
        liner,
        0,
        0.093,
        0.15 + i * 0.056,
      ).rotation.z = Math.PI / 2;
    }
    model('crocodile_head').then((skull) => {
      for (const [name, parent] of [
        ['upper', upper],
        ['lower', lower],
      ] as const) {
        const mesh = skull.getObjectByName(name) as THREE.Mesh;
        mesh.material = this.iron;
        mesh.castShadow = mesh.receiveShadow = true;
        parent.add(mesh);
      }
    });
    for (const s of [-1, 1]) {
      for (const jaw of [upper, lower]) {
        const top = jaw === upper;
        // Curved steel gum strips follow the scanned bone, turning inward at the tip.
        const rail = [
          [0.12, 0.019],
          [0.2, 0.19],
          [0.17, 0.33],
          [0.141, 0.46],
          [0.093, 0.56],
          [0.036, 0.633],
          [0, 0.645],
        ];
        const points = rail.map(([x, z]) => new THREE.Vector3(s * x, top ? -0.004 : 0.105, z));
        this.part(
          jaw,
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, 0.022, 8),
          this.iron,
          0,
          0,
          0,
        );
        for (const [x, z] of rail.slice(1, -1)) {
          this.bolt(jaw, s * x, top ? -0.023 : 0.122, z, 0.013);
        }
        const strap = this.part(
          jaw,
          new THREE.BoxGeometry(0.026, 0.056, 0.205),
          this.iron,
          s * 0.224,
          top ? 0.025 : 0.071,
          0.059,
        );
        strap.rotation.y = -s * 0.15;
        for (let i = 0; i < 3; i++)
          this.bolt(jaw, s * (0.247 - i * 0.011), top ? 0.023 : 0.07, i * 0.069, 0.018).rotation.z =
            Math.PI / 2;
      }
    }
    for (const s of [-1, 1]) {
      const eye = s < 0 ? this.leftEyePivot : this.rightEyePivot;
      const mount = new THREE.Group();
      upper.add(mount);
      mount.position.set(s * 0.186, 0.099, 0.139);
      mount.rotation.y = s * 0.88;
      mount.rotation.x = 0.38;
      this.part(mount, new THREE.CylinderGeometry(0.082, 0.089, 0.07, 6), this.iron, 0, 0, 0).rotation.x =
        Math.PI / 2;
      this.part(mount, new THREE.TorusGeometry(0.052, 0.009, 8, 6), this.steel, 0, 0, 0.04);
      mount.add(eye);
      eye.position.z = 0.04;
      this.part(
        eye,
        new THREE.SphereGeometry(0.044, 24, 16),
        new THREE.MeshStandardMaterial({ color: 0x181312, metalness: 0.73, roughness: 0.12 }),
        0,
        0,
        0,
      );
      this.part(
        eye,
        new THREE.TorusGeometry(0.022, 0.003, 8, 20),
        new THREE.MeshStandardMaterial({ emissive: 0xab3d0a }),
        0,
        0,
        0.038,
      );
      this.part(
        this.turntable,
        new THREE.CylinderGeometry(0.061, 0.078, 0.16, 8),
        this.iron,
        s * 0.189,
        0.17,
        -0.258,
      );
      this.gear(s * 0.269, 0.246, -0.275, 0.079, 18);
      this.gear(s * 0.269, 0.178, -0.16, 0.047, 11);
      const spring = Array.from(
        { length: 201 },
        (_, i) =>
          new THREE.Vector3(
            s * 0.207 + 0.033 * Math.cos(i * 0.31416),
            0.109 + i * 0.00097,
            -0.346 + 0.033 * Math.sin(i * 0.31416),
          ),
      );
      this.part(
        this.turntable,
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spring), 200, 0.008, 8),
        this.steel,
        0,
        0,
        0,
      );
      const hose = [
        [-0.145, 0.18],
        [-0.344, 0.134],
        [-0.41, 0.31],
        [-0.327, 0.388],
        [-0.236, 0.333],
      ].map(([z, y]) => new THREE.Vector3(s * 0.225, y, z));
      this.part(
        this.turntable,
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hose), 36, 0.014, 10),
        this.cavity,
        0,
        0,
        0,
      );
    }
  }

  private buildSixteenTeeth() {
    for (const spec of TOOTH_SPECS) {
      const upper = spec.jaw === 'upper',
        jaw = upper ? this.upperJawPivot : this.lowerJawGroup;
      const x = Math.sign(spec.localX) * [0.188, 0.147, 0.096, 0.036][spec.slotIndex];
      const z = spec.localZ + 0.075;
      const y = upper ? -0.026 : 0.123;
      this.part(jaw, new THREE.CylinderGeometry(0.038, 0.038, 0.022, 8), this.steel, x, y, z);
      this.bolt(jaw, x * 0.77, y + (upper ? -0.013 : 0.013), z, 0.009);
      const geo = new THREE.CylinderGeometry(0.006, 0.029, 0.099, 6, 3);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const t = p.getY(i) / 0.105 + 0.5;
        p.setX(i, p.getX(i) * (1 + 0.48 * t) - Math.sign(x) * 0.012 * t * t);
        p.setZ(i, p.getZ(i) - 0.021 * t * t);
      }
      geo.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({
        color: 0x827c76,
        metalness: 0.73,
        roughness: 0.48,
        normalMap: this.iron.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
      });
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          float rim=1.-abs(dot(normal,normalize(vViewPosition)));
          if(emissive.r>.4)totalEmissiveRadiance*=.8+rim*rim*5.;
        `,
        );
      };
      const baseY = y + (upper ? -0.054 : 0.054);
      const mesh = this.part(jaw, geo, material, x, baseY, z);
      mesh.scale.y = spec.scale;
      if (upper) mesh.rotation.x = Math.PI;
      mesh.userData.toothId = spec.id;
      this.toothMeshes.push(mesh);
      this.teeth.push({
        id: spec.id,
        jaw: spec.jaw,
        mesh,
        material,
        baseY,
        pressed: false,
        pressAnim: 0,
        decoyStyle: 'normal',
      });
    }
  }

  private applyDecoyAppearance(entry: ToothMeshEntry): void {
    if (entry.decoyStyle === 'gold') {
      entry.material.color.setHex(0xd4a437);
      entry.material.roughness = 0.25;
      entry.material.metalness = 0.85;
    } else if (entry.decoyStyle === 'decayed') {
      entry.material.color.setHex(0x28231e);
      entry.material.roughness = 0.88;
      entry.material.metalness = 0.05;
    } else {
      entry.material.color.setHex(0x827c76);
      entry.material.roughness = 0.34;
      entry.material.metalness = 0.73;
    }
  }
}
