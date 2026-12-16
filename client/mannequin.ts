import * as THREE from 'three';
import { MAX_SEATS, seatAngle, type PlayerPublicState } from '../shared/types.js';
import { CHAIR_RADIUS } from './scene.js';
import { createMannequinWoodTextures } from './textures.js';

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
  scale = 1
): ArticulatedHand {
  const root = new THREE.Group();
  root.scale.setScalar(scale);

  // Sculpted wooden palm (slightly wider at knuckles, rounded sides)
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.092, 0.032), woodMat);
  palm.position.set(0, 0.048, 0);
  palm.castShadow = true;
  palm.receiveShadow = true;
  root.add(palm);

  // Thumb muscle pad (thenar eminence) on palm side
  const thumbPad = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), woodMat);
  thumbPad.scale.set(0.95, 1.35, 0.72);
  thumbPad.position.set(0.034 * mirrorX, 0.036, 0.011);
  root.add(thumbPad);

  const makeFinger = (
    x: number,
    y: number,
    z: number,
    segLens: [number, number, number],
    baseRadius: number
  ): FingerRig => {
    const knuckle = new THREE.Group();
    knuckle.position.set(x * mirrorX, y, z);

    const kBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 1.12, 10, 10), jointMat);
    knuckle.add(kBall);

    const seg1 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.88, baseRadius * 1.0, segLens[0], 9),
      woodMat
    );
    seg1.position.y = segLens[0] * 0.5;
    seg1.castShadow = true;
    knuckle.add(seg1);

    const pip = new THREE.Group();
    pip.position.y = segLens[0];
    knuckle.add(pip);

    const pBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.94, 9, 9), jointMat);
    pip.add(pBall);

    const seg2 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.74, baseRadius * 0.86, segLens[1], 9),
      woodMat
    );
    seg2.position.y = segLens[1] * 0.5;
    seg2.castShadow = true;
    pip.add(seg2);

    const dip = new THREE.Group();
    dip.position.y = segLens[1];
    pip.add(dip);

    const dBall = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.78, 8, 8), jointMat);
    dip.add(dBall);

    const seg3 = new THREE.Mesh(
      new THREE.CylinderGeometry(baseRadius * 0.52, baseRadius * 0.72, segLens[2], 9),
      woodMat
    );
    seg3.position.y = segLens[2] * 0.5;
    seg3.castShadow = true;
    dip.add(seg3);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(baseRadius * 0.52, 8, 8), woodMat);
    tip.position.y = segLens[2];
    dip.add(tip);

    root.add(knuckle);
    return { knuckle, pip, dip };
  };

  // Thumb on +X side (for right hand)
  const thumb = makeFinger(0.048, 0.042, 0.012, [0.032, 0.028, 0.022], 0.0115);
  // Four fingers across the top of the palm (+Y = 0.094)
  const index = makeFinger(0.031, 0.094, 0.0, [0.042, 0.030, 0.022], 0.0102);
  const middle = makeFinger(0.009, 0.097, 0.0, [0.048, 0.034, 0.025], 0.0108);
  const ring = makeFinger(-0.014, 0.094, 0.0, [0.043, 0.030, 0.022], 0.010);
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
  mirrorX = 1
): void {
  const k = 1 - Math.exp(-18 * dt);
  const lerpVal = (cur: number, target: number) => cur + (target - cur) * k;

  if (mode === 'middle_finger') {
    // Middle finger extended prominently straight upward
    setFingerCurl(hand.middle, -0.04, 0.02, 0.02, dt);

    // Index, ring, pinky tightly curled down into the palm (~95° knuckle, ~90° middle, ~55° distal)
    setFingerCurl(hand.index, 1.66, 1.58, 0.92, dt);
    setFingerCurl(hand.ring, 1.68, 1.60, 0.94, dt);
    setFingerCurl(hand.pinky, 1.72, 1.56, 0.90, dt);

    // Thumb folded naturally across the front of the curled index/middle knuckles
    hand.thumb.knuckle.rotation.z = lerpVal(hand.thumb.knuckle.rotation.z, 0.88 * mirrorX);
    hand.thumb.knuckle.rotation.y = lerpVal(hand.thumb.knuckle.rotation.y, -0.62 * mirrorX);
    setFingerCurl(hand.thumb, 0.68, 0.72, 0.45, dt);
  } else if (mode === 'point') {
    setFingerCurl(hand.index, -0.04, 0.04, 0.02, dt);
    setFingerCurl(hand.middle, 1.45, 1.35, 0.75, dt);
    setFingerCurl(hand.ring, 1.52, 1.4, 0.8, dt);
    setFingerCurl(hand.pinky, 1.58, 1.42, 0.82, dt);
    hand.thumb.knuckle.rotation.z = lerpVal(hand.thumb.knuckle.rotation.z, 0.72 * mirrorX);
    hand.thumb.knuckle.rotation.y = lerpVal(hand.thumb.knuckle.rotation.y, -0.45 * mirrorX);
    setFingerCurl(hand.thumb, 0.55, 0.55, 0.35, dt);
  } else {
    setFingerCurl(hand.index, 0.38, 0.35, 0.25, dt);
    setFingerCurl(hand.middle, 0.42, 0.38, 0.28, dt);
    setFingerCurl(hand.ring, 0.46, 0.42, 0.3, dt);
    setFingerCurl(hand.pinky, 0.5, 0.45, 0.32, dt);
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
  private hand: ArticulatedHand;
  private active = false;
  private blend = 0;
  private elapsed = 0;

  constructor(woodMat: THREE.Material, jointMat: THREE.Material) {
    this.root = new THREE.Group();
    this.armPivot = new THREE.Group();
    this.root.add(this.armPivot);

    // Wrist ball joint at pivot origin
    const wristBall = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 12), jointMat);
    this.armPivot.add(wristBall);

    // Forearm enters from bottom-right angling up-left into the wrist
    const forearmGroup = new THREE.Group();
    forearmGroup.rotation.set(0.32, 0, 0.34);
    this.armPivot.add(forearmGroup);

    const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.044, 0.44, 12), woodMat);
    forearm.position.y = -0.22;
    forearmGroup.add(forearm);

    // Articulated right hand: palm (+Z) faces mostly back-left toward the player (3/4 inward angle)
    this.hand = buildArticulatedHand(woodMat, jointMat, 1, 1.32);
    this.hand.root.rotation.set(-0.14, -0.38, 0.12);
    this.armPivot.add(this.hand.root);

    // Subtle warm bounce fill light so the player's own wooden hand & ball joints aren't backlit into pure black
    const handFillLight = new THREE.PointLight(0xffd296, 1.35, 1.4, 1.5);
    handFillLight.position.set(-0.12, 0.18, 0.34);
    this.armPivot.add(handFillLight);

    // Initialize directly into middle-finger pose so first frame looks crisp
    setHandPose(this.hand, 'middle_finger', 1.0, 1);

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
      THREE.MathUtils.lerp(0.34, 0.19, this.blend),
      THREE.MathUtils.lerp(-0.56, -0.21, this.blend) + bobY,
      THREE.MathUtils.lerp(-0.34, -0.46, this.blend) - thrustZ
    );
    this.armPivot.rotation.set(
      THREE.MathUtils.lerp(0.45, 0.05, this.blend),
      swayRot,
      THREE.MathUtils.lerp(-0.28, 0.04, this.blend) + swayRot * 0.5
    );

    setHandPose(this.hand, 'middle_finger', dt, 1);
  }
}

