import { batch } from './models.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import * as THREE from 'three';
import { MAX_SEATS, seatAngle } from '../shared/types.js';
import { surface, createBulbHaloTexture, createDustParticleTexture } from './textures.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
export const TABLE_RADIUS = 1.15;
export const TABLE_HEIGHT = 0.76;
export const CHAIR_RADIUS = 1.65;
export const EYE_HEIGHT = 1.38;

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
  private composer: EffectComposer;
  private grade: ShaderPass;
  private chairs: THREE.Group[] = [];
  public focusing = false;
  private lean = 0;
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
    this.scene.fog = new THREE.FogExp2(0x0b0a08, 0.09);

    this.camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.05, 35);
    this.scene.add(this.camera);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;

    // Subtle cool-shadow / warm-bounce ambient fill so dark horror mood stays readable (never pitch black)
    const hemi = new THREE.HemisphereLight(0x3d3224, 0x120f0c, 0.45);
    this.scene.add(hemi);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    new RGBELoader().load(
      '/textures/env.hdr',
      (hdr) => {
        this.scene.environment = pmrem.fromEquirectangular(hdr).texture;
        hdr.dispose();
        pmrem.dispose();
      },
      undefined,
      () => {
        const studio = new RoomEnvironment();
        this.scene.environment = pmrem.fromScene(studio).texture;
        studio.dispose();
        pmrem.dispose();
      },
    );
    this.scene.environmentIntensity = 0.32;
    this.composer = new EffectComposer(this.renderer);
    this.composer.renderTarget2.samples = 2;

    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
      vertexShader: `varying vec2 uv0;
        void main(){uv0=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 uv0;
        uniform sampler2D tDiffuse;
        uniform float time;
        void main(){
          vec2 p=uv0-.5;
          float d=dot(p,p);
          vec2 shift=p*d*.003;
          vec3 c=texture2D(tDiffuse,uv0).rgb;
          c.r=texture2D(tDiffuse,uv0+shift).r;
          c.b=texture2D(tDiffuse,uv0-shift).b;
          float l=dot(c,vec3(.2126,.7152,.0722));
          c=mix(c,vec3(l),.23)*vec3(1.,.98,.94);
          float noise=fract(52.982*fract(dot(gl_FragCoord.xy+time,vec2(.06711,.005837))))-.5;
          c=pow(max(c,vec3(0.)),vec3(1.055))*(1.-.74*smoothstep(.07,.49,d));
          gl_FragColor=vec4(max(vec3(0.),c+noise*(.001+.046*sqrt(l))),1.);
        }`,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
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
    this.buildHaze();
    this.dustPoints = this.buildDustMotes();

    this.setSeat(0);
    this.bindControls(canvas);
  }

  public setSeat(seat: number): void {
    this.mySeat = seat;
    this.chairs.forEach((c, i) => (c.visible = i !== seat));
    const angle = seatAngle(seat);
    // Pull back to include adjacent seats at 54 degrees without lens distortion
    const eyeRadius = 2.54;
    const x = Math.sin(angle) * eyeRadius;
    const z = Math.cos(angle) * eyeRadius;
    this.seatBasePos.set(x, EYE_HEIGHT, z);

    // Three.js PerspectiveCamera looks along local -Z.
    // Rotating local -Z = (0, 0, -1) by rotation.y = yaw yields (-sin(yaw), 0, -cos(yaw)).
    // To face inward toward (0, 0) along (-x, -z), yaw MUST equal Math.atan2(x, z)!
    this.baseYaw = Math.atan2(x, z);
    this.swivelYaw = 0;
    this.targetSwivelYaw = 0;
    this.swivelPitch = -0.083;
    this.targetSwivelPitch = -0.083;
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

    // Lean over the rim to pick teeth, then settle back to see both neighbours.
    this.lean += ((this.focusing ? 1 : 0) - this.lean) * (1 - Math.exp(-9 * dt));
    const radiusScale = 1 - this.lean * (1 - 1.78 / 2.54);
    this.camera.position.set(
      this.seatBasePos.x * radiusScale + shakeX,
      this.seatBasePos.y + 0.093 * (1 - this.lean) + shakeY + Math.sin(this.elapsed * 1.6) * 0.005,
      this.seatBasePos.z * radiusScale,
    );

    const euler = new THREE.Euler(
      this.swivelPitch - this.lean * 0.201 - this.parallaxY * 0.009,
      this.baseYaw + this.swivelYaw - this.parallaxX * 0.012,
      shakeRot,
      'YXZ',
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
    this.mist.forEach((m, i) => {
      const t = (i / 9 + this.elapsed * 0.083) % 1;
      const a = this.baseYaw + Math.sin(i * 13 + 2 * t) * 0.97;
      m.position.set(-Math.sin(a) * 0.58, 1.03 + t * 1.13, -Math.cos(a) * 0.58);
      m.scale.set(0.68 + t * 0.5, 0.73 + t * 0.42, 1);
      m.material.rotation = i + this.elapsed * 0.095;
      m.material.opacity = 0.052 * Math.sin(t * Math.PI) * Math.min(this.pointLight.intensity / 5, 1);
    });
  }

  public render(): void {
    this.grade.uniforms.time.value = this.elapsed;
    this.scene.environmentIntensity = this.blackoutRemaining > 0 ? 0 : 0.58;
    this.composer.render();
  }

  public resize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.composer.setSize(window.innerWidth, window.innerHeight);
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
    const warmColor = new THREE.Color(0xffdfb7);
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
    this.spotLight.intensity = 6.4 * flicker;
    this.pointLight.intensity = 5.4 * flicker;
    this.bulbMat.emissiveIntensity = 3.2 * flicker;
    this.haloMat.opacity = 0.62 * flicker;
  }

  private mist: THREE.Sprite[] = [];
  private buildHaze() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const pixels = ctx.createImageData(128, 128);
    for (let i = 0; i < 128 * 128; i++) {
      const x = ((i % 128) - 64) / 64,
        y = (Math.floor(i / 128) - 64) / 64;
      const wisps =
        Math.sin(8 * x + Math.sin(6 * y)) +
        Math.cos(7 * y + Math.sin(11 * x)) +
        0.4 * Math.sin(16 * x + 13 * y);
      pixels.data.set([255, 255, 255, Math.max(0, 1 - x * x - y * y) ** 2 * (135 + 42 * wisps)], 4 * i);
    }
    ctx.putImageData(pixels, 0, 0);
    const map = new THREE.CanvasTexture(canvas);
    for (let i = 0; i < 9; i++) {
      const cloud = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map,
          color: 0xffdaa2,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      this.scene.add(cloud);
      this.mist.push(cloud);
    }
  }

  private contact(parent: THREE.Object3D, x: number, y: number, z: number, width: number) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width), this.shadow);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
  }
  private shadow = new THREE.MeshBasicMaterial({
    map: createBulbHaloTexture(),
    color: 0,
    transparent: true,
    depthWrite: false,
    opacity: 0.89,
  });

  private buildBasementRoom(): void {
    const brick = surface('brick', 0x997668, 2, 1);
    const plaster = surface('plaster', 0x827f7b, 2, 1);
    const iron = surface('rusted_iron', 0x867365, 1, 4, 0.64);
    const rubber = new THREE.MeshStandardMaterial({ color: 0x171411 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    };
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      add(
        new THREE.PlaneGeometry(5.2, 2.7),
        i % 2 ? brick : plaster,
        -2.6 * Math.sin(a),
        1.35,
        -2.6 * Math.cos(a),
      ).rotation.y = a;
      const pipe = new THREE.Group();
      pipe.rotation.y = a;
      this.scene.add(pipe);
      for (const [x, y, r] of [
        [1.48, 2.37, 0.061],
        [2.32, 2.22, 0.038],
      ]) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 5.2, 20), iron);
        tube.rotation.x = Math.PI / 2;
        tube.position.set(x, y, 0);
        pipe.add(tube);
        for (const z of [-2.1, -1.25, 0, 1.25, 2.1]) {
          const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.26, r * 1.26, 0.085, 16), iron);
          collar.position.y = z;
          tube.add(collar);
        }
      }
      for (let j = 0; j < 3; j++) {
        const curve = new THREE.CatmullRomCurve3(
          [
            [-2.5, 2.52],
            [-1.5, 2.34],
            [-0.4, 1.96 + j * 0.065],
            [1.45, 2.36],
            [2.55, 2.48],
          ].map(([x, y]) => new THREE.Vector3(x, y, -2.08 + j * 0.035)),
        );
        pipe.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.011, 6), rubber));
      }
      batch(pipe, iron, true);
      batch(pipe, rubber);
    }
    for (const y of [0, 2.7])
      add(
        new THREE.PlaneGeometry(5.2, 5.2),
        surface('plaster', y ? 0x948b79 : 0x524c42, 2, 2),
        0,
        y,
        0,
      ).rotation.x = y ? Math.PI / 2 : -Math.PI / 2;
    new GLTFLoader().load('/models/barrel.glb', ({ scene }) => {
      const bounds = new THREE.Box3().setFromObject(scene);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = 0.98 / size.y;

      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) o.material.color.set(0x936049);
      });
      for (const x of [-1.87, 1.87])
        for (const z of [-2.08, 2.08]) {
          const drum = scene.clone();
          drum.scale.multiplyScalar(scale);
          drum.position.set(x - center.x * scale, -bounds.min.y * scale, z - center.z * scale);
          this.scene.add(drum);
        }
    });
  }

  private buildTableAndChairs(): void {
    this.contact(this.scene, 0, TABLE_HEIGHT + 0.002, 0, 1.57);
    const tableMat = surface('wood_table', 0xd9ad89);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(TABLE_RADIUS, TABLE_RADIUS, 0.084, 96), tableMat);
    top.position.y = TABLE_HEIGHT - 0.042;
    for (const y of [0.032, -0.032]) {
      const bead = new THREE.Mesh(new THREE.TorusGeometry(TABLE_RADIUS - 0.007, 0.011, 8, 96), tableMat);
      bead.rotation.x = Math.PI / 2;
      bead.position.y = y;
      top.add(bead);
    }
    top.castShadow = true;
    top.receiveShadow = true;
    this.scene.add(top);

    const apron = new THREE.Mesh(
      new THREE.CylinderGeometry(TABLE_RADIUS - 0.14, TABLE_RADIUS - 0.14, 0.09, 32),
      tableMat,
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
    const chairMat = tableMat;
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
        this.contact(chair, lx, 0.002, lz, 0.27);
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

      this.chairs.push(chair);
      batch(chair, chairMat);
      batch(chair, this.shadow);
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
    pivot.position.set(0, 2.7, 0);
    this.scene.add(pivot);

    const cordLength = 0.382;
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.01, 0.01, cordLength, 8),
      new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }),
    );
    cord.position.y = -cordLength / 2;
    pivot.add(cord);

    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.04, 0.105, 16),
      surface('rusted_iron', 0x534638, 1, 1, 0.6),
    );
    shade.position.y = -cordLength + 0.033;
    pivot.add(shade);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff4d8,
      emissive: 0xffdfb7,
      emissiveIntensity: 3.2,
      roughness: 0.15,
    });
    const bulbMesh = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 12), bulbMat);
    bulbMesh.position.y = -cordLength - 0.068;
    pivot.add(bulbMesh);

    // Warm soft radial halo sprite around the bare tungsten bulb
    const haloMat = new THREE.SpriteMaterial({
      map: createBulbHaloTexture(),
      color: 0xffdfb7,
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
    const spotLight = new THREE.SpotLight(0xffdfb7, 22.0, 13, 1.15, 0.75, 1.25);
    spotLight.position.set(0, -cordLength - 0.08, 0);
    spotLight.castShadow = true;
    spotLight.shadow.mapSize.width = 2048;
    spotLight.shadow.mapSize.height = 2048;
    spotLight.shadow.bias = -0.0004;
    spotLight.shadow.camera.near = 0.4;
    spotLight.shadow.camera.far = 9.0;

    const spotTarget = new THREE.Object3D();
    spotTarget.position.set(0, -3.2, 0);
    pivot.add(spotTarget);
    spotLight.target = spotTarget;
    pivot.add(spotLight);

    // Warm PointLight fill so all 5 mannequins' wooden faces and brick walls catch dramatic warm shadows
    const pointLight = new THREE.PointLight(0xffdfb7, 8.2, 13.5, 1.25);
    pointLight.position.set(0, -cordLength - 0.16, 0);
    pivot.add(pointLight);

    return { pivot, bulbMat, haloMat, spotLight, pointLight };
  }

  private buildDustMotes(): THREE.Points {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const h = 0.95 + Math.random() * 1.21;
      const r = Math.sqrt(Math.random()) * (2.25 - h);
      const a = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(a) * r;
      positions[i * 3 + 1] = h;
      positions[i * 3 + 2] = Math.sin(a) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: createDustParticleTexture(),
      color: 0xffe4b8,
      size: 0.018,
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
    return (
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
    );
  }
}
