import { model, batch } from './models.js';
import * as THREE from 'three';
import { MAX_SEATS, seatAngle, type PlayerPublicState } from '../shared/types.js';
import { CHAIR_RADIUS } from './scene.js';
import { surface } from './textures.js';

function carve(profile: number[][], depth: number) {
  const geo = new THREE.LatheGeometry(
    profile.map(([y, r]) => new THREE.Vector2(r, y)),
    32,
  );
  return geo.scale(1, 1, depth);
}

interface FingerRig {
  knuckle: THREE.Group;
  pip: THREE.Group;
  dip: THREE.Group;
}

interface ArticulatedHand {
  root: THREE.Group;
  thumb: FingerRig;
  index: FingerRig;
  middle: FingerRig;
  ring: FingerRig;
  pinky: FingerRig;
}

/**
 * Builds an anatomically clear 3-segment wooden artist-mannequin hand with spherical ball joints.
 *
 * Coordinate convention (Right Hand, mirrorX = 1):
 *   +Y = toward fingertips (upright)
 *   +Z = PALM side (curling with +rotation.x folds fingers into the palm)
 *   -Z = BACK of hand
 *   +X = thumb side (right when looking at your own right palm)
 */
function buildArticulatedHand(
  woodMat: THREE.Material,
  jointMat: THREE.Material,
  mirrorX = 1,
  scale = 1,
): ArticulatedHand {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Sculpted wooden palm (slightly wider at knuckles, rounded sides)
  const palm = new THREE.Mesh(
    carve(
      [
        [-0.048, 0.021],
        [-0.035, 0.032],
        [0.005, 0.043],
        [0.034, 0.046],
        [0.045, 0.041],
        [0.05, 0],
      ],
      0.46,
    ),
    woodMat,
  );
  palm.position.set(0, 0.048, 0);
  palm.castShadow = true;
  palm.receiveShadow = true;
  root.add(palm);

  // Thumb muscle pad (thenar eminence) on palm side
  const thumbPad = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), woodMat);
  thumbPad.scale.set(0.95, 1.35, 0.72);
  thumbPad.position.set(0.029 * mirrorX, 0.036, 0.011);
  root.add(thumbPad);

  const makeFinger = (
    x: number,
    y: number,
    z: number,
    segLens: [number, number, number],
    baseRadius: number,
  ): FingerRig => {
    const knuckle = new THREE.Group();
    knuckle.position.set(x * mirrorX, y, z);

    const kBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 1.12, 16, 12), jointMat);
    knuckle.add(kBall);

    const seg1 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.88, baseRadius * 1.0, segLens[0] - baseRadius * 0.87, 18),
      woodMat,
    );
    seg1.position.y = segLens[0] * 0.5;
    seg1.castShadow = true;
    knuckle.add(seg1);

    const pip = new THREE.Group();
    pip.position.y = segLens[0];
    knuckle.add(pip);

    const pBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.96, 16, 12), jointMat);
    pip.add(pBall);

    const seg2 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.74, baseRadius * 0.86, segLens[1] - baseRadius * 0.72, 18),
      woodMat,
    );
    seg2.position.y = segLens[1] * 0.5;
    seg2.castShadow = true;
    pip.add(seg2);

    const dip = new THREE.Group();
    dip.position.y = segLens[1];
    pip.add(dip);

    const dBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.82, 16, 12), jointMat);
    dip.add(dBall);

    const seg3 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.52, baseRadius * 0.72, segLens[2] - baseRadius * 0.36, 18),
      woodMat,
    );
    seg3.position.y = segLens[2] * 0.5;
    seg3.castShadow = true;
    dip.add(seg3);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.56, 16, 12), woodMat);
    tip.position.y = segLens[2];
    dip.add(tip);

    root.add(knuckle);
    return { knuckle, pip, dip };
  };

  // Thumb on +X side (for right hand)
  const thumb = makeFinger(0.045, 0.049, 0.014, [0.032, 0.028, 0.022], 0.0115);
  // Four fingers across the top of the palm (+Y = 0.094)
  const index = makeFinger(0.031, 0.094, 0.0, [0.042, 0.03, 0.022], 0.0102);
  const middle = makeFinger(0.009, 0.097, 0.0, [0.048, 0.034, 0.025], 0.0108);
  const ring = makeFinger(-0.014, 0.094, 0.0, [0.043, 0.03, 0.022], 0.01);
  const pinky = makeFinger(-0.035, 0.088, 0.0, [0.034, 0.024, 0.019], 0.0088);

  return { root, thumb, index, middle, ring, pinky };
}