interface SeatMannequinRig {
  seat: number;
  root: THREE.Group;
  torsoPivot: THREE.Group;
  headPivot: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightHand: ArticulatedHand;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftHand: ArticulatedHand;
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
  private socketMat: THREE.MeshStandardMaterial;
  private mySeat = -1;
  private elapsed = 0;

  constructor(camera: THREE.Camera) {
    const wood = createMannequinWoodTextures();
    this.woodMat = new THREE.MeshStandardMaterial({
      map: wood.map,
      bumpMap: wood.bumpMap,
      bumpScale: 0.012,
      roughness: 0.68,
      metalness: 0.04,
    });
    this.jointMat = new THREE.MeshStandardMaterial({
      color: 0x3f2717,
      roughness: 0.62,
      metalness: 0.14,
    });
    this.socketMat = new THREE.MeshStandardMaterial({
      color: 0x070505,
      roughness: 0.95,
    });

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
    getToothWorldPos: (toothId: number) => THREE.Vector3 | null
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
      rig.targetYaw = player.headYaw;
      rig.targetPitch = player.headPitch;
      rig.curYaw += (rig.targetYaw - rig.curYaw) * smooth;
      rig.curPitch += (rig.targetPitch - rig.curPitch) * smooth;

      // Collapse backward limply when eliminated
      const targetCollapse = player.alive ? 0 : 1;
      rig.collapseBlend += (targetCollapse - rig.collapseBlend) * (1 - Math.exp(-5.5 * dt));

      const breathe = player.alive ? Math.sin(this.elapsed * 2.1 + rig.seat * 1.1) * 0.016 : 0;
      rig.torsoPivot.rotation.x = THREE.MathUtils.lerp(breathe, -0.52, rig.collapseBlend);
      rig.torsoPivot.rotation.z = THREE.MathUtils.lerp(0, 0.14 * (rig.seat % 2 === 0 ? 1 : -1), rig.collapseBlend);

      rig.headPivot.rotation.y = THREE.MathUtils.lerp(rig.curYaw, 0.22, rig.collapseBlend);
      rig.headPivot.rotation.x = THREE.MathUtils.lerp(-rig.curPitch * 0.72, -0.58, rig.collapseBlend);
      rig.headPivot.rotation.z = THREE.MathUtils.lerp(0, 0.25, rig.collapseBlend);

      // Left arm rests forward on the round table edge (or hangs lifelessly when dead)
      rig.leftShoulder.rotation.x = THREE.MathUtils.lerp(-0.55, 0.18, rig.collapseBlend);
      rig.leftShoulder.rotation.z = THREE.MathUtils.lerp(0.14, 0.35, rig.collapseBlend);
      rig.leftElbow.rotation.x = THREE.MathUtils.lerp(-0.82, -0.1, rig.collapseBlend);
      setHandPose(rig.leftHand, 'rest', dt, -1);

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
        rig.rightHand.root.rotation.set(Math.PI, 0, 0);
        setHandPose(rig.rightHand, 'rest', dt, 1);
      } else if (rig.reachBlend > 0.05) {
        let yawBias = 0;
        if (player.hoverTooth !== null) {
          const toothWorld = getToothWorldPos(player.hoverTooth);
          if (toothWorld) {
            const localPos = rig.root.worldToLocal(toothWorld.clone());
            yawBias = THREE.MathUtils.clamp(Math.atan2(localPos.x, localPos.z) * 0.65, -0.35, 0.35);
          }
        }
        const tremble = rig.clampedInJaw ? Math.sin(this.elapsed * 45) * 0.05 : Math.sin(this.elapsed * 8) * 0.015;
        rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(-0.55, -1.28 + tremble, rig.reachBlend);
        rig.rightShoulder.rotation.y = THREE.MathUtils.lerp(0, yawBias, rig.reachBlend);
        rig.rightShoulder.rotation.z = THREE.MathUtils.lerp(-0.14, 0.14, rig.reachBlend);
        rig.rightElbow.rotation.x = THREE.MathUtils.lerp(-0.82, -0.18, rig.reachBlend);
        rig.rightHand.root.rotation.set(Math.PI, 0, 0);
        setHandPose(rig.rightHand, 'point', dt, 1);
      } else if (rig.tauntBlend > 0.05) {
        // Raise right arm forward over the table (+Z) toward targetSeat with middle finger clearly upright!
        let targetYawOffset = 0;
        if (player.tauntTargetSeat !== null) {
          const tAngle = seatAngle(player.tauntTargetSeat);
          const targetPos = new THREE.Vector3(
            Math.sin(tAngle) * CHAIR_RADIUS,
            1.35,
            Math.cos(tAngle) * CHAIR_RADIUS
          );
          const localTarget = rig.root.worldToLocal(targetPos);
          targetYawOffset = THREE.MathUtils.clamp(Math.atan2(localTarget.x, localTarget.z), -1.1, 1.1);
        }
        const thrust = Math.sin(this.elapsed * 14) * 0.08;
        rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(-0.55, -1.18 + thrust, rig.tauntBlend);
        rig.rightShoulder.rotation.y = THREE.MathUtils.lerp(0, targetYawOffset, rig.tauntBlend);
        rig.rightShoulder.rotation.z = THREE.MathUtils.lerp(-0.14, 0.06, rig.tauntBlend);
        rig.rightElbow.rotation.x = THREE.MathUtils.lerp(-0.82, -0.45, rig.tauntBlend);
        // Orient hand so fingers (+Y) point strictly UPWARD and back of hand (-Z) faces target!
        rig.rightHand.root.rotation.set(Math.PI / 2, Math.PI, 0);
        setHandPose(rig.rightHand, 'middle_finger', dt, 1);
      } else {
        // Seated resting pose with forearms forward on the table edge
        rig.rightShoulder.rotation.x += (-0.55 - rig.rightShoulder.rotation.x) * smooth;
        rig.rightShoulder.rotation.y += (0 - rig.rightShoulder.rotation.y) * smooth;
        rig.rightShoulder.rotation.z += (-0.14 - rig.rightShoulder.rotation.z) * smooth;
        rig.rightElbow.rotation.x += (-0.82 - rig.rightElbow.rotation.x) * smooth;
        rig.rightHand.root.rotation.set(Math.PI, 0, 0);
        setHandPose(rig.rightHand, 'rest', dt, 1);
      }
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

