import * as THREE from 'three';
import { TOOTH_SPECS, type DecoyStyle } from '../shared/teeth.js';
import { seatAngle, type ToothPublicState } from '../shared/types.js';
import { TABLE_HEIGHT } from './scene.js';
import { createCrocodileScaleTexture, createRustyMetalTexture } from './textures.js';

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

const JAW_OPEN_ANGLE = -0.84; // ~48° wide open so all 4 clusters (16 teeth) are clearly clickable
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
    this.root.position.set(0, TABLE_HEIGHT + 0.038, 0);
    this.root.scale.setScalar(0.84);
    this.buildTurntableBase();
    this.buildCrocodileHead();
    this.buildSixteenTeeth();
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

    // 3. Tooth depression & hover glow
    const pressLerp = 1 - Math.exp(-22 * dt);
    for (const entry of this.teeth) {
      const targetPress = entry.pressed ? 1 : 0;
      entry.pressAnim += (targetPress - entry.pressAnim) * pressLerp;

      const travel = 0.042 * entry.pressAnim;
      // Upper teeth retract upward (+Y); lower teeth retract downward (-Y)
      entry.mesh.position.y = entry.jaw === 'upper' ? entry.baseY + travel : entry.baseY - travel;

      const isHovered = this.hoveredToothId === entry.id && !entry.pressed && this.jawMode === 'open';
      entry.material.emissive.setHex(isHovered ? 0xffb347 : entry.decoyStyle === 'gold' ? 0x261a04 : 0x000000);
      entry.material.emissiveIntensity = isHovered ? 0.55 : entry.decoyStyle === 'gold' ? 0.25 : 0;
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
    const desiredPitch = THREE.MathUtils.clamp(-Math.atan2(localTarget.y, Math.hypot(localTarget.x, localTarget.z)), -0.55, 0.55);
    const k = 1 - Math.exp(-14 * dt);
    eyePivot.rotation.y += (desiredYaw - eyePivot.rotation.y) * k;
    eyePivot.rotation.x += (desiredPitch - eyePivot.rotation.x) * k;
  }

  private buildTurntableBase(): void {
    const rustTex = createRustyMetalTexture();
    const rustMat = new THREE.MeshStandardMaterial({
      map: rustTex,
      roughness: 0.72,
      metalness: 0.75,
    });

    // Stationary bolted iron ring on table
    const outerRing = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.49, 0.04, 32), rustMat);
    outerRing.position.y = 0.02;
    outerRing.castShadow = true;
    outerRing.receiveShadow = true;
    this.root.add(outerRing);

    // Bolts around the outer ring
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6), rustMat);
      bolt.position.set(Math.sin(a) * 0.43, 0.045, Math.cos(a) * 0.43);
      this.root.add(bolt);
    }

    // Rotating gear plate
    this.turntable.position.y = 0.04;
    this.root.add(this.turntable);

    const gearDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.036, 28), rustMat);
    gearDisk.position.y = 0.018;
    gearDisk.castShadow = true;
    gearDisk.receiveShadow = true;
    this.turntable.add(gearDisk);

    // Gear teeth around turntable edge
    for (let i = 0; i < 18; i++) {
      const a = (i * Math.PI * 2) / 18;
      const cog = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.032, 0.055), rustMat);
      cog.position.set(Math.sin(a) * 0.4, 0.018, Math.cos(a) * 0.4);
      cog.rotation.y = a;
      this.turntable.add(cog);
    }
  }

  private buildCrocodileHead(): void {
    const scales = createCrocodileScaleTexture();
    const rustTex = createRustyMetalTexture();

    const crocMat = new THREE.MeshStandardMaterial({
      map: scales.map,
      bumpMap: scales.bumpMap,
      bumpScale: 0.022,
      roughness: 0.68,
      metalness: 0.14,
    });

    const gumMat = new THREE.MeshStandardMaterial({
      color: 0x5c1c1e,
      roughness: 0.45,
      metalness: 0.05,
    });

    const metalMat = new THREE.MeshStandardMaterial({
      map: rustTex,
      roughness: 0.55,
      metalness: 0.85,
    });

    // Center the jaw assembly slightly back so snout extends cleanly over the turntable
    this.lowerJawGroup.position.set(0, 0.055, -0.18);
    this.turntable.add(this.lowerJawGroup);

    // Lower jaw body (wider at rear, tapered toward +Z snout)
    const lowerRear = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.1, 0.32), crocMat);
    lowerRear.position.set(0, 0.05, 0.14);
    lowerRear.castShadow = true;
    lowerRear.receiveShadow = true;
    this.lowerJawGroup.add(lowerRear);

    const lowerFront = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.085, 0.36), crocMat);
    lowerFront.position.set(0, 0.045, 0.44);
    lowerFront.castShadow = true;
    lowerFront.receiveShadow = true;
    this.lowerJawGroup.add(lowerFront);

    const lowerTip = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.085, 14), crocMat);
    lowerTip.position.set(0, 0.045, 0.6);
    lowerTip.castShadow = true;
    this.lowerJawGroup.add(lowerTip);

    // Dark crimson inner mouth / lower gums & tongue
    const lowerGum = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.028, 0.52), gumMat);
    lowerGum.position.set(0, 0.095, 0.36);
    lowerGum.receiveShadow = true;
    this.lowerJawGroup.add(lowerGum);

    const tongue = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 14, 10),
      new THREE.MeshStandardMaterial({ color: 0x6b2226, roughness: 0.38 })
    );
    tongue.scale.set(0.9, 0.28, 1.8);
    tongue.position.set(0, 0.11, 0.33);
    this.lowerJawGroup.add(tongue);

    // Coiled steel spring hinge at the rear of the jaw (visible multi-coil springs + side gears)
    const hingeAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.62, 12), metalMat);
    hingeAxle.rotation.z = Math.PI / 2;
    hingeAxle.position.set(0, 0.13, 0.03);
    this.lowerJawGroup.add(hingeAxle);

    for (const sx of [-0.27, 0.27]) {
      for (let c = -1; c <= 1; c++) {
        const spring = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 8, 18), metalMat);
        spring.rotation.y = Math.PI / 2;
        spring.position.set(sx + c * 0.018, 0.13, 0.03);
        this.lowerJawGroup.add(spring);
      }
      const sideGear = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.022, 14), metalMat);
      sideGear.rotation.z = Math.PI / 2;
      sideGear.position.set(sx * 1.15, 0.13, 0.03);
      this.lowerJawGroup.add(sideGear);
    }

    // Upper jaw pivot sits on the rear hinge axle
    this.upperJawPivot.position.set(0, 0.13, 0.03);
    this.lowerJawGroup.add(this.upperJawPivot);

    // Upper cranium & brow
    const cranium = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.3), crocMat);
    cranium.position.set(0, 0.08, 0.12);
    cranium.castShadow = true;
    this.upperJawPivot.add(cranium);

    // Upper snout
    const upperSnout = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.095, 0.39), crocMat);
    upperSnout.position.set(0, 0.055, 0.42);
    upperSnout.castShadow = true;
    this.upperJawPivot.add(upperSnout);

    const upperTip = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.215, 0.095, 14), crocMat);
    upperTip.position.set(0, 0.055, 0.59);
    upperTip.castShadow = true;
    this.upperJawPivot.add(upperTip);

    // Nostrils on snout tip
    for (const nx of [-0.065, 0.065]) {
      const nostril = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.03, 0.03, 10),
        crocMat
      );
      nostril.position.set(nx, 0.11, 0.61);
      this.upperJawPivot.add(nostril);
    }

    // Upper palate / crimson gum roof
    const upperGum = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.025, 0.52), gumMat);
    upperGum.position.set(0, 0.005, 0.34);
    this.upperJawPivot.add(upperGum);

    // Subtle warm bounce fill inside the open jaws so upper teeth & crimson palate are clearly visible
    const mouthFill = new THREE.PointLight(0xffc98a, 1.15, 1.3, 1.5);
    mouthFill.position.set(0, 0.24, 0.68);
    this.lowerJawGroup.add(mouthFill);

    // Glossy pale crocodile eyes with vertical slit pupils
    const buildEye = (x: number): THREE.Group => {
      const ridge = new THREE.Mesh(new THREE.SphereGeometry(0.082, 14, 12), crocMat);
      ridge.scale.set(1.0, 0.85, 1.15);
      ridge.position.set(x, 0.17, 0.16);
      this.upperJawPivot.add(ridge);

      const pivot = new THREE.Group();
      pivot.position.set(x, 0.18, 0.21);
      this.upperJawPivot.add(pivot);

      const eyeball = new THREE.Mesh(
        new THREE.SphereGeometry(0.054, 16, 14),
        new THREE.MeshStandardMaterial({
          color: 0xe6ebd0,
          emissive: 0x262919,
          roughness: 0.12,
          metalness: 0.05,
        })
      );
      pivot.add(eyeball);

      const pupil = new THREE.Mesh(
        new THREE.BoxGeometry(0.013, 0.066, 0.02),
        new THREE.MeshBasicMaterial({ color: 0x050303 })
      );
      pupil.position.z = 0.048;
      pivot.add(pupil);

      return pivot;
    };

    this.leftEyePivot = buildEye(-0.155);
    this.rightEyePivot = buildEye(0.155);
  }

  private buildSixteenTeeth(): void {
    // Chunky, unmistakably readable off-white mechanical teeth
    const toothGeo = new THREE.ConeGeometry(0.038, 0.096, 10);

    for (const spec of TOOTH_SPECS) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xefe6d0,
        roughness: 0.3,
        metalness: 0.05,
      });

      const mesh = new THREE.Mesh(toothGeo, mat);
      mesh.scale.setScalar(spec.scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.toothId = spec.id;

      let baseY: number;
      if (spec.jaw === 'upper') {
        // Upper teeth hang down from upperJawPivot
        mesh.rotation.x = Math.PI;
        baseY = -0.032;
        mesh.position.set(spec.localX, baseY, spec.localZ - 0.03);
        this.upperJawPivot.add(mesh);
      } else {
        // Lower teeth protrude up from lowerJawGroup
        baseY = 0.132;
        mesh.position.set(spec.localX, baseY, spec.localZ);
        this.lowerJawGroup.add(mesh);
      }

      this.toothMeshes.push(mesh);
      this.teeth.push({
        id: spec.id,
        jaw: spec.jaw,
        mesh,
        material: mat,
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
      entry.material.color.setHex(0xe7dec8);
      entry.material.roughness = 0.34;
      entry.material.metalness = 0.06;
    }
  }
}