function setFingerCurl(finger: FingerRig, kX: number, pX: number, dX: number, dt: number): void {
  const k = 1 - Math.exp(-18 * dt);
  finger.knuckle.rotation.x += (kX - finger.knuckle.rotation.x) * k;
  finger.pip.rotation.x += (pX - finger.pip.rotation.x) * k;
  finger.dip.rotation.x += (dX - finger.dip.rotation.x) * k;
}

function setHandPose(
  hand: ArticulatedHand,
  mode: 'rest' | 'point' | 'middle_finger',
  dt: number,
  mirrorX = 1,
): void {
  const k = 1 - Math.exp(-18 * dt);
  const lerpVal = (cur: number, target: number) => cur + (target - cur) * k;

  hand.thumb.pip.rotation.z = lerpVal(
    hand.thumb.pip.rotation.z,
    mode === 'middle_finger' ? 1.06 * mirrorX : 0,
  );
  hand.thumb.dip.rotation.z = lerpVal(
    hand.thumb.dip.rotation.z,
    mode === 'middle_finger' ? 0.5 * mirrorX : 0,
  );
  if (mode === 'middle_finger') {
    // Middle finger extended prominently straight upward
    setFingerCurl(hand.middle, -0.04, 0.02, 0.02, dt);

    // Index, ring, pinky tightly curled down into the palm (~95° knuckle, ~90° middle, ~55° distal)
    setFingerCurl(hand.index, 1.66, 1.58, 0.92, dt);
    setFingerCurl(hand.ring, 1.68, 1.6, 0.94, dt);
    setFingerCurl(hand.pinky, 1.72, 1.56, 0.9, dt);

    // Thumb folded naturally across the front of the curled index/middle knuckles
    hand.thumb.knuckle.rotation.z = lerpVal(hand.thumb.knuckle.rotation.z, 0.04 * mirrorX);
    hand.thumb.knuckle.rotation.y = lerpVal(hand.thumb.knuckle.rotation.y, -0.08 * mirrorX);
    setFingerCurl(hand.thumb, 0.94, 0.34, 0.08, dt);
  } else if (mode === 'point') {
    setFingerCurl(hand.index, -0.04, 0.04, 0.02, dt);
    setFingerCurl(hand.middle, 1.45, 1.35, 0.75, dt);
    setFingerCurl(hand.ring, 1.52, 1.4, 0.8, dt);
    setFingerCurl(hand.pinky, 1.58, 1.42, 0.82, dt);
    hand.thumb.knuckle.rotation.z = lerpVal(hand.thumb.knuckle.rotation.z, 0.72 * mirrorX);
    hand.thumb.knuckle.rotation.y = lerpVal(hand.thumb.knuckle.rotation.y, -0.45 * mirrorX);
    setFingerCurl(hand.thumb, 0.55, 0.55, 0.35, dt);
  } else {
    setFingerCurl(hand.index, 0.21, 0.18, 0.12, dt);
    setFingerCurl(hand.middle, 0.23, 0.19, 0.14, dt);
    setFingerCurl(hand.ring, 0.25, 0.21, 0.16, dt);
    setFingerCurl(hand.pinky, 0.28, 0.22, 0.18, dt);
    hand.thumb.knuckle.rotation.z = lerpVal(hand.thumb.knuckle.rotation.z, -0.35 * mirrorX);
    hand.thumb.knuckle.rotation.y = lerpVal(hand.thumb.knuckle.rotation.y, -0.25 * mirrorX);
    setFingerCurl(hand.thumb, 0.25, 0.2, 0.15, dt);
  }
}

/**
 * Dedicated First-Person articulated wooden artist-mannequin right arm & hand
 * mounted in the camera's lower-right foreground when holding [F].
 */
export class FirstPersonTauntArm {
  public readonly root: THREE.Group;
  private armPivot: THREE.Group;

  private active = false;
  private blend = 0;
  private elapsed = 0;

