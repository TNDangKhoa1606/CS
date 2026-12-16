import * as THREE from 'three';
import { MAX_SEATS, seatAngle } from '../shared/types.js';
import {
  createBasementWallTextures,
  createBulbHaloTexture,
  createConcreteFloorTexture,
  createDarkWoodTextures,
  createDustParticleTexture,
  createRustyMetalTexture,
} from './textures.js';

export const TABLE_RADIUS = 1.48;
export const TABLE_HEIGHT = 0.78;
export const CHAIR_RADIUS = 2.02;
export const EYE_HEIGHT = 1.56;

const MAX_SWIVEL_YAW = (75 * Math.PI) / 180; // ±75°
const MAX_PITCH_UP = 0.34;
const MAX_PITCH_DOWN = -0.52;

export class HorrorScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  // Swinging hanging lightbulb rig
  private bulbPivot: THREE.Group;
  private bulbMat: THREE.MeshStandardMaterial;
  private haloMat: THREE.SpriteMaterial;
  private spotLight: THREE.SpotLight;
  private pointLight: THREE.PointLight;
  private dustPoints: THREE.Points;

  // Seat & First-person camera state
  private mySeat = 0;
  private seatBasePos = new THREE.Vector3();
  private baseYaw = 0;
  private swivelYaw = 0;
  private targetSwivelYaw = 0;
  private swivelPitch = -0.22;
  private targetSwivelPitch = -0.22;
  private parallaxX = 0;
  private parallaxY = 0;

  // Input flags
  private isRightDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private keyLeft = false;
  private keyRight = false;

  // Lighting tension / scare effects
  private remainingTeeth = 16;
  private blackoutRemaining = 0;
  private redFlashRemaining = 0;
  private trauma = 0;
  private elapsed = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050404);
    this.scene.fog = new THREE.FogExp2(0x060505, 0.115);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 35);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    // Subtle cool-shadow / warm-bounce ambient fill so dark horror mood stays readable (never pitch black)
    const hemi = new THREE.HemisphereLight(0x4b4036, 0x161210, 0.55);
    this.scene.add(hemi);

    this.buildBasementRoom();
    this.buildTableAndChairs();

    // Swinging hanging tungsten lightbulb directly above the crocodile
    const bulbRig = this.buildHangingLightbulb();
    this.bulbPivot = bulbRig.pivot;
    this.bulbMat = bulbRig.bulbMat;
    this.haloMat = bulbRig.haloMat;
    this.spotLight = bulbRig.spotLight;
    this.pointLight = bulbRig.pointLight;

    // Subtle floating volumetric dust motes under the hanging bulb
    this.dustPoints = this.buildDustMotes();

    this.setSeat(0);
    this.bindControls(canvas);
  }

  public setSeat(seat: number): void {
    this.mySeat = seat;
    const angle = seatAngle(seat);
    // Seated slightly inward from chair center so first-person eye sits right where mannequin head is
    const eyeRadius = CHAIR_RADIUS - 0.18;
    const x = Math.sin(angle) * eyeRadius;
    const z = Math.cos(angle) * eyeRadius;
    this.seatBasePos.set(x, EYE_HEIGHT, z);

    // Three.js PerspectiveCamera looks along local -Z.
    // Rotating local -Z = (0, 0, -1) by rotation.y = yaw yields (-sin(yaw), 0, -cos(yaw)).
    // To face inward toward (0, 0) along (-x, -z), yaw MUST equal Math.atan2(x, z)!
    this.baseYaw = Math.atan2(x, z);
    this.swivelYaw = 0;
    this.targetSwivelYaw = 0;
    this.swivelPitch = -0.27;
    this.targetSwivelPitch = -0.27;
  }

  public getSeat(): number {
    return this.mySeat;
  }

  public setRemainingTeeth(count: number): void {
    this.remainingTeeth = Math.max(0, Math.min(16, count));
  }

  public triggerFakeout(): void {
    this.blackoutRemaining = 0.16;
    this.trauma = Math.min(1, this.trauma + 0.42);
  }

  public triggerJumpscare(isVictim: boolean): void {
    this.redFlashRemaining = isVictim ? 1.4 : 0.9;
    this.trauma = isVictim ? 1.0 : 0.65;
  }

  /**
   * Returns player's current head yaw/pitch relative to seat forward (for 12 Hz mannequin sync).
   */
  public getHeadPose(): { yaw: number; pitch: number } {
    return {
      yaw: this.swivelYaw - this.parallaxX * 0.12,
      pitch: this.swivelPitch - this.parallaxY * 0.08,
    };
  }

  public update(dt: number): void {
    this.elapsed += dt;

    // Keyboard A/D head swivel
    const keyTurnSpeed = 2.1;
    if (this.keyLeft) this.targetSwivelYaw += keyTurnSpeed * dt;
    if (this.keyRight) this.targetSwivelYaw -= keyTurnSpeed * dt;
    this.targetSwivelYaw = THREE.MathUtils.clamp(this.targetSwivelYaw, -MAX_SWIVEL_YAW, MAX_SWIVEL_YAW);
    this.targetSwivelPitch = THREE.MathUtils.clamp(this.targetSwivelPitch, MAX_PITCH_DOWN, MAX_PITCH_UP);

    // Smooth camera swivel
    const smooth = 1 - Math.exp(-10 * dt);
    this.swivelYaw += (this.targetSwivelYaw - this.swivelYaw) * smooth;
    this.swivelPitch += (this.targetSwivelPitch - this.swivelPitch) * smooth;

    // Trauma camera shake decay
    this.trauma = Math.max(0, this.trauma - dt * 1.45);
    const shake = this.trauma * this.trauma;
    const shakeX = (Math.random() - 0.5) * 0.08 * shake;
    const shakeY = (Math.random() - 0.5) * 0.08 * shake;
    const shakeRot = (Math.random() - 0.5) * 0.09 * shake;

    this.camera.position.set(
      this.seatBasePos.x + shakeX,
      this.seatBasePos.y + shakeY + Math.sin(this.elapsed * 1.6) * 0.005,
      this.seatBasePos.z
    );

    const euler = new THREE.Euler(
      this.swivelPitch - this.parallaxY * 0.065,
      this.baseYaw + this.swivelYaw - this.parallaxX * 0.095,
      shakeRot,
      'YXZ'
    );
    this.camera.quaternion.setFromEuler(euler);

    // Update swinging hanging lightbulb
    const swayAmp = this.remainingTeeth < 6 ? 0.12 : 0.055;
    this.bulbPivot.rotation.z = Math.sin(this.elapsed * 1.15) * swayAmp;
    this.bulbPivot.rotation.x = Math.cos(this.elapsed * 0.85) * (swayAmp * 0.55);

    // Gently drift volumetric dust motes under the lamp
    this.dustPoints.rotation.y = this.elapsed * 0.035;
    this.dustPoints.position.y = Math.sin(this.elapsed * 0.45) * 0.04;

    this.updateBulbLighting(dt);
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }

  private updateBulbLighting(dt: number): void {
    if (this.blackoutRemaining > 0) {
      this.blackoutRemaining = Math.max(0, this.blackoutRemaining - dt);
      this.spotLight.intensity = 0;
      this.pointLight.intensity = 0;
      this.bulbMat.emissiveIntensity = 0.05;
      this.haloMat.opacity = 0.02;
      return;
    }

    if (this.redFlashRemaining > 0) {
      this.redFlashRemaining = Math.max(0, this.redFlashRemaining - dt);
      const pulse = 0.65 + 0.35 * Math.sin(this.elapsed * 42);
      const blood = new THREE.Color(0xff1408);
      this.spotLight.color.copy(blood);
      this.pointLight.color.copy(blood);
      this.bulbMat.emissive.copy(blood);
      this.haloMat.color.copy(blood);
      this.spotLight.intensity = 24 * pulse;
      this.pointLight.intensity = 10 * pulse;
      this.bulbMat.emissiveIntensity = 5.0 * pulse;
      this.haloMat.opacity = 0.9 * pulse;
      return;
    }

    // Warm tungsten -> ominous blood-red tint when remainingTeeth < 6
    const warmColor = new THREE.Color(0xffcf86);
    const dreadColor = new THREE.Color(0xd92514);
    const tensionFactor = this.remainingTeeth < 6 ? (6 - this.remainingTeeth) / 5 : 0;
    const activeColor = warmColor.clone().lerp(dreadColor, tensionFactor * 0.85);

    let flicker = 1.0;
    if (this.remainingTeeth < 6) {
      const noise = Math.sin(this.elapsed * 37) * Math.sin(this.elapsed * 19);
      flicker = noise > 0.72 ? 0.35 + Math.random() * 0.25 : 0.9 + Math.sin(this.elapsed * 11) * 0.08;
    } else {
      flicker = 0.97 + Math.sin(this.elapsed * 6.5) * 0.03;
    }

    this.spotLight.color.copy(activeColor);
    this.pointLight.color.copy(activeColor);
    this.bulbMat.emissive.copy(activeColor);
    this.haloMat.color.copy(activeColor);
    this.spotLight.intensity = 22.0 * flicker;
    this.pointLight.intensity = 6.2 * flicker;
    this.bulbMat.emissiveIntensity = 3.2 * flicker;
    this.haloMat.opacity = 0.62 * flicker;
  }

  private buildBasementRoom(): void {
    const floorTex = createConcreteFloorTexture();
    const wallTex = createBasementWallTextures();
    const rustTex = createRustyMetalTexture();

    // Floor
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.92,
        metalness: 0.05,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Ceiling
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshStandardMaterial({
        color: 0x0f0d0c,
        roughness: 0.96,
      })
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = 3.6;
    this.scene.add(ceiling);

    // 4 Concrete/Brick Basement Walls
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.045,
      roughness: 0.94,
      metalness: 0.04,
    });

    const wallPositions: Array<[number, number, number, number]> = [
      [0, 1.8, -5.2, 0],
      [0, 1.8, 5.2, Math.PI],
      [-5.2, 1.8, 0, Math.PI / 2],
      [5.2, 1.8, 0, -Math.PI / 2],
    ];

    for (const [x, y, z, ry] of wallPositions) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 3.8), wallMat);
      wall.position.set(x, y, z);
      wall.rotation.y = ry;
      wall.receiveShadow = true;
      this.scene.add(wall);
    }

    // Rusty vertical corner pipes + overhead ceiling pipes/conduits
    const pipeMat = new THREE.MeshStandardMaterial({
      map: rustTex,
      roughness: 0.7,
      metalness: 0.68,
    });
    const corners: Array<[number, number]> = [
      [-4.6, -4.6],
      [4.6, -4.6],
      [-4.6, 4.6],
      [4.6, 4.6],
    ];
    for (const [cx, cz] of corners) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 3.6, 10), pipeMat);
      pipe.position.set(cx, 1.8, cz);
      this.scene.add(pipe);
    }

    // Ceiling pipes & sagging electrical conduit
    for (const zOff of [-2.4, 2.4]) {
      const hPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 10.2, 10), pipeMat);
      hPipe.rotation.z = Math.PI / 2;
      hPipe.position.set(0, 3.38, zOff);
      this.scene.add(hPipe);
    }
    const wireMat = new THREE.MeshStandardMaterial({ color: 0x111010, roughness: 0.9 });
    const crossWire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 6.2, 6), wireMat);
    crossWire.rotation.x = Math.PI / 2;
    crossWire.position.set(-1.3, 3.28, 0);
    this.scene.add(crossWire);
  }

  private buildTableAndChairs(): void {
    const wood = createDarkWoodTextures();
    const tableMat = new THREE.MeshStandardMaterial({
      map: wood.map,
      bumpMap: wood.bumpMap,
      bumpScale: 0.02,
      roughnessMap: wood.roughnessMap,
      roughness: 0.85,
      metalness: 0.06,
    });

    // Round scratched dark oak tabletop
    const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.075, 44), tableMat);
    top.position.y = TABLE_HEIGHT;
    top.castShadow = true;
    top.receiveShadow = true;
    this.scene.add(top);

    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(TABLE_RADIUS - 0.14, TABLE_RADIUS - 0.14, 0.09, 32),
      tableMat
    );
    apron.position.y = TABLE_HEIGHT - 0.07;
    this.scene.add(apron);

    // Central heavy pedestal & 4 legs
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, TABLE_HEIGHT - 0.1, 14), tableMat);
    pedestal.position.y = (TABLE_HEIGHT - 0.1) / 2;
    pedestal.castShadow = true;
    this.scene.add(pedestal);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.78), tableMat);
      foot.position.set(Math.sin(a) * 0.36, 0.05, Math.cos(a) * 0.36);
      foot.rotation.y = a;
      foot.castShadow = true;
      this.scene.add(foot);
    }

    // 6 wooden chairs arranged evenly in a 60° circle, strictly facing inward toward (0, y, 0)
    // Convention: local +Z = FRONT (toward table), local -Z = BACK (chair backrest)
    const chairMat = new THREE.MeshStandardMaterial({
      map: wood.map,
      color: 0x9c7b60,
      roughness: 0.86,
      metalness: 0.04,
    });

    for (let seat = 0; seat < MAX_SEATS; seat++) {
      const angle = seatAngle(seat);
      const cx = Math.sin(angle) * CHAIR_RADIUS;
      const cz = Math.cos(angle) * CHAIR_RADIUS;

      const chair = new THREE.Group();
      chair.position.set(cx, 0, cz);
      // Local +Z rotated by atan2(-x, -z) points strictly inward toward (0, 0, 0)
      chair.rotation.y = Math.atan2(-cx, -cz);

      const seatMesh = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.5), chairMat);
      seatMesh.position.y = 0.46;
      seatMesh.castShadow = true;
      seatMesh.receiveShadow = true;
      chair.add(seatMesh);

      const legOffsets: Array<[number, number]> = [
        [-0.21, -0.2],
        [0.21, -0.2],
        [-0.21, 0.2],
        [0.21, 0.2],
      ];
      for (const [lx, lz] of legOffsets) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.46, 8), chairMat);
        leg.position.set(lx, 0.23, lz);
        leg.castShadow = true;
        chair.add(leg);
      }

      // Backrest sits strictly at local -Z (behind the seated mannequin)
      for (const bx of [-0.21, 0.21]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.64, 8), chairMat);
        post.position.set(bx, 0.78, -0.22);
        post.castShadow = true;
        chair.add(post);
      }
      for (const by of [0.74, 0.99]) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.03), chairMat);
        slat.position.set(0, by, -0.22);
        slat.castShadow = true;
        chair.add(slat);
      }

      this.scene.add(chair);
    }
  }

  private buildHangingLightbulb(): {
    pivot: THREE.Group;
    bulbMat: THREE.MeshStandardMaterial;
    haloMat: THREE.SpriteMaterial;
    spotLight: THREE.SpotLight;
    pointLight: THREE.PointLight;
  } {
    const pivot = new THREE.Group();
    pivot.position.set(0, 3.6, 0);
    this.scene.add(pivot);

    const cordLength = 1.28;
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, cordLength, 8),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 })
    );
    cord.position.y = -cordLength / 2;
    pivot.add(cord);

    const rustTex = createRustyMetalTexture();
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.14, 20, 1, true),
      new THREE.MeshStandardMaterial({
        map: rustTex,
        side: THREE.DoubleSide,
        roughness: 0.62,
        metalness: 0.72,
      })
    );
    shade.position.y = -cordLength;
    pivot.add(shade);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff4d8,
      emissive: 0xffcf86,
      emissiveIntensity: 3.2,
      roughness: 0.15,
    });
    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), bulbMat);
    bulbMesh.position.y = -cordLength - 0.068;
    pivot.add(bulbMesh);

    // Warm soft radial halo sprite around the bare tungsten bulb
    const haloMat = new THREE.SpriteMaterial({
      map: createBulbHaloTexture(),
      color: 0xffcf86,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloMat);
    haloSprite.position.y = -cordLength - 0.068;
    haloSprite.scale.set(0.68, 0.68, 1);
    pivot.add(haloSprite);

    // Primary shadow-casting downward SpotLight over the table & crocodile
    const spotLight = new THREE.SpotLight(0xffcf86, 22.0, 13, Math.PI * 0.48, 0.56, 1.25);
    spotLight.position.set(0, -cordLength - 0.08, 0);
    spotLight.castShadow = true;
    spotLight.shadow.mapSize.width = 1024;
    spotLight.shadow.mapSize.height = 1024;
    spotLight.shadow.bias = -0.0004;
    spotLight.shadow.camera.near = 0.4;
    spotLight.shadow.camera.far = 9.0;

    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, -3.2, 0);
    pivot.add(spotTarget);
    spotLight.target = spotTarget;
    pivot.add(spotLight);

    // Warm PointLight fill so all 5 mannequins' wooden faces and brick walls catch dramatic warm shadows
    const pointLight = new THREE.PointLight(0xffcf86, 8.2, 13.5, 1.25);
    pointLight.position.set(0, -cordLength - 0.16, 0);
    pivot.add(pointLight);

    return { pivot, bulbMat, haloMat, spotLight, pointLight };
  }

  private buildDustMotes(): THREE.Points {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(Math.random()) * 1.9;
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = 0.95 + Math.random() * 1.4;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: createDustParticleTexture(),
      color: 0xffe4b8,
      size: 0.042,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    this.scene.add(points);
    return points;
  }

  private bindControls(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      this.parallaxX = nx;
      this.parallaxY = ny;

      if (this.isRightDragging) {
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.targetSwivelYaw -= dx * 0.0055;
        this.targetSwivelPitch -= dy * 0.004;
      }
    });

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 2) {
        this.isRightDragging = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 2) {
        this.isRightDragging = false;
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.isTypingInInput()) return;
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.keyLeft = true;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') this.keyRight = true;
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.keyLeft = false;
      if (e.code === 'KeyD' || e.code === 'ArrowRight') this.keyRight = false;
    });
  }

  private isTypingInInput(): boolean {
    const el = document.activeElement;
    return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
  }
}