    // Pelvis seated on chair
    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.14, 14), this.woodMat);
    pelvis.position.set(0, 0.56, -0.02);
    pelvis.castShadow = true;
    root.add(pelvis);

    // Seated thighs extending FORWARD (+Z) over the chair seat + shins dropping down
    for (const sx of [-0.11, 0.11]) {
      const hip = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 10), this.jointMat);
      hip.position.set(sx, 0.54, 0.02);
      root.add(hip);

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.36, 10), this.woodMat);
      thigh.rotation.x = Math.PI / 2;
      thigh.position.set(sx, 0.54, 0.2);
      thigh.castShadow = true;
      root.add(thigh);

      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), this.jointMat);
      knee.position.set(sx, 0.52, 0.38);
      root.add(knee);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.032, 0.44, 10), this.woodMat);
      shin.position.set(sx, 0.28, 0.38);
      shin.castShadow = true;
      root.add(shin);
    }

    // Torso pivot at waist
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.64, -0.02);
    root.add(torsoPivot);

    const waistJoint = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), this.jointMat);
    torsoPivot.add(waistJoint);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.125, 0.44, 14), this.woodMat);
    chest.position.y = 0.27;
    chest.castShadow = true;
    chest.receiveShadow = true;
    tagSeat(chest);
    torsoPivot.add(chest);

    // Neck & Head pivot (face strictly on +Z side!)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.55, 0.01);
    torsoPivot.add(headPivot);

    const neckJoint = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 10), this.jointMat);
    headPivot.add(neckJoint);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.138, 18, 16), this.woodMat);
    head.scale.set(0.88, 1.16, 0.96);
    head.position.y = 0.16;
    head.castShadow = true;
    head.receiveShadow = true;
    tagSeat(head);
    headPivot.add(head);

    // Recessed dark eye sockets on FRONT (+Z) so gaze direction is unmistakable
    for (const ex of [-0.046, 0.046]) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.031, 10, 10), this.socketMat);
      socket.scale.set(1.12, 0.86, 0.45);
      socket.position.set(ex, 0.18, 0.122);
      headPivot.add(socket);

      // Subtle dark brow ridge above each eye
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.014, 0.022), this.jointMat);
      brow.position.set(ex, 0.215, 0.122);
      headPivot.add(brow);
    }

    // Carved wooden nose ridge on FRONT (+Z)
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.062, 5), this.woodMat);
    nose.rotation.x = Math.PI * 0.44;
    nose.position.set(0, 0.148, 0.138);
    headPivot.add(nose);

    // Carved wooden mouth seam on FRONT (+Z)
    const mouthSeam = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.009, 0.012), this.socketMat);
    mouthSeam.position.set(0, 0.092, 0.122);
    headPivot.add(mouthSeam);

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
    nameplate.scale.set(0.95, 0.24, 1);
    nameplate.position.set(0, 0.46, 0);
    nameplate.renderOrder = 20;
    headPivot.add(nameplate);

    // Right Arm (at -X because mannequin faces +Z)
    const rightShoulder = new THREE.Group();
    rightShoulder.position.set(-0.22, 0.44, 0.0);
    torsoPivot.add(rightShoulder);

    rightShoulder.add(new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 10), this.jointMat));

    const rUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.34, 10), this.woodMat);
    rUpperArm.position.y = -0.17;
    rUpperArm.castShadow = true;
    tagSeat(rUpperArm);
    rightShoulder.add(rUpperArm);

    const rightElbow = new THREE.Group();
    rightElbow.position.y = -0.35;
    rightShoulder.add(rightElbow);

    rightElbow.add(new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), this.jointMat));

    const rForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.36, 10), this.woodMat);
    rForearm.position.y = -0.18;
    rForearm.castShadow = true;
    rightElbow.add(rForearm);

    const rWristBall = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), this.jointMat);
    rWristBall.position.y = -0.37;
    rightElbow.add(rWristBall);

    const rightHand = buildArticulatedHand(this.woodMat, this.jointMat, 1, 1.0);
    rightHand.root.position.y = -0.38;
    rightHand.root.rotation.set(Math.PI, 0, 0);
    rightElbow.add(rightHand.root);

    // Left Arm (at +X)
    const leftShoulder = new THREE.Group();
    leftShoulder.position.set(0.22, 0.44, 0.0);
    torsoPivot.add(leftShoulder);

    leftShoulder.add(new THREE.Mesh(new THREE.SphereGeometry(0.054, 10, 10), this.jointMat));

    const lUpperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.34, 10), this.woodMat);
    lUpperArm.position.y = -0.17;
    lUpperArm.castShadow = true;
    tagSeat(lUpperArm);
    leftShoulder.add(lUpperArm);

    const leftElbow = new THREE.Group();
    leftElbow.position.y = -0.35;
    leftShoulder.add(leftElbow);

    leftElbow.add(new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), this.jointMat));

    const lForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.34, 10), this.woodMat);
    lForearm.position.y = -0.17;
    lForearm.castShadow = true;
    leftElbow.add(lForearm);

    const lWristBall = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), this.jointMat);
    lWristBall.position.y = -0.35;
    leftElbow.add(lWristBall);

    const leftHand = buildArticulatedHand(this.woodMat, this.jointMat, -1, 1.0);
    leftHand.root.position.y = -0.36;
    leftHand.root.rotation.set(Math.PI, 0, 0);
    leftElbow.add(leftHand.root);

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
    isActiveTurn: boolean
  ): void {
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = !alive
      ? 'rgba(38, 5, 5, 0.84)'
      : isActiveTurn
        ? 'rgba(48, 32, 6, 0.9)'
        : 'rgba(12, 10, 9, 0.82)';
    ctx.strokeStyle = !alive ? '#e03131' : isActiveTurn ? '#ffd43b' : 'rgba(235, 208, 165, 0.5)';
    ctx.lineWidth = isActiveTurn ? 4 : 2.5;
    ctx.beginPath();
    ctx.roundRect(16, 18, canvas.width - 32, canvas.height - 36, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (!alive) {
      const label = `${name} • ĐÃ ĐỨT TAY`;
      ctx.font = 'bold 30px "Georgia", serif';
      ctx.fillStyle = '#ff5252';
      ctx.fillText(label, canvas.width / 2, canvas.height / 2);

      const metrics = ctx.measureText(label);
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(canvas.width / 2 - metrics.width / 2 - 4, canvas.height / 2);
      ctx.lineTo(canvas.width / 2 + metrics.width / 2 + 4, canvas.height / 2);
      ctx.stroke();
    } else {
      ctx.font = isActiveTurn ? 'bold 38px "Georgia", serif' : '600 34px "Georgia", serif';
      ctx.fillStyle = isActiveTurn ? '#ffd43b' : '#f0e2c8';
      ctx.shadowColor = isActiveTurn ? 'rgba(255, 190, 40, 0.7)' : 'rgba(0, 0, 0, 0.95)';
      ctx.shadowBlur = isActiveTurn ? 14 : 8;
      ctx.fillText(isActiveTurn ? `▶ ${name} ◀` : name, canvas.width / 2, canvas.height / 2);
      ctx.shadowBlur = 0;
    }

    texture.needsUpdate = true;
  }
}