  constructor(woodMat: THREE.Material, jointMat: THREE.Material) {
    this.root = new THREE.Group();
    this.armPivot = new THREE.Group();
    this.root.add(this.armPivot);

    // Wrist ball joint at pivot origin
    const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.032, 24, 16), jointMat);
    this.armPivot.add(wristBall);

    // Forearm enters from bottom-right angling up-left into the wrist
    const forearmGroup = new THREE.Group();
    forearmGroup.rotation.set(-0.34, 0, 0.52);
    this.armPivot.add(forearmGroup);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.055, 0.414, 24), woodMat);
    forearm.position.y = -0.22;
    forearmGroup.add(forearm);

    // Articulated right hand: palm (+Z) faces mostly back-left toward the player (3/4 inward angle)
    model('middle_finger_hand').then((hand) => {
      hand.traverse((part) => {
        if (part instanceof THREE.Mesh) part.material = part.name.includes('Joint') ? jointMat : woodMat;
      });
      batch(hand, woodMat, true);
      batch(hand, jointMat, true);
      hand.scale.setScalar(1.32);
      hand.rotation.set(-0.1, -0.47, 0.18);
      this.armPivot.add(hand);
    });

    // Subtle warm bounce fill light so the player's own wooden hand & ball joints aren't backlit into pure black
    const handFillLight = new THREE.PointLight(0xffdeba, 0.68, 1.4, 1.5);
    handFillLight.position.set(-0.12, 0.18, 0.34);
    this.armPivot.add(handFillLight);

    this.root.visible = false;
  }

  public setActive(active: boolean): void {
    this.active = active;
  }

  public update(dt: number): void {
    this.elapsed += dt;
    const target = this.active ? 1 : 0;
    this.blend += (target - this.blend) * (1 - Math.exp(-15 * dt));

    this.root.visible = this.blend > 0.02;
    if (!this.root.visible) return;

    // Cheeky rhythmic bob/thrust while holding F
    const bobY = this.active ? Math.sin(this.elapsed * 14) * 0.016 : 0;
    const thrustZ = this.active ? Math.sin(this.elapsed * 14) * 0.02 : 0;
    const swayRot = this.active ? Math.sin(this.elapsed * 11) * 0.045 : 0;

    // Smoothly rise from bottom-right into lower-right foreground
    this.armPivot.position.set(
      THREE.MathUtils.lerp(0.34, 0.148, this.blend),
      THREE.MathUtils.lerp(-0.56, -0.174, this.blend) + bobY,
      THREE.MathUtils.lerp(-0.34, -0.576, this.blend) - thrustZ,
    );
    this.armPivot.rotation.set(
      THREE.MathUtils.lerp(0.45, 0.05, this.blend),
      swayRot,
      THREE.MathUtils.lerp(-0.28, 0.04, this.blend) + swayRot * 0.5,
    );
  }
}

interface SeatMannequinRig {
  seat: number;
  root: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightHand: { root: THREE.Group };
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftHand: { root: THREE.Group };
  nameplate: THREE.Sprite;
  nameplateCanvas: HTMLCanvasElement;
  nameplateTex: THREE.CanvasTexture;
  lastBadgeKey: string;
  curYaw: number;
  curPitch: number;
  targetYaw: number;
  targetPitch: number;
  collapseBlend: number;
  tauntBlend: number;
  reachBlend: number;
  clampedInJaw: boolean;
}

export class MannequinManager {
  public readonly group = new THREE.Group();
  public readonly firstPersonArm: FirstPersonTauntArm;
  public readonly raycastTargets: THREE.Object3D[] = [];

  private rigs: SeatMannequinRig[] = [];
  private woodMat: THREE.MeshStandardMaterial;
  private jointMat: THREE.MeshStandardMaterial;

  private mySeat = -1;
  private elapsed = 0;

  constructor(private camera: THREE.Camera) {
    this.woodMat = surface('wood_mannequin', 0xffe7c4, 0.62, 0.38);
    this.woodMat.color.multiplyScalar(3.7);
    Object.assign(this.woodMat, { roughness: 0.62, metalness: 0.05, envMapIntensity: 0.85 });
    this.woodMat.normalScale.setScalar(0.45);
    this.jointMat = this.woodMat.clone();
    this.jointMat.color.set(0xbe9f81);
    this.jointMat.metalness = 0.25;

    this.firstPersonArm = new FirstPersonTauntArm(this.woodMat, this.jointMat);
    camera.add(this.firstPersonArm.root);

    for (let seat = 0; seat < MAX_SEATS; seat++) {
      const rig = this.createMannequinRig(seat);
      this.rigs.push(rig);
      this.group.add(rig.root);
    }
  }

