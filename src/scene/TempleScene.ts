import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { JiaobeiAssets } from '../geometry/JiaobeiGeometry';
import type { BodyTransform } from '../physics/PhysicsWorld';

interface CameraTransition {
  targetPosition: THREE.Vector3;
  targetLookAt: THREE.Vector3;
}

interface CandleRig {
  light: THREE.PointLight;
  flameMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseIntensity: number;
  phaseOffset: number;
}

const ARENA_HALF_X = 2.7;
const ARENA_HALF_Z = 2.2;

const DEFAULT_CAM_POS = new THREE.Vector3(0, 3.6, 4.4);
const DEFAULT_CAM_TARGET = new THREE.Vector3(0, 0.08, 0.05);

const THROW_CAM_POS = new THREE.Vector3(0, 4.3, 5.0);
const THROW_CAM_TARGET = new THREE.Vector3(0, 0.12, 0.0);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates procedural Taiwanese temple red-brick / terrazzo floor tile textures (color + roughness).
 */
function createTempleFloorTextures(): {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = mulberry32(7731);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Dark mortar grout background
  cCtx.fillStyle = '#231410';
  cCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = 'rgb(230, 230, 230)';
  rCtx.fillRect(0, 0, size, size);

  const tiles = 4;
  const tileSize = size / tiles;
  const grout = 5;

  for (let ty = 0; ty < tiles; ty++) {
    for (let tx = 0; tx < tiles; tx++) {
      const x = tx * tileSize + grout * 0.5;
      const y = ty * tileSize + grout * 0.5;
      const w = tileSize - grout;
      const h = tileSize - grout;

      // Subtle per-tile terracotta / dark red-brick variation
      const r = Math.floor(72 + rand() * 18);
      const g = Math.floor(34 + rand() * 10);
      const b = Math.floor(26 + rand() * 8);

      const grad = cCtx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, `rgb(${r + 6}, ${g + 4}, ${b + 3})`);
      grad.addColorStop(1, `rgb(${r - 6}, ${g - 3}, ${b - 3})`);
      cCtx.fillStyle = grad;
      cCtx.fillRect(x, y, w, h);

      // Subtle inner bevel highlight on each tile
      cCtx.strokeStyle = 'rgba(130, 74, 54, 0.22)';
      cCtx.lineWidth = 1.5;
      cCtx.strokeRect(x + 1, y + 1, w - 2, h - 2);

      // Polished terrazzo tile roughness (~0.58 - 0.68)
      const rv = Math.floor(146 + rand() * 26);
      rCtx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
      rCtx.fillRect(x, y, w, h);

      // Terrazzo mineral speckles inside each tile
      for (let s = 0; s < 55; s++) {
        const sx = x + 3 + rand() * (w - 6);
        const sy = y + 3 + rand() * (h - 6);
        const sr = 0.8 + rand() * 2.1;
        const pick = rand();
        if (pick < 0.4) {
          cCtx.fillStyle = 'rgba(42, 20, 15, 0.35)';
        } else if (pick < 0.78) {
          cCtx.fillStyle = 'rgba(128, 76, 56, 0.25)';
        } else {
          cCtx.fillStyle = 'rgba(196, 154, 112, 0.16)';
        }
        cCtx.beginPath();
        cCtx.arc(sx, sy, sr, 0, Math.PI * 2);
        cCtx.fill();

        const srv = Math.floor(110 + rand() * 75);
        rCtx.fillStyle = `rgba(${srv}, ${srv}, ${srv}, 0.45)`;
        rCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
      }
    }
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(7, 7);
  colorMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(7, 7);
  roughnessMap.anisotropy = 4;

  return { colorMap, roughnessMap };
}

/**
 * Generates a subtle traditional dark-crimson temple throwing mat texture with faint gold border motifs.
 */
function createTempleMatTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 840;
  const rand = mulberry32(4492);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Rich dark burgundy-maroon base so bright vermilion Jiaobei pop clearly
  const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, W * 0.62);
  bg.addColorStop(0, '#441614');
  bg.addColorStop(0.75, '#34100e');
  bg.addColorStop(1, '#270b0a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle woven fabric / stone-mat crosshatch grain
  ctx.strokeStyle = 'rgba(255, 200, 150, 0.025)';
  ctx.lineWidth = 1;
  for (let y = 0; y < H; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  for (let x = 0; x < W; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }

  // Soft aged-gold double-line traditional temple inner border
  const inset1 = 28;
  const inset2 = 42;
  ctx.strokeStyle = 'rgba(204, 158, 72, 0.36)';
  ctx.lineWidth = 3;
  ctx.strokeRect(inset1, inset1, W - inset1 * 2, H - inset1 * 2);

  ctx.strokeStyle = 'rgba(204, 158, 72, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(inset2, inset2, W - inset2 * 2, H - inset2 * 2);

  // Subtle corner fretwork (回字紋) accents
  const drawCornerFret = (cx: number, cy: number, sx: number, sy: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(sx, sy);
    ctx.strokeStyle = 'rgba(212, 168, 82, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, 54);
    ctx.lineTo(0, 0);
    ctx.lineTo(54, 0);
    ctx.moveTo(14, 42);
    ctx.lineTo(14, 14);
    ctx.lineTo(42, 14);
    ctx.lineTo(42, 28);
    ctx.lineTo(28, 28);
    ctx.stroke();
    ctx.restore();
  };
  drawCornerFret(inset1 + 6, inset1 + 6, 1, 1);
  drawCornerFret(W - inset1 - 6, inset1 + 6, -1, 1);
  drawCornerFret(inset1 + 6, H - inset1 - 6, 1, -1);
  drawCornerFret(W - inset1 - 6, H - inset1 - 6, -1, -1);

  // Very subtle central medallion ring
  ctx.strokeStyle = 'rgba(204, 158, 72, 0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W * 0.5, H * 0.5, 165, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W * 0.5, H * 0.5, 176, 0, Math.PI * 2);
  ctx.stroke();

  // Gentle organic wear patina
  for (let i = 0; i < 420; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = 1 + rand() * 3.5;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(0, 0, 0, 0.06)' : 'rgba(180, 100, 60, 0.035)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Creates a soft radial gradient sprite texture for drifting incense smoke.
 */
function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(248, 236, 214, 0.72)');
  grad.addColorStop(0.35, 'rgba(232, 215, 192, 0.36)');
  grad.addColorStop(0.7, 'rgba(210, 190, 168, 0.10)');
  grad.addColorStop(1, 'rgba(210, 190, 168, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class TempleScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;

  private readonly blockMeshes: [THREE.Mesh, THREE.Mesh];
  private readonly trayGroup: THREE.Group;
  private readonly candles: CandleRig[] = [];

  private readonly smokePoints: THREE.Points;
  private readonly smokePositions: Float32Array;
  private readonly smokeBaseX: Float32Array;
  private readonly smokeBaseZ: Float32Array;
  private readonly smokeSpeeds: Float32Array;
  private readonly smokePhases: Float32Array;
  private readonly smokeCount = 72;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  private camTransition: CameraTransition | null = null;
  private readonly resizeObserver: ResizeObserver;
  private readonly onWindowResize: () => void;
  private readonly onControlsStart: () => void;

  constructor(container: HTMLElement, assets: JiaobeiAssets) {
    this.container = container;

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const { width, height } = this.getContainerSize();
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x160c09);
    this.scene.fog = new THREE.FogExp2(0x160c09, 0.045);

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    this.camera.position.copy(DEFAULT_CAM_POS);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(DEFAULT_CAM_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.465; // Never dip below floor
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 11.5;
    this.controls.enablePan = true;
    this.controls.update();

    // Yield immediately to user drag/zoom
    this.onControlsStart = () => {
      this.camTransition = null;
    };
    this.controls.addEventListener('start', this.onControlsStart);

    // 4. Lighting
    this.setupLighting();

    // 5. Temple Floor & Throwing Arena Frame
    this.setupTempleFloorAndArena();

    // 6. Incense Smoke Particles
    const smokeSetup = this.createIncenseSmoke();
    this.smokePoints = smokeSetup.points;
    this.smokePositions = smokeSetup.positions;
    this.smokeBaseX = smokeSetup.baseX;
    this.smokeBaseZ = smokeSetup.baseZ;
    this.smokeSpeeds = smokeSetup.speeds;
    this.smokePhases = smokeSetup.phases;
    this.scene.add(this.smokePoints);

    // 7. Jiaobei Block Meshes
    const meshA = new THREE.Mesh(assets.geometry, assets.materials[0]);
    meshA.castShadow = true;
    meshA.receiveShadow = true;
    meshA.position.set(-0.45, 0.055, 0);

    const meshB = new THREE.Mesh(assets.geometry, assets.materials[1]);
    meshB.castShadow = true;
    meshB.receiveShadow = true;
    meshB.position.set(0.45, 0.055, 0);

    this.scene.add(meshA, meshB);
    this.blockMeshes = [meshA, meshB];

    // 7b. Traditional Temple Offering Tray (used in 'tray' hold mode)
    this.trayGroup = this.createOfferingTray();
    this.trayGroup.visible = false;
    this.scene.add(this.trayGroup);

    // 8. Responsive resizing
    this.onWindowResize = () => this.handleResize();
    window.addEventListener('resize', this.onWindowResize);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  private getContainerSize(): { width: number; height: number } {
    const width = Math.max(1, this.container.clientWidth || window.innerWidth || 800);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 600);
    return { width, height };
  }

  private handleResize(): void {
    const { width, height } = this.getContainerSize();
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  private setupLighting(): void {
    // Warm ambient temple bounce so no face is pitch black
    const hemi = new THREE.HemisphereLight(0xffe1b5, 0x3b1b12, 0.68);
    this.scene.add(hemi);

    // Main overhead temple lantern SpotLight with soft 2048x2048 shadows
    const lantern = new THREE.SpotLight(0xffcf88, 62, 24, Math.PI * 0.36, 0.62, 1.35);
    lantern.position.set(0.35, 7.2, 0.75);
    lantern.target.position.set(0, 0, 0);
    lantern.castShadow = true;
    lantern.shadow.mapSize.set(2048, 2048);
    lantern.shadow.camera.near = 1.5;
    lantern.shadow.camera.far = 15;
    lantern.shadow.bias = -0.00035;
    lantern.shadow.normalBias = 0.015;
    lantern.shadow.radius = 3;
    this.scene.add(lantern, lantern.target);

    // Subtle front-top fill light to clarify lacquer sheen and flat-face grain
    const rimFill = new THREE.DirectionalLight(0xffdfbc, 0.36);
    rimFill.position.set(-1.8, 4.0, 4.2);
    this.scene.add(rimFill);

    // Two warm flickering candle PointLights on left/right rear with carved stands
    this.addTempleCandle(new THREE.Vector3(-3.35, 1.65, -3.15), 0);
    this.addTempleCandle(new THREE.Vector3(3.35, 1.65, -3.15), 2.37);
  }

  private addTempleCandle(lightPos: THREE.Vector3, phaseOffset: number): void {
    const light = new THREE.PointLight(0xff8e3a, 8.2, 14, 1.75);
    light.position.copy(lightPos);
    this.scene.add(light);

    // Grounded carved wooden stand + red temple candle + warm glowing flame outside throwing arena
    const standGroup = new THREE.Group();
    standGroup.position.set(lightPos.x, 0, lightPos.z);

    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x2b120d,
      roughness: 0.65,
      metalness: 0.08,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xc2933f,
      roughness: 0.35,
      metalness: 0.75,
    });
    const waxMat = new THREE.MeshStandardMaterial({
      color: 0xa81d18,
      roughness: 0.42,
      metalness: 0.02,
      emissive: new THREE.Color(0x3a0804),
      emissiveIntensity: 0.5,
    });
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffd27a,
    });
    this.ownedMaterials.push(woodMat, brassMat, waxMat, flameMat);

    const baseGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.16, 16);
    const pillarGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.92, 16);
    const dishGeo = new THREE.CylinderGeometry(0.20, 0.12, 0.07, 16);
    const candleGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.44, 16);
    const flameGeo = new THREE.SphereGeometry(0.048, 12, 12);
    flameGeo.scale(0.7, 1.8, 0.7);
    this.ownedGeometries.push(baseGeo, pillarGeo, dishGeo, candleGeo, flameGeo);

    const baseMesh = new THREE.Mesh(baseGeo, woodMat);
    baseMesh.position.y = 0.08;
    const pillarMesh = new THREE.Mesh(pillarGeo, woodMat);
    pillarMesh.position.y = 0.62;
    const dishMesh = new THREE.Mesh(dishGeo, brassMat);
    dishMesh.position.y = 1.10;
    const candleMesh = new THREE.Mesh(candleGeo, waxMat);
    candleMesh.position.y = 1.35;
    const flameMesh = new THREE.Mesh(flameGeo, flameMat);
    flameMesh.position.y = 1.63;

    standGroup.add(baseMesh, pillarMesh, dishMesh, candleMesh, flameMesh);
    this.scene.add(standGroup);

    this.candles.push({
      light,
      flameMesh,
      basePos: lightPos.clone(),
      baseIntensity: 8.2,
      phaseOffset,
    });
  }

  private setupTempleFloorAndArena(): void {
    // 1. Main temple terrazzo / dark red-brick floor at y = 0
    const floorMaps = createTempleFloorTextures();
    this.ownedTextures.push(floorMaps.colorMap, floorMaps.roughnessMap);

    const floorGeo = new THREE.PlaneGeometry(28, 28);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorMaps.colorMap,
      roughnessMap: floorMaps.roughnessMap,
      roughness: 0.95,
      metalness: 0.04,
    });
    this.ownedGeometries.push(floorGeo);
    this.ownedMaterials.push(floorMat);

    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    // 2. Center traditional dark-red temple mat (~5.4 x 4.4 units matching physics perimeter)
    const matTex = createTempleMatTexture();
    this.ownedTextures.push(matTex);

    const matWidth = ARENA_HALF_X * 2 - 0.06;
    const matDepth = ARENA_HALF_Z * 2 - 0.06;
    const matGeo = new THREE.PlaneGeometry(matWidth, matDepth);
    const matMaterial = new THREE.MeshStandardMaterial({
      map: matTex,
      roughness: 0.78,
      metalness: 0.03,
    });
    this.ownedGeometries.push(matGeo);
    this.ownedMaterials.push(matMaterial);

    const matMesh = new THREE.Mesh(matGeo, matMaterial);
    matMesh.rotation.x = -Math.PI / 2;
    matMesh.position.y = 0.002;
    matMesh.receiveShadow = true;
    this.scene.add(matMesh);

    // 3. Carved dark-wood low frame border around x in [-2.7, 2.7], z in [-2.2, 2.2]
    const frameThickness = 0.16;
    const frameHeight = 0.052;
    const outerW = ARENA_HALF_X * 2 + frameThickness * 2;
    const outerD = ARENA_HALF_Z * 2 + frameThickness * 2;

    const frameWoodMat = new THREE.MeshStandardMaterial({
      color: 0x2a110c,
      roughness: 0.42,
      metalness: 0.08,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xc99c46,
      roughness: 0.30,
      metalness: 0.80,
    });
    this.ownedMaterials.push(frameWoodMat, goldMat);

    const barLongGeo = new THREE.BoxGeometry(outerW, frameHeight, frameThickness);
    const barShortGeo = new THREE.BoxGeometry(frameThickness, frameHeight, ARENA_HALF_Z * 2);
    this.ownedGeometries.push(barLongGeo, barShortGeo);

    const northBar = new THREE.Mesh(barLongGeo, frameWoodMat);
    northBar.position.set(0, frameHeight * 0.5, -(ARENA_HALF_Z + frameThickness * 0.5));
    northBar.castShadow = true;
    northBar.receiveShadow = true;

    const southBar = new THREE.Mesh(barLongGeo, frameWoodMat);
    southBar.position.set(0, frameHeight * 0.5, ARENA_HALF_Z + frameThickness * 0.5);
    southBar.castShadow = true;
    southBar.receiveShadow = true;

    const westBar = new THREE.Mesh(barShortGeo, frameWoodMat);
    westBar.position.set(-(ARENA_HALF_X + frameThickness * 0.5), frameHeight * 0.5, 0);
    westBar.castShadow = true;
    westBar.receiveShadow = true;

    const eastBar = new THREE.Mesh(barShortGeo, frameWoodMat);
    eastBar.position.set(ARENA_HALF_X + frameThickness * 0.5, frameHeight * 0.5, 0);
    eastBar.castShadow = true;
    eastBar.receiveShadow = true;

    this.scene.add(northBar, southBar, westBar, eastBar);

    // 4. Aged-gold traditional corner bracket accents at all 4 corners
    const cornerArmLong = new THREE.BoxGeometry(0.42, frameHeight + 0.008, frameThickness + 0.016);
    const cornerArmShort = new THREE.BoxGeometry(frameThickness + 0.016, frameHeight + 0.008, 0.42);
    this.ownedGeometries.push(cornerArmLong, cornerArmShort);

    const cornerSigns: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];

    const cornerX = outerW * 0.5;
    const cornerZ = outerD * 0.5;
    for (const [sx, sz] of cornerSigns) {
      const armX = new THREE.Mesh(cornerArmLong, goldMat);
      armX.position.set(
        sx * (cornerX - 0.21),
        (frameHeight + 0.008) * 0.5,
        sz * (ARENA_HALF_Z + frameThickness * 0.5),
      );
      armX.castShadow = true;
      armX.receiveShadow = true;

      const armZ = new THREE.Mesh(cornerArmShort, goldMat);
      armZ.position.set(
        sx * (ARENA_HALF_X + frameThickness * 0.5),
        (frameHeight + 0.008) * 0.5,
        sz * (cornerZ - 0.21),
      );
      armZ.castShadow = true;
      armZ.receiveShadow = true;

      this.scene.add(armX, armZ);
    }
  }

  private createIncenseSmoke(): {
    points: THREE.Points;
    positions: Float32Array;
    baseX: Float32Array;
    baseZ: Float32Array;
    speeds: Float32Array;
    phases: Float32Array;
  } {
    const rand = mulberry32(9917);
    const count = this.smokeCount;
    const positions = new Float32Array(count * 3);
    const baseX = new Float32Array(count);
    const baseZ = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // Cluster softly in rear temple background behind the arena
      const bx = (rand() - 0.5) * 7.2;
      const bz = -2.4 - rand() * 3.0;
      const by = 0.25 + rand() * 4.2;

      baseX[i] = bx;
      baseZ[i] = bz;
      speeds[i] = 0.14 + rand() * 0.18;
      phases[i] = rand() * Math.PI * 2;

      positions[i * 3] = bx;
      positions[i * 3 + 1] = by;
      positions[i * 3 + 2] = bz;
    }

    const smokeGeo = new THREE.BufferGeometry();
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.ownedGeometries.push(smokeGeo);

    const smokeTex = createSmokeTexture();
    this.ownedTextures.push(smokeTex);

    const smokeMat = new THREE.PointsMaterial({
      map: smokeTex,
      size: 0.78,
      transparent: true,
      opacity: 0.17,
      depthWrite: false,
      color: 0xebdcca,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });
    this.ownedMaterials.push(smokeMat);

    const points = new THREE.Points(smokeGeo, smokeMat);
    return { points, positions, baseX, baseZ, speeds, phases };
  }

  private createOfferingTray(): THREE.Group {
    const group = new THREE.Group();

    // Shallow lacquered wooden offering dish profile (flat inner floor at y = 0.024, flared rim to y = 0.098, R = 0.86)
    const profile = [
      new THREE.Vector2(0.0, -0.028),
      new THREE.Vector2(0.54, -0.028),
      new THREE.Vector2(0.58, -0.044), // subtle foot ring
      new THREE.Vector2(0.64, -0.044),
      new THREE.Vector2(0.68, -0.018),
      new THREE.Vector2(0.77, 0.015),
      new THREE.Vector2(0.84, 0.068),
      new THREE.Vector2(0.865, 0.096),
      new THREE.Vector2(0.84, 0.104),
      new THREE.Vector2(0.805, 0.094),
      new THREE.Vector2(0.735, 0.036),
      new THREE.Vector2(0.66, 0.024),
      new THREE.Vector2(0.0, 0.024),
    ];

    const dishGeo = new THREE.LatheGeometry(profile, 64);
    const dishMat = new THREE.MeshStandardMaterial({
      color: 0x3b150e,
      roughness: 0.34,
      metalness: 0.08,
    });
    const dishMesh = new THREE.Mesh(dishGeo, dishMat);
    dishMesh.castShadow = true;
    dishMesh.receiveShadow = true;

    // Inner crimson brocade-lacquer circular liner pad sitting flush at y = 0.0248
    const padGeo = new THREE.CircleGeometry(0.665, 64);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x5c1816,
      roughness: 0.62,
      metalness: 0.04,
    });
    const padMesh = new THREE.Mesh(padGeo, padMat);
    padMesh.rotation.x = -Math.PI / 2;
    padMesh.position.y = 0.0248;
    padMesh.receiveShadow = true;

    // Aged-gold rim trim rings (outer lip + inner liner border)
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xd4a359,
      roughness: 0.28,
      metalness: 0.82,
    });
    const outerRimGeo = new THREE.TorusGeometry(0.842, 0.011, 12, 72);
    const outerRimMesh = new THREE.Mesh(outerRimGeo, goldMat);
    outerRimMesh.rotation.x = Math.PI / 2;
    outerRimMesh.position.y = 0.101;
    outerRimMesh.castShadow = true;

    const innerRingGeo = new THREE.TorusGeometry(0.655, 0.006, 10, 64);
    const innerRingMesh = new THREE.Mesh(innerRingGeo, goldMat);
    innerRingMesh.rotation.x = Math.PI / 2;
    innerRingMesh.position.y = 0.0265;

    this.ownedGeometries.push(dishGeo, padGeo, outerRimGeo, innerRingGeo);
    this.ownedMaterials.push(dishMat, padMat, goldMat);

    group.add(dishMesh, padMesh, outerRimMesh, innerRingMesh);
    return group;
  }

  public syncBlocks(transforms: [BodyTransform, BodyTransform]): void {
    for (let i = 0; i < 2; i++) {
      const mesh = this.blockMeshes[i];
      const t = transforms[i];
      mesh.position.set(t.position.x, t.position.y, t.position.z);
      mesh.quaternion.set(t.quaternion.x, t.quaternion.y, t.quaternion.z, t.quaternion.w);
    }
  }

  public syncTray(visible: boolean, transform: BodyTransform): void {
    this.trayGroup.visible = visible;
    if (!visible) return;
    this.trayGroup.position.set(transform.position.x, transform.position.y, transform.position.z);
    this.trayGroup.quaternion.set(
      transform.quaternion.x,
      transform.quaternion.y,
      transform.quaternion.z,
      transform.quaternion.w,
    );
  }

  public focusOnBlocks(transforms: [BodyTransform, BodyTransform]): void {
    const p0 = transforms[0].position;
    const p1 = transforms[1].position;

    const midX = THREE.MathUtils.clamp((p0.x + p1.x) * 0.5, -1.8, 1.8);
    const midZ = THREE.MathUtils.clamp((p0.z + p1.z) * 0.5, -1.4, 1.4);
    const spread = Math.hypot(p1.x - p0.x, p1.z - p0.z);

    // Pull closer when blocks are near each other, back out slightly if widely spread
    const dist = THREE.MathUtils.clamp(2.35 + spread * 0.75, 2.5, 4.6);
    const targetLookAt = new THREE.Vector3(midX, 0.05, midZ);
    const targetPosition = new THREE.Vector3(
      midX * 0.75,
      dist * 0.72,
      midZ + dist * 0.78,
    );

    this.camTransition = { targetPosition, targetLookAt };
  }

  public resetCamera(): void {
    this.camTransition = {
      targetPosition: DEFAULT_CAM_POS.clone(),
      targetLookAt: DEFAULT_CAM_TARGET.clone(),
    };
  }

  public setThrowingCamera(): void {
    this.camTransition = {
      targetPosition: THROW_CAM_POS.clone(),
      targetLookAt: THROW_CAM_TARGET.clone(),
    };
  }

  public update(dt: number, elapsedSec: number): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.1);

    // 1. Smooth camera transition (immediately canceled if user interacts with OrbitControls)
    if (this.camTransition) {
      const alpha = 1 - Math.exp(-5.2 * clampedDt);
      this.camera.position.lerp(this.camTransition.targetPosition, alpha);
      this.controls.target.lerp(this.camTransition.targetLookAt, alpha);

      if (
        this.camera.position.distanceToSquared(this.camTransition.targetPosition) < 0.0004 &&
        this.controls.target.distanceToSquared(this.camTransition.targetLookAt) < 0.0004
      ) {
        this.camera.position.copy(this.camTransition.targetPosition);
        this.controls.target.copy(this.camTransition.targetLookAt);
        this.camTransition = null;
      }
    }

    this.controls.update();

    // 2. Organic flickering temple candles
    for (const c of this.candles) {
      const t = elapsedSec + c.phaseOffset;
      const flicker =
        Math.sin(t * 7.3) * 0.45 +
        Math.sin(t * 13.7 + 1.1) * 0.28 +
        Math.cos(t * 21.1 + 0.4) * 0.16;
      c.light.intensity = c.baseIntensity + flicker;
      c.light.position.x = c.basePos.x + Math.sin(t * 5.1) * 0.025;
      c.light.position.y = c.basePos.y + Math.cos(t * 6.4) * 0.02;

      const flameScale = 1.0 + flicker * 0.07;
      c.flameMesh.scale.set(flameScale, flameScale * (1.0 + Math.sin(t * 11.2) * 0.08), flameScale);
    }

    // 3. Drifting incense smoke particles
    const posAttr = this.smokePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.smokeCount; i++) {
      const idx = i * 3;
      let y = this.smokePositions[idx + 1] + this.smokeSpeeds[i] * clampedDt;
      if (y > 4.6) {
        y = 0.22;
      }
      const sway = elapsedSec * 0.42 + this.smokePhases[i] + y * 0.65;
      this.smokePositions[idx] = this.smokeBaseX[i] + Math.sin(sway) * (0.12 + y * 0.06);
      this.smokePositions[idx + 1] = y;
      this.smokePositions[idx + 2] = this.smokeBaseZ[i] + Math.cos(sway * 0.78) * 0.09;
    }
    posAttr.needsUpdate = true;

    // 4. Render frame
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.controls.removeEventListener('start', this.onControlsStart);
    this.controls.dispose();

    for (const geo of this.ownedGeometries) {
      geo.dispose();
    }
    for (const mat of this.ownedMaterials) {
      mat.dispose();
    }
    for (const tex of this.ownedTextures) {
      tex.dispose();
    }

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