  public setLocalSeat(seat: number): void {
    this.mySeat = seat;
  }

  public setHeadPose(seat: number, yaw: number, pitch: number): void {
    const rig = this.rigs[seat];
    if (!rig) return;
    rig.targetYaw = yaw;
    rig.targetPitch = pitch;
  }

  public setClampedSeat(seat: number | null): void {
    for (const rig of this.rigs) {
      rig.clampedInJaw = seat !== null && rig.seat === seat;
    }
  }

  public update(
    dt: number,
    players: PlayerPublicState[],
    activeSeat: number | null,
    getToothWorldPos: (toothId: number) => THREE.Vector3 | null,
  ): void {
    this.elapsed += dt;
    this.firstPersonArm.update(dt);

    const bySeat = new Map<number, PlayerPublicState>();
    for (const p of players) {
      bySeat.set(p.seat, p);
    }

    const smooth = 1 - Math.exp(-10 * dt);

    for (const rig of this.rigs) {
      const player = bySeat.get(rig.seat);
      const isLocal = rig.seat === this.mySeat;

      if (!player) {
        rig.root.visible = false;
        continue;
      }

      // Hide local player's own mannequin body/head so nothing clips into first-person view
      rig.root.visible = !isLocal;
      if (isLocal) continue;

      const isActiveTurn = activeSeat === rig.seat && player.alive;
      const badgeKey = `${player.name}|${player.alive}|${isActiveTurn}|${player.isBot}`;
      if (rig.lastBadgeKey !== badgeKey) {
        rig.lastBadgeKey = badgeKey;
        this.drawNameplate(rig.nameplateCanvas, rig.nameplateTex, player.name, player.alive, isActiveTurn);
      }

      // Smooth head tracking interpolation
      const delta = activeSeat === null ? 0 : seatAngle(activeSeat) - seatAngle(rig.seat);
      rig.targetYaw =
        player.headYaw + (player.isBot ? Math.atan2(-Math.sin(delta), 1 - Math.cos(delta)) * 0.42 : 0);
      rig.targetPitch = player.headPitch;
      rig.curYaw += (rig.targetYaw - rig.curYaw) * smooth;
      rig.curPitch += (rig.targetPitch - rig.curPitch) * smooth;

      // Collapse backward limply when eliminated
      const targetCollapse = player.alive ? 0 : 1;
      rig.collapseBlend += (targetCollapse - rig.collapseBlend) * (1 - Math.exp(-5.5 * dt));

      const breathe = player.alive ? Math.sin(this.elapsed * 2.1 + rig.seat * 1.1) * 0.016 : 0;
      rig.torsoPivot.rotation.x = THREE.MathUtils.lerp(0.128 + breathe, -0.52, rig.collapseBlend);
      rig.torsoPivot.rotation.z = THREE.MathUtils.lerp(
        0,
        0.14 * (rig.seat % 2 === 0 ? 1 : -1),
        rig.collapseBlend,
      );

      rig.headPivot.rotation.y = THREE.MathUtils.lerp(rig.curYaw, 0.22, rig.collapseBlend);
      rig.headPivot.rotation.x = THREE.MathUtils.lerp(-rig.curPitch * 0.72, -0.58, rig.collapseBlend);
      rig.headPivot.rotation.z = THREE.MathUtils.lerp(0, 0.25, rig.collapseBlend);

      // Left arm rests forward on the round table edge (or hangs lifelessly when dead)
      rig.leftShoulder.rotation.x = THREE.MathUtils.lerp(-0.66, 0.18, rig.collapseBlend);
      rig.leftShoulder.rotation.z = THREE.MathUtils.lerp(0.14, 0.35, rig.collapseBlend);
      rig.leftElbow.rotation.x = THREE.MathUtils.lerp(-1.077, -0.1, rig.collapseBlend);

      // Right arm states: 1) Clamped/Reaching into crocodile, 2) Synced Middle-Finger Taunt, 3) Rest on table
      const isTaunting = player.alive && player.tauntActive;
      const isReaching = player.alive && (rig.clampedInJaw || player.hoverTooth !== null);

      rig.tauntBlend += ((isTaunting ? 1 : 0) - rig.tauntBlend) * (1 - Math.exp(-12 * dt));
      rig.reachBlend += ((isReaching ? 1 : 0) - rig.reachBlend) * (1 - Math.exp(-11 * dt));

      if (rig.collapseBlend > 0.5 && !rig.clampedInJaw) {
        rig.rightShoulder.rotation.x += (0.22 - rig.rightShoulder.rotation.x) * smooth;
        rig.rightShoulder.rotation.y += (0 - rig.rightShoulder.rotation.y) * smooth;
        rig.rightShoulder.rotation.z += (-0.32 - rig.rightShoulder.rotation.z) * smooth;
        rig.rightElbow.rotation.x += (-0.12 - rig.rightElbow.rotation.x) * smooth;
        rig.rightHand.root.rotation.set(Math.PI - 0.02, 0, 0);
        for (const child of rig.rightHand.root.children) child.visible = child.name === 'rest';
      } else if (rig.reachBlend > 0.05) {
        let yawBias = 0;
        if (player.hoverTooth !== null) {
          const toothWorld = getToothWorldPos(player.hoverTooth);
          if (toothWorld) {
            const localPos = rig.root.worldToLocal(toothWorld.clone());
            yawBias = THREE.MathUtils.clamp(Math.atan2(localPos.x, localPos.z) * 0.65, -0.35, 0.35);
          }
        }
        const tremble = rig.clampedInJaw
          ? Math.sin(this.elapsed * 45) * 0.05
          : Math.sin(this.elapsed * 8) * 0.015;
        rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(-0.55, -1.28 + tremble, rig.reachBlend);
        rig.rightShoulder.rotation.y = THREE.MathUtils.lerp(0, yawBias, rig.reachBlend);
        rig.rightShoulder.rotation.z = THREE.MathUtils.lerp(-0.14, 0.14, rig.reachBlend);
        rig.rightElbow.rotation.x = THREE.MathUtils.lerp(-1.077, -0.18, rig.reachBlend);
        rig.rightHand.root.rotation.set(Math.PI - 0.02, 0, 0);
        for (const child of rig.rightHand.root.children) child.visible = child.name === 'point';
      } else if (rig.tauntBlend > 0.05) {
        // Raise right arm forward over the table (+Z) toward targetSeat with middle finger clearly upright!
        let targetYawOffset = 0;
        if (player.tauntTargetSeat !== null) {
          const tAngle = seatAngle(player.tauntTargetSeat);
          const targetPos = new THREE.Vector3(
            Math.sin(tAngle) * CHAIR_RADIUS,
            1.35,
            Math.cos(tAngle) * CHAIR_RADIUS,
          );
          const localTarget = rig.root.worldToLocal(targetPos);
          targetYawOffset = THREE.MathUtils.clamp(Math.atan2(localTarget.x, localTarget.z), -1.1, 1.1);
        }
        const thrust = Math.sin(this.elapsed * 14) * 0.08;
        rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(-0.55, -1.18 + thrust, rig.tauntBlend);
        rig.rightShoulder.rotation.y = THREE.MathUtils.lerp(0, targetYawOffset, rig.tauntBlend);
        rig.rightShoulder.rotation.z = THREE.MathUtils.lerp(-0.14, 0.06, rig.tauntBlend);
        rig.rightElbow.rotation.x = THREE.MathUtils.lerp(-1.077, -0.45, rig.tauntBlend);
        // Orient hand so fingers (+Y) point strictly UPWARD and back of hand (-Z) faces target!
        rig.rightHand.root.rotation.set(Math.PI / 2, Math.PI, 0);
        for (const child of rig.rightHand.root.children) child.visible = child.name === 'middle_finger';
      } else {
        // Seated resting pose with forearms forward on the table edge
        rig.rightShoulder.rotation.x += (-0.66 - rig.rightShoulder.rotation.x) * smooth;
        rig.rightShoulder.rotation.y += (0 - rig.rightShoulder.rotation.y) * smooth;
        rig.rightShoulder.rotation.z += (-0.14 - rig.rightShoulder.rotation.z) * smooth;
        rig.rightElbow.rotation.x += (-1.077 - rig.rightElbow.rotation.x) * smooth;
        rig.rightHand.root.rotation.set(Math.PI - 0.02, 0, 0);
        for (const child of rig.rightHand.root.children) child.visible = child.name === 'rest';
      }
    }
    this.layoutLabels();
  }

  private body = model('mannequin');
  private handTemplates = new Map<string, THREE.Group>();

  private makeHand(parent: THREE.Group, side: number) {
    const root = new THREE.Group();
    parent.add(root);
    root.position.y = -0.38;
    root.rotation.x = Math.PI - 0.02;
    // Bake each small third-person pose once; the arm itself remains articulated.
    for (const pose of ['rest', 'point', 'middle_finger'] as const) {
      if (side < 0 && pose !== 'rest') continue;
      const key = pose + side;
      if (!this.handTemplates.has(key)) {
        const hand = buildArticulatedHand(this.woodMat, this.jointMat, side);
        setHandPose(hand, pose, 1, side);
        batch(hand.root, this.woodMat, true);
        batch(hand.root, this.jointMat, true);
        const template = new THREE.Group();
        template.add(...hand.root.children.filter((child) => child instanceof THREE.Mesh));
        this.handTemplates.set(key, template);
      }
      const mesh = this.handTemplates.get(key)!.clone();
      mesh.name = pose;
      root.add(mesh);
    }
    return { root };
  }

  private layoutLabels() {
    const camera = this.camera;
    camera.updateMatrixWorld();
    const w = window.innerWidth,
      h = window.innerHeight;
    const width = Math.min(156, w * 0.16);
    const labels = this.rigs
      .filter((r) => r.root.visible)
      .map((r) => {
        const v = r.root.localToWorld(new THREE.Vector3(0, 1.68, 0.18)).project(camera);
        return { r, v, x: ((1 + v.x) * w) / 2, y: ((1 - v.y) * h) / 2 };
      })
      .sort((a, b) => a.x - b.x);
    const placed: { x: number; y: number }[] = [];
    for (const { r, v, x, y } of labels) {
      const tag = r.nameplate;
      tag.visible = v.z < 1 && v.z > 0 && x >= 0 && x <= w && y < h;
      if (!tag.visible) continue;
      const px = THREE.MathUtils.clamp(x, width / 2 + 4, w - width / 2 - 4);
      let py = Math.max(85, y);
      while (placed.some((p) => Math.abs(p.x - px) < width + 6 && Math.abs(p.y - py) < width * 0.26))
        py += width * 0.27;
      placed.push({ x: px, y: py });
      const pos = new THREE.Vector3((px * 2) / w - 1, 1 - (py * 2) / h, v.z).unproject(camera);
      const units = pos.distanceTo(
        new THREE.Vector3(((px + width) * 2) / w - 1, 1 - (py * 2) / h, v.z).unproject(camera),
      );
      tag.position.copy(r.root.worldToLocal(pos));
      tag.scale.set(units, units * 0.25, 1);
    }
  }

  private createMannequinRig(seat: number): SeatMannequinRig {
    const angle = seatAngle(seat);
    const mx = Math.sin(angle) * (CHAIR_RADIUS - 0.04);
    const mz = Math.cos(angle) * (CHAIR_RADIUS - 0.04);

    const root = new THREE.Group();
    root.position.set(mx, 0, mz);
    // Strict inward facing: local +Z (face, chest, knees, arms) points strictly toward (0, y, 0)
    root.rotation.y = Math.atan2(-mx, -mz);

    const tagSeat = (obj: THREE.Object3D) => {
      obj.userData.mannequinSeat = seat;
      this.raycastTargets.push(obj);
    };

    const joint = (parent: THREE.Group, y: number, r: number) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), this.jointMat);
      m.position.y = y;
      parent.add(m);
    };
    const pivot = (parent: THREE.Group, x: number, y: number, z = 0) => {
      const group = new THREE.Group();
      group.position.set(x, y, z);
      parent.add(group);
      return group;
    };
    const torsoPivot = pivot(root, 0, 0.653, -0.022);
    const headPivot = pivot(torsoPivot, 0, 0.58, 0.01);
    joint(torsoPivot, 0, 0.101);
    joint(headPivot, 0, 0.057);
    const limbs: Record<string, THREE.Group> = {
      pelvis: pivot(root, 0, 0.572, -0.02),
      chest: torsoPivot,
      head: headPivot,
    };
    for (const side of [-1, 1]) {
      const key = side < 0 ? 'R' : 'L';
      const thigh = (limbs[key + 'Thigh'] = pivot(root, side * 0.097, 0.557, 0.019));
      thigh.rotation.x = -Math.PI / 2;
      const shin = (limbs[key + 'Shin'] = pivot(root, side * 0.097, 0.525, 0.39));
      joint(shin, 0, 0.048);
      const shoulder = (limbs[key + 'Arm'] = pivot(torsoPivot, side * 0.207, 0.45));
      joint(shoulder, 0, 0.066);
      const elbow = (limbs[key + 'Fore'] = pivot(shoulder, 0, -0.35));
      joint(elbow, 0, 0.055);
      joint(elbow, -0.372, 0.037);
    }
    this.body.then((template) => {
      for (const [key, group] of Object.entries(limbs)) {
        const mesh = (template.getObjectByName(key) as THREE.Mesh).clone();
        mesh.material = this.woodMat;
        mesh.castShadow = mesh.receiveShadow = true;
        if (key.endsWith('Fore')) mesh.scale.y = 0.888;
        if (key === 'head' || key === 'chest' || key.endsWith('Arm')) tagSeat(mesh);
        group.add(mesh);
      }
    });
    const { RArm: rightShoulder, LArm: leftShoulder, RFore: rightElbow, LFore: leftElbow } = limbs;
    const rightHand = this.makeHand(rightElbow, 1),
      leftHand = this.makeHand(leftElbow, -1);
    // Floating Username Nameplate Sprite (always faces camera, hovers cleanly above head)
    const nameplateCanvas = document.createElement('canvas');
    nameplateCanvas.width = 512;
    nameplateCanvas.height = 128;
    const nameplateTex = new THREE.CanvasTexture(nameplateCanvas);
    nameplateTex.colorSpace = THREE.SRGBColorSpace;
    const nameplateMat = new THREE.SpriteMaterial({
      map: nameplateTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const nameplate = new THREE.Sprite(nameplateMat);
    nameplate.scale.set(0.71, 0.196, 1);
    nameplate.position.set(0, 1.744, 0.29);
    nameplate.renderOrder = 20;
    root.add(nameplate);

    return {
      seat,
      root,
      torsoPivot,
      headPivot,
      rightShoulder,
      rightElbow,
      rightHand,
      leftShoulder,
      leftElbow,
      leftHand,
      nameplate,
      nameplateCanvas,
      nameplateTex,
      lastBadgeKey: '',
      curYaw: 0,
      curPitch: 0,
      targetYaw: 0,
      targetPitch: 0,
      collapseBlend: 0,
      tauntBlend: 0,
      reachBlend: 0,
      clampedInJaw: false,
    };
  }

  private drawNameplate(
    canvas: HTMLCanvasElement,
    texture: THREE.CanvasTexture,
    name: string,
    alive: boolean,
    isActiveTurn: boolean,
  ): void {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = !alive
      ? 'rgba(38, 5, 5, 0.84)'
      : isActiveTurn
        ? 'rgba(48, 32, 6, 0.9)'
        : 'rgba(12, 10, 9, 0.82)';
    ctx.strokeStyle = !alive ? '#e03131' : isActiveTurn ? '#ffd43b' : 'rgba(219, 164, 101, 0.9)';
    ctx.lineWidth = isActiveTurn ? 6 : 5;
    ctx.beginPath();
    ctx.roundRect(16, 18, canvas.width - 32, canvas.height - 36, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#1c120b';
    for (let i = 0; i < 1600; i++)
      ctx.fillRect(15 + Math.random() * 480, 15 + Math.random() * 98, Math.random() * 6, Math.random() * 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (!alive) {
      const label = `${name} • ĐÃ ĐỨT TAY`;
      ctx.font = 'bold 30px "Georgia", serif';
      ctx.fillStyle = '#ff5252';
      ctx.fillText(label, canvas.width / 2, canvas.height / 2, 435);

      const metrics = ctx.measureText(label);
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(canvas.width / 2 - metrics.width / 2 - 4, canvas.height / 2);
      ctx.lineTo(canvas.width / 2 + metrics.width / 2 + 4, canvas.height / 2);
      ctx.stroke();
    } else {
      ctx.font = isActiveTurn ? 'bold 49px sans-serif' : 'bold 54px sans-serif';
      ctx.fillStyle = isActiveTurn ? '#ffd43b' : '#f0e2c8';
      ctx.shadowColor = isActiveTurn ? 'rgba(255, 190, 40, 0.7)' : 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = isActiveTurn ? 14 : 8;
      ctx.fillText(isActiveTurn ? `▶ ${name} ◀` : name, canvas.width / 2, canvas.height / 2, 435);
      ctx.shadowBlur = 0;
    }

    texture.needsUpdate = true;
  }
}
