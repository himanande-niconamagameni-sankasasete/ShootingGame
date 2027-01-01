import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import {
  createBuriedTurretModel,
  createFortressModel,
  createInterceptorModel,
  createMonolithSlabModel,
  createObeliskSealModel,
  createPlayerModel,
  createRadarBaseModel,
  createTankModel,
  createToroidModel,
  createTurretModel,
  FortressRig,
  PlayerRig,
} from './models';
import { createProceduralTextures, ProceduralTextures } from './textures';
import {
  computeCustomScoreMultiplier,
  ControlMode,
  CustomDifficultySettings,
  DEFAULT_GAMEPAD_CONFIG,
  DIFFICULTIES,
  DifficultyConfig,
  DifficultyId,
  EngineCallbacks,
  GameHudSnapshot,
  GamepadAction,
  GamepadConfig,
  GamepadDeviceInfo,
  GamepadLiveState,
  GamePhase,
  PRESET_SETTINGS,
  PresetDifficultyId,
  ScorePopup,
  DEFAULT_STAGE_SELECTION,
  EMPTY_HIGH_SCORE_TABLE,
  GameOverReason,
  getSeasonProgress,
  getStageScoreMultiplier,
  HARD_SETTINGS_SUM,
  HighScoreTable,
  isStageFullAuto,
  STAGE_POOL_ORDER,
  StagePoolKey,
  StageSelection,
  sumCustomSettings,
  TIME_OF_DAY_LABELS,
  TimeOfDayId,
  WEATHER_LABELS,
  WeatherId,
} from './types';

const HIGH_SCORE_TABLE_KEY = 'aethelios_high_scores_v3';
const HIGH_SCORE_COOKIE_NAME = 'aethelios_high_scores_v3';
const CUSTOM_SETTINGS_KEY = 'aethelios_custom_settings_v1';
const CONTROL_MODE_KEY = 'aethelios_control_mode_v1';
const GAMEPAD_CONFIG_KEY = 'aethelios_gamepad_config_v1';
const STAGE_SELECTION_KEY = 'aethelios_stage_selection_v1';
const TIME_ATTACK_KEY = 'aethelios_time_attack_v1';
const RAPID_FIRE_KEY = 'aethelios_rapid_fire_v1';

function readCookie(name: string): string | null {
  try {
    const prefix = `${name}=`;
    const parts = document.cookie.split(';');
    for (const raw of parts) {
      const trimmed = raw.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {
    // ignore cookie restrictions
  }
  return null;
}

function writeCookie(name: string, value: string, maxAgeDays = 365): void {
  try {
    const maxAge = maxAgeDays * 24 * 60 * 60;
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${maxAge}; path=/; SameSite=Lax`;
  } catch {
    // ignore cookie restrictions
  }
}
const NON_GAMEPAD_PATTERN =
  /tartarus|orbweaver|azeron|keypad|keyboard|mouse|tablet|wacom|pedal|wheel|steering|flight|throttle|hotas|macro|stream\s*deck|loupedeck|spacemouse|3dconnexion|vjoy|virtual|g13|nostromo|belkin/i;

// Playfield constants
const AIR_Y = 7.4;
const FIELD_HALF_X = 15.8;
const PLAYER_MIN_Z = -12.0;
const PLAYER_MAX_Z = 10.5;
const RETICLE_LEAD_Z = -12.2;
const TERRAIN_CHUNK_LENGTH = 90;
const TERRAIN_CHUNK_WIDTH = 96;
const CHUNK_COUNT = 3;
const BASE_SCROLL_SPEED = 15.5;

// Pre-allocated math helpers to avoid GC in hot loop
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

interface AirEnemy {
  kind: 'toroid' | 'interceptor' | 'slab';
  group: THREE.Group;
  hp: number;
  maxHp: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  phase: number;
  fireCooldown: number;
  radius: number;
  score: number;
  indestructible?: boolean;
}

interface GroundEnemy {
  kind: 'turret' | 'tank' | 'radar' | 'obelisk' | 'buried';
  group: THREE.Group;
  tower?: THREE.Mesh; // only for obelisk
  riser?: THREE.Group; // only for buried turret
  turretPivot?: THREE.Group; // only for tank
  aimedOnPlayer?: boolean; // only for tank
  burstRemaining?: number; // only for tank rapid-fire burst
  burstTimer?: number; // only for tank rapid-fire burst
  hatchMat?: THREE.MeshBasicMaterial; // only for buried turret
  revealed?: boolean;
  revealProgress?: number;
  firedBurst?: boolean; // only for buried turret
  hp: number;
  x: number;
  z: number;
  vx: number;
  fireCooldown: number;
  radius: number;
  score: number;
  alive: boolean;
}

interface PlayerShot {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  vz: number;
}

interface BlasterBomb {
  mesh: THREE.Mesh;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  elapsed: number;
  duration: number;
}

interface EnemyBullet {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  rotSpeed: number;
  scale0: number;
}

interface ShockwaveRing {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface TerrainChunk {
  group: THREE.Group;
  baseZ: number;
  scrollOffset: number;
}

interface SmartBombWave {
  active: boolean;
  dome: THREE.Mesh;
  ring: THREE.Mesh;
  elapsed: number;
  duration: number;
  originX: number;
  originZ: number;
  clearedRadius: number;
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class XeviousEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private sound = new SoundEngine();

  private isSoftwareGl = false;
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: ProceduralTextures;

  private sunLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private fog!: THREE.FogExp2;

  private playerRig!: PlayerRig;
  private playerShadow!: THREE.Mesh;
  private reticleGroup!: THREE.Group;
  private reticleOuterMat!: THREE.MeshBasicMaterial;
  private reticleInnerMat!: THREE.MeshBasicMaterial;

  // Shared geometries & materials for pooled/fast spawns
  private shotGeo!: THREE.CylinderGeometry;
  private shotMat!: THREE.MeshBasicMaterial;
  private bombGeo!: THREE.SphereGeometry;
  private bombMat!: THREE.MeshStandardMaterial;
  private eBulletGeo!: THREE.SphereGeometry;
  private eBulletMat!: THREE.MeshBasicMaterial;
  private eBulletCoreGeo!: THREE.SphereGeometry;
  private eBulletCoreMat!: THREE.MeshBasicMaterial;
  private particleGeo!: THREE.BoxGeometry;
  private particleMats = new Map<number, THREE.MeshBasicMaterial>();
  private ringGeo!: THREE.RingGeometry;

  private terrainChunks: TerrainChunk[] = [];
  private waterMesh!: THREE.Mesh;
  private worldScroll = 0;

  // Entities
  private airEnemies: AirEnemy[] = [];
  private groundEnemies: GroundEnemy[] = [];
  private playerShots: PlayerShot[] = [];
  private blasterBombs: BlasterBomb[] = [];
  private enemyBullets: EnemyBullet[] = [];
  private particles: Particle[] = [];
  private shockwaves: ShockwaveRing[] = [];

  // Boss
  private fortress: FortressRig | null = null;
  private bossActive = false;
  private bossHp = 0;
  private bossMaxHp = 1;
  private bossX = 0;
  private bossZ = -48;
  private bossTargetZ = -14.5;
  private bossPhaseTime = 0;
  private bossCoreExposed = false;
  private bossCoreFireCd = 1.2;
  private bossShadow!: THREE.Mesh;

  // Smart Bomb wave
  private smartBombWave!: SmartBombWave;

  // Game state
  private phase: GamePhase = 'title';
  private difficultyId: DifficultyId = 'normal';
  private controlMode: ControlMode = 'keyboard';
  private testMode = false;
  private gamepadSettingsOpen = false;
  private menuModalOpen = false;
  private userChoseControlMode = false;
  private autoSwitchedToGamepad = false;
  private gamepadConnected = false;
  private gamepadConfig: GamepadConfig = {
    deadzone: DEFAULT_GAMEPAD_CONFIG.deadzone,
    mapping: { ...DEFAULT_GAMEPAD_CONFIG.mapping },
    preferredGamepadId: null,
    preferredGamepadIndex: null,
  };
  private gamepadLive: GamepadLiveState = {
    connected: false,
    name: '',
    activeIndex: null,
    usingFallback: false,
    preferredMissing: false,
    detectingGamepad: false,
    axisX: 0,
    axisY: 0,
    dpadX: 0,
    dpadY: 0,
    pressedButtons: [],
    devices: [],
  };
  private detectingGamepad = false;
  private detectButtonSnapshots = new Map<number, boolean[]>();
  private detectAxisSnapshots = new Map<number, number[]>();
  private prevGpBomb = false;
  private prevGpStart = false;
  private prevGpBlaster = false;
  private diff: DifficultyConfig = DIFFICULTIES.normal;
  private customSettings: CustomDifficultySettings = { ...PRESET_SETTINGS.normal };
  private activeSettings: CustomDifficultySettings = { ...PRESET_SETTINGS.normal };
  private activeScoreMultiplier = DIFFICULTIES.normal.scoreMultiplier;
  private stageScoreMultiplier = 1.0;

  private stageSelection: StageSelection = { ...DEFAULT_STAGE_SELECTION };
  private lastStageKey = '';

  private timeAttackEnabled = false;
  private timeAttackMinutes = 3;
  private timeRemaining = 180;
  private gameOverReason: GameOverReason = 'lives';
  private rapidFire = false;

  private score = 0;
  private highScore = 0;
  private previousHighScoreAtStart: number | null = null;
  private highScores: HighScoreTable = { ...EMPTY_HIGH_SCORE_TABLE };
  private rawScoreForLife = 0;
  private nextExtraLifeScore = 20000;
  private lives = 3;
  private bombs = 3;
  private area = 1;
  private seasonCycle = 1;
  private timeOfDay: TimeOfDayId = 'morning';
  private weather: WeatherId = 'clear';
  private areaTimer = 0;

  // 3D weather particle systems
  private rainLines: THREE.LineSegments | null = null;
  private rainDrops: Array<{ x: number; y: number; z: number; speed: number; len: number }> = [];
  private snowPoints: THREE.Points | null = null;
  private snowFlakes: Array<{ x: number; y: number; z: number; speed: number; driftPhase: number; driftSpeed: number }> = [];
  private weatherTime = 0;
  private readonly areaDuration = 34; // seconds before boss appears
  private enemiesDestroyed = 0;
  private groundDestroyed = 0;

  // Player kinematic state
  private playerX = 0;
  private playerZ = 5.5;
  private playerBank = 0;
  private playerPitch = 0;
  private invulnTimer = 0;
  private respawnTimer = 0;
  private shotCooldown = 0;
  private bombCooldown = 0;
  private targetLocked = false;
  private lockedGroundPos = new THREE.Vector3();

  // Camera shake & juice
  private shakeIntensity = 0;
  private cameraFovTarget = 46;
  private bombFlashKey = 0;
  private damageFlashKey = 0;
  private areaBannerText: string | null = null;
  private areaBannerTimer = 0;

  // Spawn timers (independent per enemy type for granular difficulty control)
  private airSpawnTimer = 1.2;
  private tankSpawnTimer = 2.6;
  private turretSpawnTimer = 1.8;
  private buriedSpawnTimer = 4.6;
  private bonusGroundTimer = 6.5;
  private slabSpawnTimer = 7.5;
  private missedRadarCount = 0;
  private attractTime = 0;

  // Floating popups
  private popups: ScorePopup[] = [];
  private popupIdSeq = 1;
  private popupTimers: Map<number, number> = new Map();

  // Input state
  private keys = new Set<string>();
  private hudSyncTimer = 0;
  private disposed = false;
  private frameId = 0;
  private lastTime = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    try {
      const cookieTable = readCookie(HIGH_SCORE_COOKIE_NAME);
      const savedTable = cookieTable ?? window.localStorage.getItem(HIGH_SCORE_TABLE_KEY);
      if (savedTable) {
        const p = JSON.parse(savedTable) as Partial<HighScoreTable>;
        const cleanNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
        this.highScores = {
          easy: cleanNum(p.easy),
          normal: cleanNum(p.normal),
          hard: cleanNum(p.hard),
          custom: cleanNum(p.custom),
          timeattack3m: cleanNum(p.timeattack3m),
        };
        if (!cookieTable) {
          writeCookie(HIGH_SCORE_COOKIE_NAME, JSON.stringify(this.highScores), 365);
        }
      }
      const savedCustom = window.localStorage.getItem(CUSTOM_SETTINGS_KEY);
      if (savedCustom) {
        const parsed = JSON.parse(savedCustom) as Partial<CustomDifficultySettings>;
        this.customSettings = { ...PRESET_SETTINGS.normal, ...parsed };
      }
      const savedCtrl = window.localStorage.getItem(CONTROL_MODE_KEY);
      if (savedCtrl === 'keyboard' || savedCtrl === 'gamepad') {
        this.controlMode = savedCtrl;
      }
      const savedStage = window.localStorage.getItem(STAGE_SELECTION_KEY);
      if (savedStage) {
        const parsed = JSON.parse(savedStage) as Partial<StageSelection>;
        const next: StageSelection = { ...DEFAULT_STAGE_SELECTION };
        for (const k of STAGE_POOL_ORDER) {
          if (typeof parsed[k] === 'boolean') next[k] = parsed[k]!;
        }
        this.stageSelection = next;
      }
      const savedTa = window.localStorage.getItem(TIME_ATTACK_KEY);
      if (savedTa) {
        const parsed = JSON.parse(savedTa) as { enabled?: unknown; minutes?: unknown };
        if (typeof parsed.enabled === 'boolean') this.timeAttackEnabled = parsed.enabled;
        if (typeof parsed.minutes === 'number' && Number.isFinite(parsed.minutes)) {
          this.timeAttackMinutes = Math.max(1, Math.min(15, Math.round(parsed.minutes)));
        }
      }
      const savedRapid = window.localStorage.getItem(RAPID_FIRE_KEY);
      if (savedRapid === 'true') {
        this.rapidFire = true;
      } else if (savedRapid === 'false') {
        this.rapidFire = false;
      }
      const savedGp = window.localStorage.getItem(GAMEPAD_CONFIG_KEY);
      if (savedGp) {
        const parsed = JSON.parse(savedGp) as Partial<GamepadConfig>;
        const dz = typeof parsed.deadzone === 'number'
          ? Math.max(0.05, Math.min(0.45, parsed.deadzone))
          : DEFAULT_GAMEPAD_CONFIG.deadzone;
        this.gamepadConfig = {
          deadzone: dz,
          mapping: {
            shot: typeof parsed.mapping?.shot === 'number' ? parsed.mapping.shot : DEFAULT_GAMEPAD_CONFIG.mapping.shot,
            blaster: typeof parsed.mapping?.blaster === 'number' ? parsed.mapping.blaster : DEFAULT_GAMEPAD_CONFIG.mapping.blaster,
            bomb: typeof parsed.mapping?.bomb === 'number' ? parsed.mapping.bomb : DEFAULT_GAMEPAD_CONFIG.mapping.bomb,
            pause: typeof parsed.mapping?.pause === 'number' ? parsed.mapping.pause : DEFAULT_GAMEPAD_CONFIG.mapping.pause,
          },
          preferredGamepadId: typeof parsed.preferredGamepadId === 'string' ? parsed.preferredGamepadId : null,
          preferredGamepadIndex: typeof parsed.preferredGamepadIndex === 'number' ? parsed.preferredGamepadIndex : null,
        };
      }
    } catch {
      // ignore storage restrictions
    }

    this.timeRemaining = this.timeAttackMinutes * 60;
    this.syncActiveSettings();
    this.highScore = this.getActiveModeHighScore();

    this.isSoftwareGl = detectSoftwareGl();
    const initOk = this.initThree();
    if (!initOk) return;

    // Auto-switch to gamepad mode if a controller is already connected at startup
    if (this.getActiveGamepad() !== null) {
      this.gamepadConnected = true;
      this.controlMode = 'gamepad';
      this.autoSwitchedToGamepad = true;
    }

    this.bindEvents();
    this.emitHud(true);

    this.lastTime = performance.now();
    this.scheduleNextFrame();
  }

  private initThree(): boolean {
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      this.callbacks.onWebglError?.('WebGLの初期化に失敗しました。ハードウェアアクセラレーションを有効にしてお試しください。');
      return false;
    }

    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onWebglError?.('グラフィックスコンテキストが失われました。');
    });

    this.scene = new THREE.Scene();
    const skyColor = 0x8fb4d1;
    this.scene.background = new THREE.Color(skyColor);
    this.fog = new THREE.FogExp2(0x88adc9, 0.0085);
    this.scene.fog = this.fog;

    // Studio environment map for crisp metallic reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Tilted overhead camera giving rich modern 3D Xevious perspective
    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.5, 240);
    this.camera.position.set(0, 33, 25);
    this.camera.lookAt(0, 0, -9);

    // Warm/cool 3-point outdoor daylight rig
    this.hemiLight = new THREE.HemisphereLight(0xcbe5ff, 0x455a3b, 0.92);
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
    this.sunLight.position.set(24, 48, 20);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 130;
    const sd = 34;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x93c5fd, 0.68);
    this.rimLight.position.set(-22, 18, -32);
    this.scene.add(this.rimLight);

    // Procedural textures
    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy()
    );

    // Shared projectile & VFX assets
    this.shotGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.9, 6);
    this.shotGeo.rotateX(Math.PI / 2);
    this.shotMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });

    this.bombGeo = new THREE.SphereGeometry(0.45, 10, 8);
    this.bombMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf97316,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });

    this.eBulletGeo = new THREE.SphereGeometry(0.28, 10, 8);
    this.eBulletMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      transparent: true,
      opacity: 0.72,
    });
    this.eBulletCoreGeo = new THREE.SphereGeometry(0.17, 8, 6);
    this.eBulletCoreMat = new THREE.MeshBasicMaterial({
      color: 0xfff1f2,
    });

    this.particleGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    this.ringGeo = new THREE.RingGeometry(0.75, 1.0, 28);
    this.ringGeo.rotateX(-Math.PI / 2);

    this.buildTerrain();
    this.buildPlayerAndReticle();
    this.buildSmartBombWave();
    this.buildWeatherSystems();
    this.applyAreaAtmosphere(1, 'clear');

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    return true;
  }

  // Strictly periodic heightfield over TERRAIN_CHUNK_LENGTH (90) for seamless infinite tiling
  private getTerrainHeight(wx: number, wz: number): number {
    const p1 = (Math.PI * 2) / TERRAIN_CHUNK_LENGTH; // 1 cycle per chunk
    const p2 = (Math.PI * 4) / TERRAIN_CHUNK_LENGTH; // 2 cycles per chunk

    // Winding central river path
    const riverCenter =
      Math.sin(wz * p1) * 9.5 + Math.cos(wz * p2) * 3.2;
    const riverDist = Math.abs(wx - riverCenter);
    const riverHalfWidth = 4.6;

    // Gentle rolling hills
    let h =
      Math.sin(wx * 0.095) * Math.cos(wz * p2) * 1.15 +
      Math.sin(wx * 0.065 + wz * p1) * 0.65;

    // Outer flanking ridges so world feels naturally enclosed
    const edgeAbs = Math.abs(wx);
    if (edgeAbs > 21) {
      const t = Math.min(1, (edgeAbs - 21) / 20);
      h += t * t * 11.5 + Math.sin(wz * p2 * 2 + wx * 0.1) * t * 2.0;
    }

    // Carve riverbed
    if (riverDist < riverHalfWidth + 3.2) {
      const rt = THREE.MathUtils.smoothstep(riverDist, riverHalfWidth * 0.55, riverHalfWidth + 3.2);
      h = THREE.MathUtils.lerp(-1.9, h, rt);
    }

    return h;
  }

  private getGroundHeightAtScreen(x: number, z: number): number {
    return this.getTerrainHeight(x, z - this.worldScroll);
  }

  private buildTerrain(): void {
    // Continuous animated reflective sapphire river plane
    const waterGeo = new THREE.PlaneGeometry(TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_LENGTH * CHUNK_COUNT);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({
      color: 0x0e5e8c,
      metalness: 0.25,
      roughness: 0.14,
      clearcoat: 0.9,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.35,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.waterMesh.position.set(0, -0.55, -TERRAIN_CHUNK_LENGTH * 0.5);
    this.waterMesh.receiveShadow = true;
    this.scene.add(this.waterMesh);

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.textures.groundAlbedo,
      roughnessMap: this.textures.groundRoughness,
      roughness: 0.92,
      metalness: 0.04,
      vertexColors: true,
    });

    // Shared tree canopy & trunk geometries for instanced forests
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.34, 1.5, 5);
    trunkGeo.translate(0, 0.75, 0);
    const canopyGeo = new THREE.ConeGeometry(1.42, 3.3, 6);
    canopyGeo.translate(0, 2.75, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.95 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85 });

    // Shared rock outcrop geometry along canyon sides
    const rockGeo = new THREE.DodecahedronGeometry(1.6, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8b7e6a, roughness: 0.9, flatShading: true });

    for (let c = 0; c < CHUNK_COUNT; c++) {
      const group = new THREE.Group();
      const baseZ = (1 - c) * TERRAIN_CHUNK_LENGTH; // chunks placed along -Z
      group.position.z = baseZ;

      const segX = 36;
      const segZ = 34;
      const geo = new THREE.PlaneGeometry(TERRAIN_CHUNK_WIDTH, TERRAIN_CHUNK_LENGTH, segX, segZ);
      geo.rotateX(-Math.PI / 2);

      const pos = geo.attributes.position as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);

      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const worldZ = baseZ + vz;
        const h = this.getTerrainHeight(vx, worldZ);
        pos.setY(i, h);

        // Biome tint by elevation
        if (h < -0.3) {
          _color.setHex(0xb8a377); // sandy riverbed bank
        } else if (h < 0.35) {
          _color.setHex(0xc2b280); // warm shoreline
        } else if (h < 2.1) {
          _color.setHex(0x6d8e52); // lush forest floor
        } else if (h < 5.5) {
          _color.setHex(0x7c865b); // highland grass
        } else {
          _color.setHex(0x9a8c74); // rocky ridge cliffs
        }
        colors[i * 3] = _color.r;
        colors[i * 3 + 1] = _color.g;
        colors[i * 3 + 2] = _color.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, terrainMat);
      mesh.receiveShadow = true;
      group.add(mesh);

      // Populate instanced forests on dry banks and ridges
      const treePositions: Array<{ x: number; y: number; z: number; s: number; rot: number; tint: number }> = [];
      const rockPositions: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number }> = [];

      let seed = (c + 1) * 9187;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      const treeTarget = 115;
      for (let t = 0; t < treeTarget; t++) {
        const tx = (rand() - 0.5) * (TERRAIN_CHUNK_WIDTH - 10);
        const tz = (rand() - 0.5) * TERRAIN_CHUNK_LENGTH;
        const wz = baseZ + tz;
        const h = this.getTerrainHeight(tx, wz);
        if (h < 0.45 || h > 5.8) continue;
        // Leave a clearer central lane occasionally so player sightline stays super clean
        if (Math.abs(tx) < 10 && rand() > 0.35) continue;

        treePositions.push({
          x: tx,
          y: h - 0.15,
          z: tz,
          s: 0.78 + rand() * 0.65,
          rot: rand() * Math.PI * 2,
          tint: rand(),
        });
      }

      if (treePositions.length > 0) {
        const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
        const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
        trunks.castShadow = !this.isSoftwareGl;
        canopies.castShadow = !this.isSoftwareGl;
        canopies.receiveShadow = true;

        treePositions.forEach((tp, idx) => {
          _euler.set(0, tp.rot, 0);
          _quat.setFromEuler(_euler);
          _scale.setScalar(tp.s);
          _v1.set(tp.x, tp.y, tp.z);
          _mat4.compose(_v1, _quat, _scale);
          trunks.setMatrixAt(idx, _mat4);
          canopies.setMatrixAt(idx, _mat4);

          if (tp.tint < 0.4) _color.setHex(0x2f6b3a);
          else if (tp.tint < 0.75) _color.setHex(0x3f7d42);
          else _color.setHex(0x528f48);
          canopies.setColorAt(idx, _color);
        });
        trunks.instanceMatrix.needsUpdate = true;
        canopies.instanceMatrix.needsUpdate = true;
        if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
        trunks.computeBoundingSphere();
        canopies.computeBoundingSphere();
        group.add(trunks, canopies);
      }

      // Flanking cliff boulders
      for (let r = 0; r < 24; r++) {
        const side = r % 2 === 0 ? -1 : 1;
        const rx = side * (22 + rand() * 14);
        const rz = (rand() - 0.5) * TERRAIN_CHUNK_LENGTH;
        const h = this.getTerrainHeight(rx, baseZ + rz);
        rockPositions.push({
          x: rx,
          y: h - 0.35,
          z: rz,
          sx: 1.0 + rand() * 1.4,
          sy: 0.7 + rand() * 1.2,
          sz: 1.0 + rand() * 1.4,
          rot: rand() * Math.PI * 2,
        });
      }
      const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockPositions.length);
      rockPositions.forEach((rp, idx) => {
        _euler.set(rp.rot * 0.2, rp.rot, rp.rot * 0.15);
        _quat.setFromEuler(_euler);
        _scale.set(rp.sx, rp.sy, rp.sz);
        _v1.set(rp.x, rp.y, rp.z);
        _mat4.compose(_v1, _quat, _scale);
        rocks.setMatrixAt(idx, _mat4);
      });
      rocks.instanceMatrix.needsUpdate = true;
      rocks.computeBoundingSphere();
      group.add(rocks);

      this.scene.add(group);
      this.terrainChunks.push({
        group,
        baseZ,
        scrollOffset: 0,
      });
    }
  }

  private buildPlayerAndReticle(): void {
    this.playerRig = createPlayerModel(this.textures);
    this.playerRig.group.position.set(0, AIR_Y, this.playerZ);
    this.scene.add(this.playerRig.group);

    // Projected soft shadow on ground beneath player craft
    const shGeo = new THREE.PlaneGeometry(4.6, 4.6);
    shGeo.rotateX(-Math.PI / 2);
    const shMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.playerShadow = new THREE.Mesh(shGeo, shMat);
    this.scene.add(this.playerShadow);

    // Boss shadow disc
    const bShGeo = new THREE.PlaneGeometry(18, 18);
    bShGeo.rotateX(-Math.PI / 2);
    const bShMat = new THREE.MeshBasicMaterial({
      map: this.textures.contactShadow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.bossShadow = new THREE.Mesh(bShGeo, bShMat);
    this.bossShadow.visible = false;
    this.scene.add(this.bossShadow);

    // Ground blaster aiming reticle
    this.reticleGroup = new THREE.Group();
    const outerGeo = new THREE.RingGeometry(1.55, 1.92, 4);
    outerGeo.rotateX(-Math.PI / 2);
    this.reticleOuterMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const outerRing = new THREE.Mesh(outerGeo, this.reticleOuterMat);
    this.reticleGroup.add(outerRing);

    const innerGeo = new THREE.RingGeometry(0.45, 0.7, 24);
    innerGeo.rotateX(-Math.PI / 2);
    this.reticleInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const innerRing = new THREE.Mesh(innerGeo, this.reticleInnerMat);
    this.reticleGroup.add(innerRing);

    this.reticleGroup.renderOrder = 20;
    this.scene.add(this.reticleGroup);
  }

  private buildSmartBombWave(): void {
    const domeGeo = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.visible = false;
    this.scene.add(dome);

    const ringGeo = new THREE.TorusGeometry(1, 0.08, 10, 48);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.visible = false;
    this.scene.add(ring);

    this.smartBombWave = {
      active: false,
      dome,
      ring,
      elapsed: 0,
      duration: 0.95,
      originX: 0,
      originZ: 0,
      clearedRadius: 0,
    };
  }

  private buildWeatherSystems(): void {
    // 3D diagonal rain streaks (LineSegments for crisp low-overhead rendering)
    const rainCount = 260;
    const rainPos = new Float32Array(rainCount * 2 * 3);
    this.rainDrops = [];
    for (let i = 0; i < rainCount; i++) {
      const drop = {
        x: (Math.random() - 0.5) * 62,
        y: Math.random() * 24,
        z: -42 + Math.random() * 62,
        speed: 32 + Math.random() * 14,
        len: 1.5 + Math.random() * 1.1,
      };
      this.rainDrops.push(drop);
      const base = i * 6;
      rainPos[base] = drop.x;
      rainPos[base + 1] = drop.y;
      rainPos[base + 2] = drop.z;
      rainPos[base + 3] = drop.x - drop.len * 0.22;
      rainPos[base + 4] = drop.y - drop.len;
      rainPos[base + 5] = drop.z + drop.len * 0.16;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xbde0fe,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.visible = false;
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // 3D softly drifting snowflakes reusing glowSprite texture
    const snowCount = 220;
    const snowPos = new Float32Array(snowCount * 3);
    this.snowFlakes = [];
    for (let i = 0; i < snowCount; i++) {
      const flake = {
        x: (Math.random() - 0.5) * 60,
        y: Math.random() * 24,
        z: -42 + Math.random() * 62,
        speed: 3.4 + Math.random() * 2.8,
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: 0.8 + Math.random() * 1.4,
      };
      this.snowFlakes.push(flake);
      snowPos[i * 3] = flake.x;
      snowPos[i * 3 + 1] = flake.y;
      snowPos[i * 3 + 2] = flake.z;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      color: 0xf8fafc,
      map: this.textures.glowSprite,
      size: 0.62,
      transparent: true,
      opacity: 0.88,
      alphaTest: 0.04,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.visible = false;
    this.snowPoints.frustumCulled = false;
    this.scene.add(this.snowPoints);
  }

  private updateWeather(dt: number): void {
    this.weatherTime += dt;
    if (this.weather === 'rain' && this.rainLines) {
      const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.rainDrops.length; i++) {
        const d = this.rainDrops[i];
        d.y -= d.speed * dt;
        d.x -= d.speed * 0.2 * dt;
        d.z += d.speed * 0.14 * dt;
        if (d.y < 0 || d.x < -34 || d.z > 22) {
          d.x = (Math.random() - 0.5) * 62 + 4;
          d.y = 21 + Math.random() * 5;
          d.z = -42 + Math.random() * 60;
        }
        const base = i * 6;
        arr[base] = d.x;
        arr[base + 1] = d.y;
        arr[base + 2] = d.z;
        arr[base + 3] = d.x - d.len * 0.22;
        arr[base + 4] = d.y - d.len;
        arr[base + 5] = d.z + d.len * 0.16;
      }
      attr.needsUpdate = true;
    } else if (this.weather === 'snow' && this.snowPoints) {
      const attr = this.snowPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.snowFlakes.length; i++) {
        const f = this.snowFlakes[i];
        f.y -= f.speed * dt;
        f.x += Math.sin(this.weatherTime * f.driftSpeed + f.driftPhase) * 1.6 * dt;
        f.z += 2.2 * dt;
        if (f.y < 0 || f.z > 22) {
          f.x = (Math.random() - 0.5) * 60;
          f.y = 20 + Math.random() * 5;
          f.z = -42 + Math.random() * 60;
        }
        arr[i * 3] = f.x;
        arr[i * 3 + 1] = f.y;
        arr[i * 3 + 2] = f.z;
      }
      attr.needsUpdate = true;
    }
  }

  private applySceneObjectTint(
    root: THREE.Object3D,
    mode: TimeOfDayId,
    kind: 'player' | 'air' | 'ground' | 'boss' | 'terrain' | 'water',
    weather: WeatherId = this.weather
  ): void {
    const isDusk = mode === 'dusk';
    const isNight = mode === 'night';
    const isSnow = !isDusk && !isNight && weather === 'snow';
    const isSpecial = isDusk || isNight || isSnow;

    let targetHex = 0xd96e2b;
    let blend = 0.72;
    let emissiveScale = 0.12;
    let metalMul = 0.3;
    let roughVal = 0.78;
    let overrideRoughness: number | null = null;

    if (isDusk) {
      if (kind === 'air') {
        targetHex = 0xd96e2b;
        blend = 0.86;
        emissiveScale = 0.14;
      } else if (kind === 'player') {
        targetHex = 0xe07834;
        blend = 0.68;
        emissiveScale = 0.18;
      } else if (kind === 'terrain' || kind === 'water') {
        targetHex = 0xd46a2a;
        blend = 0.78;
        emissiveScale = 0.08;
      } else if (kind === 'boss') {
        targetHex = 0xd06224;
        blend = 0.72;
        emissiveScale = 0.14;
      } else {
        targetHex = 0xcc6024;
        blend = 0.74;
        emissiveScale = 0.1;
      }
      metalMul = 0.25;
      roughVal = 0.78;
    } else if (isNight) {
      if (kind === 'air') {
        targetHex = 0x0d131f;
        blend = 0.88;
        emissiveScale = 0.04;
      } else if (kind === 'player') {
        targetHex = 0x151d2e;
        blend = 0.72;
        emissiveScale = 0.06;
      } else if (kind === 'terrain' || kind === 'water') {
        targetHex = 0x0d1320;
        blend = 0.86;
        emissiveScale = 0.02;
      } else if (kind === 'boss') {
        targetHex = 0x111826;
        blend = 0.82;
        emissiveScale = 0.08;
      } else {
        targetHex = 0x0f1522;
        blend = 0.84;
        emissiveScale = 0.04;
      }
      metalMul = 0.15;
      roughVal = 0.9;
    } else if (isSnow) {
      if (kind === 'water') {
        // Frozen icy river glazed with snow
        targetHex = 0xbde0f2;
        blend = 0.88;
        emissiveScale = 0.12;
        metalMul = 0.45;
        overrideRoughness = 0.2;
      } else if (kind === 'terrain') {
        // Ground, instanced forest trees, trunks & rocks coated in crisp snow
        targetHex = 0xeaf2fa;
        blend = 0.82;
        emissiveScale = 0.14;
        metalMul = 0.1;
        roughVal = 0.96;
      } else if (kind === 'air') {
        // Whitewashed air enemies blending softly into the snowy atmosphere
        targetHex = 0xe6edf5;
        blend = 0.76;
        emissiveScale = 0.16;
        metalMul = 0.2;
        roughVal = 0.82;
      } else if (kind === 'ground') {
        targetHex = 0xe2e9f2;
        blend = 0.7;
        emissiveScale = 0.12;
        metalMul = 0.25;
        roughVal = 0.85;
      } else if (kind === 'boss') {
        targetHex = 0xdce6f2;
        blend = 0.68;
        emissiveScale = 0.12;
        metalMul = 0.35;
        roughVal = 0.76;
      } else {
        // Slight winter frost on player craft while keeping silhouette readable
        targetHex = 0xeef5fc;
        blend = 0.16;
        emissiveScale = 0.08;
        metalMul = 0.85;
        roughVal = 0.32;
      }
    }

    const targetColor = new THREE.Color(targetHex);

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (
        kind === 'player' &&
        (obj === this.playerRig.shieldMesh || obj === this.playerRig.leftFlame || obj === this.playerRig.rightFlame)
      ) {
        return;
      }

      const mat = obj.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (!mat.userData.origLook) {
          mat.userData.origLook = {
            color: mat.color.clone(),
            emissive: mat.emissive.clone(),
            emissiveIntensity: mat.emissiveIntensity,
            metalness: mat.metalness,
            roughness: mat.roughness,
          };
        }
        const orig = mat.userData.origLook as {
          color: THREE.Color;
          emissive: THREE.Color;
          emissiveIntensity: number;
          metalness: number;
          roughness: number;
        };

        if (isSpecial) {
          mat.color.copy(orig.color).lerp(targetColor, blend);
          mat.emissive.copy(targetColor).multiplyScalar(isDusk ? 0.45 : isSnow ? 0.28 : 0.25);
          mat.emissiveIntensity = emissiveScale;
          mat.metalness = orig.metalness * metalMul;
          mat.roughness = overrideRoughness !== null ? overrideRoughness : Math.max(orig.roughness, roughVal);
        } else {
          mat.color.copy(orig.color);
          mat.emissive.copy(orig.emissive);
          mat.emissiveIntensity = orig.emissiveIntensity;
          mat.metalness = orig.metalness;
          mat.roughness = orig.roughness;
        }
      } else if (mat instanceof THREE.MeshBasicMaterial) {
        if (!mat.userData.origBasicColor) {
          mat.userData.origBasicColor = mat.color.clone();
        }
        const origColor = mat.userData.origBasicColor as THREE.Color;
        if (isSpecial) {
          mat.color.copy(origColor).lerp(targetColor, Math.min(0.85, blend));
        } else {
          mat.color.copy(origColor);
        }
      }
    });
  }

  private resolveStage(
    areaNum: number,
    forcedWeather?: WeatherId,
    forcedTime?: TimeOfDayId
  ): { mode: TimeOfDayId; weather: WeatherId; cycle: number } {
    if (forcedTime) {
      return { mode: forcedTime, weather: forcedWeather ?? 'clear', cycle: 1 };
    }

    // Full-auto when all 7 checkboxes are ON or all 7 are OFF: follow difficulty season progression
    if (isStageFullAuto(this.stageSelection)) {
      const prog = getSeasonProgress(this.difficultyId, areaNum);
      const mode = prog.timeOfDay;
      let weather: WeatherId = 'clear';
      if (mode === 'morning' || mode === 'noon' || mode === 'afternoon') {
        if (forcedWeather) {
          weather = forcedWeather;
        } else if (prog.allowSnow && prog.allowRain) {
          if (Math.random() < prog.snowChance) {
            weather = 'snow';
          } else {
            weather = Math.random() < 0.5 ? 'rain' : 'clear';
          }
        } else if (prog.allowSnow) {
          weather = Math.random() < prog.snowChance ? 'snow' : 'clear';
        } else if (prog.allowRain) {
          weather = Math.random() < 0.5 ? 'rain' : 'clear';
        }
      }
      return { mode, weather, cycle: prog.cycle };
    }

    // Build explicit random pool from checked stage flags (overrides season restrictions)
    const pool: Array<{ mode: TimeOfDayId; weather: WeatherId }> = [];
    const sel = this.stageSelection;
    const dayTimes: TimeOfDayId[] = (['morning', 'noon', 'afternoon'] as TimeOfDayId[]).filter((t) => sel[t]);

    if (sel.morning) pool.push({ mode: 'morning', weather: 'clear' });
    if (sel.noon) pool.push({ mode: 'noon', weather: 'clear' });
    if (sel.afternoon) pool.push({ mode: 'afternoon', weather: 'clear' });
    if (sel.dusk) pool.push({ mode: 'dusk', weather: 'clear' });
    if (sel.night) pool.push({ mode: 'night', weather: 'clear' });

    const weatherBases: TimeOfDayId[] = dayTimes.length > 0 ? dayTimes : ['morning', 'noon', 'afternoon'];
    if (sel.rain) {
      for (const t of weatherBases) pool.push({ mode: t, weather: 'rain' });
    }
    if (sel.snow) {
      for (const t of weatherBases) pool.push({ mode: t, weather: 'snow' });
    }

    const candidates =
      pool.length > 1
        ? pool.filter((item) => `${item.mode}:${item.weather}` !== this.lastStageKey)
        : pool;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)] ?? { mode: 'morning' as TimeOfDayId, weather: 'clear' as WeatherId };
    this.lastStageKey = `${chosen.mode}:${chosen.weather}`;
    return { ...chosen, cycle: 1 };
  }

  private applyAreaAtmosphere(areaNum: number, forcedWeather?: WeatherId, forcedTime?: TimeOfDayId): void {
    const { mode, weather, cycle } = this.resolveStage(areaNum, forcedWeather, forcedTime);
    this.timeOfDay = mode;
    this.weather = weather;
    this.seasonCycle = cycle;
    this.stageScoreMultiplier = getStageScoreMultiplier(mode, weather);

    if (mode === 'morning') {
      this.scene.background = new THREE.Color(0xb6cade);
      this.fog.color.setHex(0xb0c4d8);
      this.fog.density = 0.0085;
      this.sunLight.color.setHex(0xffe7d1);
      this.sunLight.intensity = 1.85;
      this.sunLight.position.set(32, 34, 24);
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x465a44);
    } else if (mode === 'noon') {
      this.scene.background = new THREE.Color(0x88b4da);
      this.fog.color.setHex(0x82add2);
      this.fog.density = 0.0085;
      this.sunLight.color.setHex(0xfff7e8);
      this.sunLight.intensity = 2.15;
      this.sunLight.position.set(16, 56, 16);
      this.hemiLight.color.setHex(0xcfe8ff);
      this.hemiLight.groundColor.setHex(0x455a3b);
    } else if (mode === 'afternoon') {
      this.scene.background = new THREE.Color(0xc9a37b);
      this.fog.color.setHex(0xc19a72);
      this.fog.density = 0.0085;
      this.sunLight.color.setHex(0xffd49e);
      this.sunLight.intensity = 2.0;
      this.sunLight.position.set(-28, 34, 22);
      this.hemiLight.color.setHex(0xffe3bf);
      this.hemiLight.groundColor.setHex(0x4f4133);
    } else if (mode === 'dusk') {
      // Sunset orange everywhere: sky, fog, lights, terrain, player, enemies, bullets
      this.scene.background = new THREE.Color(0xd97336);
      this.fog.color.setHex(0xc9652b);
      this.fog.density = 0.0105;
      this.sunLight.color.setHex(0xff9442);
      this.sunLight.intensity = 1.85;
      this.sunLight.position.set(-38, 18, 14);
      this.hemiLight.color.setHex(0xffa966);
      this.hemiLight.groundColor.setHex(0x6b2f10);
    } else {
      // Dark low-visibility night battle
      this.scene.background = new THREE.Color(0x080c14);
      this.fog.color.setHex(0x070a12);
      this.fog.density = 0.0175;
      this.sunLight.color.setHex(0x475e8a);
      this.sunLight.intensity = 0.42;
      this.sunLight.position.set(22, 42, -18);
      this.hemiLight.color.setHex(0x162238);
      this.hemiLight.groundColor.setHex(0x05080f);
    }

    // Apply weather atmosphere overrides on morning/noon/afternoon
    if (weather === 'rain') {
      const bgColor = this.scene.background as THREE.Color;
      bgColor.lerp(new THREE.Color(0x7c8f9f), 0.58);
      this.fog.color.copy(bgColor).lerp(new THREE.Color(0x90a3b3), 0.35);
      this.fog.density = 0.0165; // Misty rain haze (霞)
      this.sunLight.intensity *= 0.68;
      this.sunLight.color.lerp(new THREE.Color(0xcbd5e1), 0.55);
      this.hemiLight.color.lerp(new THREE.Color(0xb0c4d4), 0.5);
    } else if (weather === 'snow') {
      const bgColor = this.scene.background as THREE.Color;
      bgColor.lerp(new THREE.Color(0xdce6f0), 0.68);
      this.fog.color.copy(bgColor).lerp(new THREE.Color(0xeef4fa), 0.45);
      this.fog.density = 0.013; // Chilly snowy mist
      this.sunLight.color.setHex(0xf1f5f9);
      this.sunLight.intensity = 1.65;
      this.hemiLight.color.setHex(0xf8fafc);
      this.hemiLight.groundColor.setHex(0xcbd5e1);
    }

    if (this.rainLines) this.rainLines.visible = weather === 'rain';
    if (this.snowPoints) this.snowPoints.visible = weather === 'snow';

    // Enemy bullet colors match time-of-day / weather
    if (this.eBulletMat && this.eBulletCoreMat) {
      if (mode === 'dusk') {
        this.eBulletMat.color.setHex(0xe06d2e);
        this.eBulletCoreMat.color.setHex(0xffb070);
      } else if (mode === 'night') {
        this.eBulletMat.color.setHex(0x2b313d);
        this.eBulletCoreMat.color.setHex(0x4c5463);
      } else if (weather === 'rain') {
        // Pale light blue in rain
        this.eBulletMat.color.setHex(0x93d5f7);
        this.eBulletCoreMat.color.setHex(0xe0f2fe);
      } else if (weather === 'snow') {
        // Low-contrast white in snow
        this.eBulletMat.color.setHex(0xe2e8f0);
        this.eBulletCoreMat.color.setHex(0xffffff);
      } else {
        this.eBulletMat.color.setHex(0xf43f5e);
        this.eBulletCoreMat.color.setHex(0xfff1f2);
      }
    }

    // Retint player, terrain chunks, river water, active enemies, ground units & boss
    if (this.playerRig) {
      this.applySceneObjectTint(this.playerRig.group, mode, 'player', weather);
    }
    if (this.waterMesh) {
      this.applySceneObjectTint(this.waterMesh, mode, 'water', weather);
    }
    for (const chunk of this.terrainChunks) {
      this.applySceneObjectTint(chunk.group, mode, 'terrain', weather);
    }
    for (const e of this.airEnemies) {
      this.applySceneObjectTint(e.group, mode, 'air', weather);
    }
    for (const g of this.groundEnemies) {
      this.applySceneObjectTint(g.group, mode, 'ground', weather);
    }
    if (this.fortress) {
      this.applySceneObjectTint(this.fortress.group, mode, 'boss', weather);
    }
  }

  // --- Public Controls called by React ---

  private syncActiveSettings(): void {
    if (this.difficultyId === 'custom') {
      this.activeSettings = { ...this.customSettings };
      this.activeScoreMultiplier = computeCustomScoreMultiplier(this.customSettings);
    } else {
      this.activeSettings = { ...DIFFICULTIES[this.difficultyId].settings };
      this.activeScoreMultiplier = computeCustomScoreMultiplier(this.activeSettings);
    }
  }

  private getActiveModeHighScore(): number {
    if (this.timeAttackEnabled) {
      return this.timeAttackMinutes === 3 ? (this.highScores.timeattack3m ?? 0) : 0;
    }
    return this.highScores[this.difficultyId] ?? 0;
  }

  public toggleStageSelection(key: StagePoolKey): void {
    this.setStageSelectionKey(key, !this.stageSelection[key]);
  }

  public setStageSelectionKey(key: StagePoolKey, checked: boolean): void {
    if (this.stageSelection[key] === checked) return;
    this.sound.unlock();
    this.sound.playUiSelect();
    this.stageSelection = {
      ...this.stageSelection,
      [key]: checked,
    };
    this.saveStageSelection();
    this.emitHud(true);
  }

  public setAllStageSelection(checked: boolean): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.stageSelection = {
      morning: checked,
      noon: checked,
      afternoon: checked,
      dusk: checked,
      night: checked,
      rain: checked,
      snow: checked,
    };
    this.saveStageSelection();
    this.emitHud(true);
  }

  private saveStageSelection(): void {
    try {
      window.localStorage.setItem(STAGE_SELECTION_KEY, JSON.stringify(this.stageSelection));
    } catch {
      // ignore storage restrictions
    }
  }

  public setTimeAttackConfig(enabled: boolean, minutes?: number): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.timeAttackEnabled = enabled;
    if (typeof minutes === 'number' && Number.isFinite(minutes)) {
      this.timeAttackMinutes = Math.max(1, Math.min(15, Math.round(minutes)));
    }
    this.timeRemaining = this.timeAttackMinutes * 60;
    this.highScore = this.getActiveModeHighScore();
    try {
      window.localStorage.setItem(
        TIME_ATTACK_KEY,
        JSON.stringify({ enabled: this.timeAttackEnabled, minutes: this.timeAttackMinutes })
      );
    } catch {
      // ignore storage restrictions
    }
    this.emitHud(true);
  }

  public setControlMode(mode: ControlMode): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.userChoseControlMode = true;
    this.controlMode = mode;
    try {
      window.localStorage.setItem(CONTROL_MODE_KEY, mode);
    } catch {
      // ignore storage restrictions
    }
    this.emitHud(true);
  }

  public setMenuModalOpen(open: boolean): void {
    this.menuModalOpen = open;
    if (open) {
      this.prevGpStart = true;
    } else {
      const gp = this.getActiveGamepad();
      this.prevGpStart = Boolean(gp?.buttons[this.gamepadConfig.mapping.pause]?.pressed);
    }
  }

  public setGamepadSettingsOpen(open: boolean): void {
    this.gamepadSettingsOpen = open;
    if (open) {
      this.prevGpStart = true;
      this.pollGamepadSystemButtons();
      this.emitHud(true);
    } else {
      this.cancelGamepadAutoDetect();
      const gp = this.getActiveGamepad();
      this.prevGpStart = Boolean(gp?.buttons[this.gamepadConfig.mapping.pause]?.pressed);
      this.prevGpBomb = Boolean(gp?.buttons[this.gamepadConfig.mapping.bomb]?.pressed);
      this.prevGpBlaster = Boolean(gp?.buttons[this.gamepadConfig.mapping.blaster]?.pressed);
    }
  }

  public selectGamepadDevice(device: { id: string; index: number } | null): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.detectingGamepad = false;
    this.detectButtonSnapshots.clear();
    this.detectAxisSnapshots.clear();
    this.gamepadConfig = {
      ...this.gamepadConfig,
      preferredGamepadId: device ? device.id : null,
      preferredGamepadIndex: device ? device.index : null,
    };
    this.saveGamepadConfig();
    const gp = this.getActiveGamepad();
    this.prevGpStart = Boolean(gp?.buttons[this.gamepadConfig.mapping.pause]?.pressed);
    this.prevGpBomb = Boolean(gp?.buttons[this.gamepadConfig.mapping.bomb]?.pressed);
    this.prevGpBlaster = Boolean(gp?.buttons[this.gamepadConfig.mapping.blaster]?.pressed);
    this.pollGamepadSystemButtons();
    this.emitHud(true);
  }

  public startGamepadAutoDetect(): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.detectButtonSnapshots.clear();
    this.detectAxisSnapshots.clear();
    const pads = this.getConnectedGamepads();
    for (const pad of pads) {
      this.detectButtonSnapshots.set(
        pad.index,
        pad.buttons.map((b) => Boolean(b?.pressed))
      );
      this.detectAxisSnapshots.set(
        pad.index,
        pad.axes.map((a) => a ?? 0)
      );
    }
    this.detectingGamepad = true;
    this.gamepadLive = { ...this.gamepadLive, detectingGamepad: true };
    this.emitHud(true);
  }

  public cancelGamepadAutoDetect(): void {
    if (!this.detectingGamepad) return;
    this.detectingGamepad = false;
    this.detectButtonSnapshots.clear();
    this.detectAxisSnapshots.clear();
    this.gamepadLive = { ...this.gamepadLive, detectingGamepad: false };
    this.emitHud(true);
  }

  public updateGamepadConfig(partial: Partial<GamepadConfig>): void {
    const dz = typeof partial.deadzone === 'number'
      ? Math.max(0.05, Math.min(0.45, Math.round(partial.deadzone * 100) / 100))
      : this.gamepadConfig.deadzone;
    this.gamepadConfig = {
      deadzone: dz,
      mapping: partial.mapping ? { ...this.gamepadConfig.mapping, ...partial.mapping } : { ...this.gamepadConfig.mapping },
      preferredGamepadId:
        partial.preferredGamepadId !== undefined ? partial.preferredGamepadId : this.gamepadConfig.preferredGamepadId,
      preferredGamepadIndex:
        partial.preferredGamepadIndex !== undefined ? partial.preferredGamepadIndex : this.gamepadConfig.preferredGamepadIndex,
    };
    this.saveGamepadConfig();
    this.emitHud(true);
  }

  public setGamepadButtonBinding(action: GamepadAction, buttonIndex: number): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    const nextMapping = { ...this.gamepadConfig.mapping };
    const prevBtn = nextMapping[action];
    const actions: GamepadAction[] = ['shot', 'blaster', 'bomb', 'pause'];
    for (const other of actions) {
      if (other !== action && nextMapping[other] === buttonIndex) {
        nextMapping[other] = prevBtn;
      }
    }
    nextMapping[action] = buttonIndex;
    this.gamepadConfig = {
      ...this.gamepadConfig,
      mapping: nextMapping,
    };
    this.saveGamepadConfig();
    this.prevGpStart = true;
    this.prevGpBomb = true;
    this.prevGpBlaster = true;
    this.emitHud(true);
  }

  public resetGamepadConfig(): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.cancelGamepadAutoDetect();
    this.gamepadConfig = {
      deadzone: DEFAULT_GAMEPAD_CONFIG.deadzone,
      mapping: { ...DEFAULT_GAMEPAD_CONFIG.mapping },
      preferredGamepadId: null,
      preferredGamepadIndex: null,
    };
    this.saveGamepadConfig();
    this.pollGamepadSystemButtons();
    this.emitHud(true);
  }

  private saveGamepadConfig(): void {
    try {
      window.localStorage.setItem(GAMEPAD_CONFIG_KEY, JSON.stringify(this.gamepadConfig));
    } catch {
      // ignore storage restrictions
    }
  }

  public setDifficulty(id: DifficultyId): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.difficultyId = id;
    this.diff = DIFFICULTIES[id];
    this.syncActiveSettings();
    this.emitHud(true);
  }

  public updateCustomSettings(partial: Partial<CustomDifficultySettings>): void {
    this.customSettings = { ...this.customSettings, ...partial };
    this.difficultyId = 'custom';
    this.diff = DIFFICULTIES.custom;
    this.syncActiveSettings();
    try {
      window.localStorage.setItem(CUSTOM_SETTINGS_KEY, JSON.stringify(this.customSettings));
    } catch {
      // ignore storage restrictions
    }
    this.emitHud(true);
  }

  public applyPresetToCustom(preset: PresetDifficultyId): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.customSettings = { ...PRESET_SETTINGS[preset] };
    this.difficultyId = 'custom';
    this.diff = DIFFICULTIES.custom;
    this.syncActiveSettings();
    try {
      window.localStorage.setItem(CUSTOM_SETTINGS_KEY, JSON.stringify(this.customSettings));
    } catch {
      // ignore storage restrictions
    }
    this.emitHud(true);
  }

  public startTestMode(): void {
    this.startGame(this.difficultyId, true);
  }

  public startGame(id?: DifficultyId, isTestMode = false): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    if (id) {
      this.difficultyId = id;
      this.diff = DIFFICULTIES[id];
    }
    this.syncActiveSettings();

    this.testMode = isTestMode;
    this.gameOverReason = 'lives';
    this.clearDynamicEntities();
    this.score = 0;
    this.rawScoreForLife = 0;
    this.previousHighScoreAtStart = this.timeAttackEnabled
      ? this.timeAttackMinutes === 3
        ? this.highScores.timeattack3m
        : null
      : this.highScores[this.difficultyId];
    this.highScore = this.getActiveModeHighScore();
    this.lives = this.diff.lives;
    this.bombs = isTestMode ? 9 : this.diff.bombs;
    this.nextExtraLifeScore = this.diff.extraLifeInterval;
    this.timeRemaining = this.timeAttackMinutes * 60;
    this.area = 1;
    this.areaTimer = 0;
    this.enemiesDestroyed = 0;
    this.groundDestroyed = 0;

    this.playerX = 0;
    this.playerZ = 5.5;
    this.playerBank = 0;
    this.playerPitch = 0;
    this.invulnTimer = isTestMode ? 0 : 2.0;
    this.respawnTimer = 0;
    this.shotCooldown = 0;
    this.bombCooldown = 0;
    this.playerRig.group.visible = true;
    this.playerShadow.visible = true;

    this.airSpawnTimer = 1.0;
    this.tankSpawnTimer = 2.2;
    this.turretSpawnTimer = 1.4;
    this.buriedSpawnTimer = 3.6;
    this.bonusGroundTimer = 6.0;
    this.slabSpawnTimer = 5.5;
    this.missedRadarCount = 0;

    this.lastStageKey = '';
    this.applyAreaAtmosphere(1);
    const todLabel = TIME_OF_DAY_LABELS[this.timeOfDay];
    const showWeather = this.timeOfDay === 'morning' || this.timeOfDay === 'noon' || this.timeOfDay === 'afternoon';
    const stageLabel = showWeather ? `${todLabel}・${WEATHER_LABELS[this.weather]}` : todLabel;
    const cycleTag = isStageFullAuto(this.stageSelection) ? `S${this.seasonCycle} · ` : '';
    this.showAreaBanner(
      isTestMode
        ? 'テスト飛行モード（当たり判定なし）'
        : this.timeAttackEnabled
        ? `TIME ATTACK ${this.timeAttackMinutes}分（${cycleTag}${stageLabel}）— スタート`
        : `AREA 01（${cycleTag}${stageLabel}）— 作戦開始`
    );
    this.phase = 'playing';
    this.sound.startBgm('normal');
    this.emitHud(true);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.emitHud(true);
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.emitHud(true);
    }
  }

  public returnToTitle(): void {
    this.sound.unlock();
    this.sound.playUiSelect();
    this.sound.stopBgm();
    this.testMode = false;
    this.gameOverReason = 'lives';
    this.missedRadarCount = 0;
    this.clearDynamicEntities();
    this.phase = 'title';
    this.playerRig.group.visible = true;
    this.playerShadow.visible = true;
    this.highScore = this.getActiveModeHighScore();
    this.applyAreaAtmosphere(1, 'clear', 'morning');
    this.emitHud(true);
  }

  public toggleMute(): void {
    this.setSoundMuted(!this.sound.isMuted());
  }

  public setSoundMuted(muted: boolean): void {
    this.sound.unlock();
    if (this.sound.isMuted() === muted) return;
    this.sound.setMuted(muted);
    if (!muted) this.sound.playUiSelect();
    this.emitHud(true);
  }

  public toggleRapidFire(): void {
    this.setRapidFire(!this.rapidFire);
  }

  public setRapidFire(enabled: boolean): void {
    if (this.rapidFire === enabled) return;
    this.sound.unlock();
    this.sound.playUiSelect();
    this.rapidFire = enabled;
    try {
      window.localStorage.setItem(RAPID_FIRE_KEY, String(this.rapidFire));
    } catch {
      // ignore storage errors
    }
    this.emitHud(true);
  }

  public playMenuNavSound(): void {
    this.sound.unlock();
    this.sound.playUiSelect();
  }

  public triggerSmartBomb(): void {
    if (this.phase !== 'playing') return;
    if ((!this.testMode && this.bombs <= 0) || this.smartBombWave.active || this.respawnTimer > 0) return;

    this.sound.unlock();
    this.sound.playSmartBomb();
    if (!this.testMode) {
      this.bombs -= 1;
    }
    this.invulnTimer = Math.max(this.invulnTimer, 2.0);
    this.shakeIntensity = 0.95;
    this.cameraFovTarget = 52;
    this.bombFlashKey += 1;

    this.smartBombWave.active = true;
    this.smartBombWave.elapsed = 0;
    this.smartBombWave.originX = this.playerX;
    this.smartBombWave.originZ = this.playerZ;
    this.smartBombWave.clearedRadius = 0;
    this.smartBombWave.dome.position.set(this.playerX, 0, this.playerZ);
    this.smartBombWave.ring.position.set(this.playerX, AIR_Y, this.playerZ);
    this.smartBombWave.dome.visible = true;
    this.smartBombWave.ring.visible = true;

    this.emitHud(true);
  }

  public triggerBlaster(): void {
    if (this.phase !== 'playing' || this.respawnTimer > 0 || this.bombCooldown > 0) return;
    this.sound.unlock();
    this.fireBlaster();
  }

  private clearDynamicEntities(): void {
    this.airEnemies.forEach((e) => this.scene.remove(e.group));
    this.airEnemies = [];
    this.groundEnemies.forEach((g) => this.scene.remove(g.group));
    this.groundEnemies = [];
    this.playerShots.forEach((s) => this.scene.remove(s.mesh));
    this.playerShots = [];
    this.blasterBombs.forEach((b) => this.scene.remove(b.mesh));
    this.blasterBombs = [];
    this.enemyBullets.forEach((b) => this.scene.remove(b.mesh));
    this.enemyBullets = [];
    this.particles.forEach((p) => this.scene.remove(p.mesh));
    this.particles = [];
    this.shockwaves.forEach((r) => this.scene.remove(r.mesh));
    this.shockwaves = [];

    if (this.fortress) {
      this.scene.remove(this.fortress.group);
      this.fortress = null;
    }
    this.bossActive = false;
    this.bossShadow.visible = false;
    this.bossCoreExposed = false;

    this.smartBombWave.active = false;
    this.smartBombWave.dome.visible = false;
    this.smartBombWave.ring.visible = false;

    this.popups = [];
    this.popupTimers.clear();
  }

  private handleGamepadConnected = (): void => {
    this.gamepadConnected = true;
    if (this.phase === 'title' && !this.userChoseControlMode && !this.autoSwitchedToGamepad) {
      this.controlMode = 'gamepad';
      this.autoSwitchedToGamepad = true;
    }
    this.emitHud(true);
  };

  private handleGamepadDisconnected = (): void => {
    this.gamepadConnected = this.getActiveGamepad() !== null;
    this.emitHud(true);
  };

  private getConnectedGamepads(): Gamepad[] {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      return [];
    }
    const pads = navigator.getGamepads();
    const connected: Gamepad[] = [];
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p && p.connected) connected.push(p);
    }
    return connected;
  }

  private isLikelyNonGamepad(gp: Gamepad): boolean {
    if (NON_GAMEPAD_PATTERN.test(gp.id || '')) return true;
    if (gp.mapping !== 'standard' && gp.buttons.length < 8) return true;
    return false;
  }

  private pickActiveGamepad(pads: Gamepad[]): { gp: Gamepad | null; usingFallback: boolean; preferredMissing: boolean } {
    if (pads.length === 0) {
      return { gp: null, usingFallback: false, preferredMissing: this.gamepadConfig.preferredGamepadId !== null };
    }

    const prefId = this.gamepadConfig.preferredGamepadId;
    const prefIdx = this.gamepadConfig.preferredGamepadIndex;
    let preferredMissing = false;

    if (prefId !== null) {
      const exact = pads.find((p) => p.id === prefId && p.index === prefIdx);
      if (exact) return { gp: exact, usingFallback: false, preferredMissing: false };
      const byId = pads.find((p) => p.id === prefId);
      if (byId) return { gp: byId, usingFallback: false, preferredMissing: false };
      preferredMissing = true;
    }

    // Smart auto-selection: prioritize standard XInput/Web Gamepad mapping over macro/left-hand HID devices
    let best: Gamepad | null = null;
    let bestScore = -1;
    for (const p of pads) {
      const isStd = p.mapping === 'standard';
      const nonGp = this.isLikelyNonGamepad(p);
      let score = 0;
      if (isStd && !nonGp) score = 3;
      else if (isStd) score = 2;
      else if (!nonGp) score = 1;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return { gp: best, usingFallback: preferredMissing, preferredMissing };
  }

  private getActiveGamepad(): Gamepad | null {
    return this.pickActiveGamepad(this.getConnectedGamepads()).gp;
  }

  private pollGamepadSystemButtons(): Gamepad | null {
    const pads = this.getConnectedGamepads();

    // Auto-detect target controller across ALL connected devices using snapshot deltas
    // so resting analog sticks/pedals on left-hand devices cannot hijack detection.
    if (this.detectingGamepad && pads.length > 0) {
      for (const p of pads) {
        const prevBtns = this.detectButtonSnapshots.get(p.index);
        const prevAxes = this.detectAxisSnapshots.get(p.index);
        let triggered = false;

        for (let i = 0; i < p.buttons.length; i++) {
          const isPressed = Boolean(p.buttons[i]?.pressed);
          const wasPressed = prevBtns ? Boolean(prevBtns[i]) : false;
          if (isPressed && !wasPressed) {
            triggered = true;
            break;
          }
        }
        if (!triggered && prevAxes) {
          for (let i = 0; i < p.axes.length; i++) {
            const val = p.axes[i] ?? 0;
            const prevVal = prevAxes[i] ?? 0;
            if (Math.abs(val - prevVal) > 0.55) {
              triggered = true;
              break;
            }
          }
        }
        if (triggered) {
          this.selectGamepadDevice({ id: p.id, index: p.index });
          return p;
        }
      }
    }

    const { gp, usingFallback, preferredMissing } = this.pickActiveGamepad(pads);
    const connected = gp !== null;
    if (connected !== this.gamepadConnected) {
      this.gamepadConnected = connected;
      if (connected && this.phase === 'title' && !this.userChoseControlMode && !this.autoSwitchedToGamepad) {
        this.controlMode = 'gamepad';
        this.autoSwitchedToGamepad = true;
      }
      this.emitHud(true);
    }

    const devices: GamepadDeviceInfo[] = pads.map((p) => {
      const pressedButtons: number[] = [];
      for (let i = 0; i < p.buttons.length; i++) {
        if (p.buttons[i]?.pressed) pressedButtons.push(i);
      }
      let axisActivity = false;
      for (let i = 0; i < p.axes.length; i++) {
        if (Math.abs(p.axes[i] ?? 0) > 0.35) {
          axisActivity = true;
          break;
        }
      }
      return {
        index: p.index,
        id: p.id || `Controller #${p.index}`,
        mapping: p.mapping || 'non-standard',
        isStandard: p.mapping === 'standard',
        likelyNonGamepad: this.isLikelyNonGamepad(p),
        axesCount: p.axes.length,
        buttonsCount: p.buttons.length,
        pressedButtons,
        axisActivity,
      };
    });

    if (gp) {
      const pressedButtons: number[] = [];
      for (let i = 0; i < gp.buttons.length; i++) {
        if (gp.buttons[i]?.pressed) pressedButtons.push(i);
      }
      const dpadX = (gp.buttons[15]?.pressed ? 1 : 0) - (gp.buttons[14]?.pressed ? 1 : 0);
      const dpadY = (gp.buttons[13]?.pressed ? 1 : 0) - (gp.buttons[12]?.pressed ? 1 : 0);
      this.gamepadLive = {
        connected: true,
        name: gp.id || 'Gamepad',
        activeIndex: gp.index,
        usingFallback,
        preferredMissing,
        detectingGamepad: this.detectingGamepad,
        axisX: Math.round((gp.axes[0] ?? 0) * 100) / 100,
        axisY: Math.round((gp.axes[1] ?? 0) * 100) / 100,
        dpadX,
        dpadY,
        pressedButtons,
        devices,
      };
    } else if (this.gamepadLive.connected || this.gamepadLive.devices.length !== devices.length || this.detectingGamepad) {
      this.gamepadLive = {
        connected: false,
        name: '',
        activeIndex: null,
        usingFallback: false,
        preferredMissing,
        detectingGamepad: this.detectingGamepad,
        axisX: 0,
        axisY: 0,
        dpadX: 0,
        dpadY: 0,
        pressedButtons: [],
        devices,
      };
    }

    if (!gp || this.controlMode !== 'gamepad') {
      this.prevGpStart = false;
      this.prevGpBomb = false;
      this.prevGpBlaster = false;
      return null;
    }

    const pauseBtn = this.gamepadConfig.mapping.pause;
    const startPressed = Boolean(gp.buttons[pauseBtn]?.pressed);
    if (this.gamepadSettingsOpen || this.menuModalOpen || this.detectingGamepad) {
      this.prevGpStart = startPressed;
      return gp;
    }

    if (startPressed && !this.prevGpStart) {
      this.sound.unlock();
      if (this.phase === 'title' || this.phase === 'gameover') {
        this.startGame(this.difficultyId);
      } else if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
    }
    this.prevGpStart = startPressed;
    return gp;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);

    this.resizeObserver = new ResizeObserver(() => {
      this.handleResize();
    });
    this.resizeObserver.observe(this.container);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }

    this.sound.unlock();

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }

    if ((code === 'KeyP' || code === 'Escape') && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
      return;
    }

    // Difficulty / start shortcut on title screen (ignored when interacting with sliders or gamepad settings)
    if (this.phase === 'title' && !e.repeat) {
      if (this.gamepadSettingsOpen) return;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'BUTTON') return;
      const order: DifficultyId[] = ['easy', 'normal', 'hard', 'custom'];
      const idx = order.indexOf(this.difficultyId);
      if (code === 'ArrowLeft' || code === 'KeyA') {
        this.setDifficulty(order[(idx + order.length - 1) % order.length]);
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        this.setDifficulty(order[(idx + 1) % order.length]);
      } else if (code === 'Enter' || code === 'Space') {
        this.startGame(this.difficultyId);
      }
      return;
    }

    if (this.phase === 'gameover' && !e.repeat && (code === 'Enter' || code === 'Space')) {
      this.startGame(this.difficultyId);
      return;
    }

    if (this.phase === 'playing' && !e.repeat) {
      if (code === 'KeyC' || code === 'KeyB' || code === 'ControlLeft' || code === 'ControlRight') {
        this.triggerSmartBomb();
      } else if (code === 'KeyX' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Enter') {
        this.fireBlaster();
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (this.phase === 'title') {
      this.pollGamepadSystemButtons();
      this.updateTitleAttract(dt);
    } else if (this.phase === 'playing') {
      this.updatePlaying(dt);
    } else if (this.phase === 'paused') {
      this.pollGamepadSystemButtons();
    } else if (this.phase === 'gameover') {
      this.pollGamepadSystemButtons();
      this.updateWorldScroll(dt * 0.35);
      this.updateParticles(dt);
      this.updateShockwaves(dt);
      this.updatePopups(dt);
    }

    this.updateWeather(dt);
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);

    this.hudSyncTimer += dt;
    const syncInterval = this.gamepadSettingsOpen ? 0.04 : 0.08;
    if (this.hudSyncTimer >= syncInterval) {
      this.hudSyncTimer = 0;
      this.emitHud(false);
    }

    this.scheduleNextFrame();
  };

  private updateTitleAttract(dt: number): void {
    this.attractTime += dt;
    this.updateWorldScroll(dt * 0.72);

    const targetX = Math.sin(this.attractTime * 0.7) * 7.2;
    const targetZ = 4.5 + Math.cos(this.attractTime * 0.48) * 2.2;
    this.playerBank = THREE.MathUtils.damp(this.playerBank, -(targetX - this.playerX) * 0.35, 5, dt);
    this.playerX = THREE.MathUtils.damp(this.playerX, targetX, 3.2, dt);
    this.playerZ = THREE.MathUtils.damp(this.playerZ, targetZ, 3.2, dt);
    this.playerRig.group.position.set(this.playerX, AIR_Y + Math.sin(this.attractTime * 2.4) * 0.18, this.playerZ);
    this.playerRig.group.rotation.set(0, 0, this.playerBank);

    this.animateEngineFlames(dt);
    this.updatePlayerShadow();
    this.reticleGroup.visible = false;

    // Gentle showcase toroids
    this.airSpawnTimer -= dt;
    if (this.airSpawnTimer <= 0 && this.airEnemies.length < 4) {
      this.spawnToroid((Math.random() - 0.5) * 22);
      this.airSpawnTimer = 2.4;
    }
    for (let i = this.airEnemies.length - 1; i >= 0; i--) {
      const e = this.airEnemies[i];
      e.z += e.vz * dt * 0.75;
      e.x += Math.sin(e.phase + e.z * 0.15) * dt * 4.0;
      e.group.position.set(e.x, e.y, e.z);
      e.group.rotation.y += dt * 2.2;
      if (e.z > 20) {
        this.scene.remove(e.group);
        this.airEnemies.splice(i, 1);
      }
    }
  }

  private updatePlaying(dt: number): void {
    const scrollMul = (this.bossActive ? 0.52 : 1.0) * this.activeSettings.scrollSpeed;
    const scrollStep = BASE_SCROLL_SPEED * scrollMul * dt;
    this.updateWorldScroll(scrollMul * dt);

    if (this.timeAttackEnabled && !this.testMode) {
      this.timeRemaining = Math.max(0, this.timeRemaining - dt);
      if (this.timeRemaining <= 0) {
        this.gameOverReason = 'timeup';
        this.phase = 'gameover';
        this.sound.stopBgm();
        this.sound.playBonusChime();
        this.recordScoreToTable();
        this.emitHud(true);
        return;
      }
    }

    if (this.areaBannerTimer > 0) {
      this.areaBannerTimer -= dt;
      if (this.areaBannerTimer <= 0) this.areaBannerText = null;
    }

    // Player movement & respawn handling
    const gp = this.pollGamepadSystemButtons();
    if (this.respawnTimer > 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.playerRig.group.visible = true;
        this.playerShadow.visible = true;
        this.invulnTimer = 2.4;
        this.playerX = 0;
        this.playerZ = 6.5;
      }
    } else {
      let ix = 0;
      let iz = 0;
      let wantShot = false;
      let wantBlaster = false;
      let wantBombEdge = false;

      if (this.controlMode === 'gamepad' && gp) {
        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        const deadzone = this.gamepadConfig.deadzone;
        if (Math.abs(ax) > deadzone) ix += ax;
        if (Math.abs(ay) > deadzone) iz += ay;
        if (gp.buttons[14]?.pressed) ix -= 1; // D-pad left
        if (gp.buttons[15]?.pressed) ix += 1; // D-pad right
        if (gp.buttons[12]?.pressed) iz -= 1; // D-pad up
        if (gp.buttons[13]?.pressed) iz += 1; // D-pad down

        const mag = Math.hypot(ix, iz);
        if (mag > 1) {
          ix /= mag;
          iz /= mag;
        }

        const m = this.gamepadConfig.mapping;
        wantShot = Boolean(gp.buttons[m.shot]?.pressed);
        const blasterHeld = Boolean(gp.buttons[m.blaster]?.pressed);
        wantBlaster = blasterHeld;
        this.prevGpBlaster = blasterHeld;

        const bombHeld = Boolean(gp.buttons[m.bomb]?.pressed);
        wantBombEdge = bombHeld && !this.prevGpBomb;
        this.prevGpBomb = bombHeld;
      } else {
        if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) ix -= 1;
        if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) ix += 1;
        if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) iz -= 1;
        if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) iz += 1;
        if (ix !== 0 && iz !== 0) {
          const inv = 1 / Math.SQRT2;
          ix *= inv;
          iz *= inv;
        }
        wantShot = this.keys.has('KeyZ') || this.keys.has('Space');
        wantBlaster = this.keys.has('KeyX') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      }

      if (wantBombEdge) {
        this.triggerSmartBomb();
      }

      const speed = 22.5;
      this.playerX = THREE.MathUtils.clamp(this.playerX + ix * speed * dt, -FIELD_HALF_X, FIELD_HALF_X);
      this.playerZ = THREE.MathUtils.clamp(this.playerZ + iz * speed * dt, PLAYER_MIN_Z, PLAYER_MAX_Z);

      this.playerBank = THREE.MathUtils.damp(this.playerBank, -ix * 0.42, 11, dt);
      this.playerPitch = THREE.MathUtils.damp(this.playerPitch, -iz * 0.14, 10, dt);

      this.playerRig.group.position.set(this.playerX, AIR_Y, this.playerZ);
      this.playerRig.group.rotation.set(this.playerPitch, 0, this.playerBank);

      if (this.invulnTimer > 0) {
        this.invulnTimer -= dt;
        const shieldMat = this.playerRig.shieldMesh.material as THREE.MeshBasicMaterial;
        shieldMat.opacity = this.invulnTimer > 0 || this.testMode ? 0.25 + Math.sin(performance.now() * 0.025) * 0.12 : 0;
        this.playerRig.shieldMesh.rotation.y += dt * 3.5;
      } else if (this.testMode) {
        const shieldMat = this.playerRig.shieldMesh.material as THREE.MeshBasicMaterial;
        shieldMat.opacity = 0.24 + Math.sin(performance.now() * 0.008) * 0.06;
        this.playerRig.shieldMesh.rotation.y += dt * 2.0;
      } else {
        (this.playerRig.shieldMesh.material as THREE.MeshBasicMaterial).opacity = 0;
      }

      this.animateEngineFlames(dt);
      this.updatePlayerShadow();

      // Continuous fire while held
      this.shotCooldown = Math.max(0, this.shotCooldown - dt);
      this.bombCooldown = Math.max(0, this.bombCooldown - dt);

      if (wantShot || this.rapidFire) {
        if (this.shotCooldown <= 0) {
          this.fireZapper();
        }
      }
      if (wantBlaster && this.bombCooldown <= 0) {
        this.fireBlaster();
      }
    }

    this.updateReticle(dt);
    this.updateSpawner(dt);
    this.updatePlayerShots(dt);
    this.updateBlasterBombs(dt);
    this.updateGroundEnemies(dt, scrollStep);
    this.updateAirEnemies(dt);
    this.updateBoss(dt);
    this.updateEnemyBullets(dt);
    this.updateSmartBombWave(dt);
    this.updateParticles(dt);
    this.updateShockwaves(dt);
    this.updatePopups(dt);
  }

  private updateWorldScroll(factorDt: number): void {
    const dz = BASE_SCROLL_SPEED * factorDt;
    this.worldScroll += dz;
    const totalLength = TERRAIN_CHUNK_LENGTH * CHUNK_COUNT;

    for (const chunk of this.terrainChunks) {
      chunk.group.position.z += dz;
      if (chunk.group.position.z > TERRAIN_CHUNK_LENGTH * 1.15) {
        chunk.group.position.z -= totalLength;
      }
    }
    // Gentle ripple shimmer on water
    this.waterMesh.position.y = -0.55 + Math.sin(this.worldScroll * 0.08) * 0.04;
  }

  private animateEngineFlames(dt: number): void {
    const flicker = 0.85 + Math.sin(performance.now() * 0.045) * 0.25;
    this.playerRig.leftFlame.scale.set(1, 1, flicker);
    this.playerRig.rightFlame.scale.set(1, 1, 0.9 + Math.cos(performance.now() * 0.05) * 0.22);
    void dt;
  }

  private updatePlayerShadow(): void {
    const gh = Math.max(-0.5, this.getGroundHeightAtScreen(this.playerX, this.playerZ));
    this.playerShadow.position.set(this.playerX + 1.2, gh + 0.16, this.playerZ + 1.0);
  }

  private updateReticle(dt: number): void {
    if (this.respawnTimer > 0) {
      this.reticleGroup.visible = false;
      return;
    }
    this.reticleGroup.visible = true;
    const rx = this.playerX;
    const rz = this.playerZ + RETICLE_LEAD_Z;
    const ry = Math.max(-0.45, this.getGroundHeightAtScreen(rx, rz)) + 0.35;

    let locked = false;
    let snapX = rx;
    let snapZ = rz;

    for (const g of this.groundEnemies) {
      if (!g.alive) continue;
      if (g.kind === 'buried' && !g.revealed) continue;
      const distSq = (g.x - rx) * (g.x - rx) + (g.z - rz) * (g.z - rz);
      if (distSq < 15.5) {
        locked = true;
        snapX = g.x;
        snapZ = g.z;
        break;
      }
    }

    // Also lock onto boss batteries if reticle aligns
    if (!locked && this.bossActive && this.fortress) {
      for (const b of this.fortress.batteries) {
        if (!b.alive) continue;
        const bx = this.bossX + b.offset.x;
        const bz = this.bossZ + b.offset.z;
        const dSq = (bx - rx) * (bx - rx) + (bz - rz) * (bz - rz);
        if (dSq < 18) {
          locked = true;
          snapX = bx;
          snapZ = bz;
          break;
        }
      }
    }

    if (locked && !this.targetLocked) {
      this.sound.playLockOn();
    }
    this.targetLocked = locked;
    this.lockedGroundPos.set(rx, ry, rz);

    this.reticleGroup.position.set(
      THREE.MathUtils.lerp(rx, snapX, locked ? 0.25 : 0),
      ry,
      THREE.MathUtils.lerp(rz, snapZ, locked ? 0.25 : 0)
    );
    this.reticleGroup.rotation.y += dt * (locked ? 4.5 : 1.3);

    const pulse = locked ? 1.12 + Math.sin(performance.now() * 0.028) * 0.14 : 1.0;
    this.reticleGroup.scale.setScalar(pulse);
    this.reticleOuterMat.color.setHex(locked ? 0xef4444 : 0xfde047);
    this.reticleInnerMat.color.setHex(locked ? 0xfca5a5 : 0xffffff);
  }

  private fireZapper(): void {
    this.shotCooldown = 0.095;
    this.sound.playZapper();

    const offsets = [-0.62, 0.62];
    for (const ox of offsets) {
      const mesh = new THREE.Mesh(this.shotGeo, this.shotMat);
      mesh.position.set(this.playerX + ox, AIR_Y, this.playerZ - 1.1);
      this.scene.add(mesh);
      this.playerShots.push({
        mesh,
        x: this.playerX + ox,
        z: this.playerZ - 1.1,
        vz: -58,
      });
    }
  }

  private fireBlaster(): void {
    if (this.bombCooldown > 0) return;
    this.bombCooldown = 0.34;
    this.sound.playBlasterDrop();

    const targetX = this.reticleGroup.position.x;
    const targetZ = this.reticleGroup.position.z;
    const targetY = Math.max(-0.45, this.getGroundHeightAtScreen(targetX, targetZ)) + 0.35;

    const mesh = new THREE.Mesh(this.bombGeo, this.bombMat);
    mesh.position.set(this.playerX, AIR_Y - 0.35, this.playerZ - 0.6);
    this.scene.add(mesh);

    this.blasterBombs.push({
      mesh,
      startX: this.playerX,
      startY: AIR_Y - 0.35,
      startZ: this.playerZ - 0.6,
      targetX,
      targetY,
      targetZ,
      elapsed: 0,
      duration: 0.42,
    });
  }

  private hasActiveRadar(): boolean {
    return this.groundEnemies.some((g) => g.kind === 'radar' && g.alive && g.z > -44 && g.z < 20);
  }

  private getRadarSquadMultiplier(): number {
    return Math.min(12, Math.pow(1.5, this.missedRadarCount));
  }

  private updateSpawner(dt: number): void {
    const s = this.activeSettings;
    const radarActive = this.hasActiveRadar();
    const radarSquadMul = this.getRadarSquadMultiplier();

    if (!this.bossActive) {
      this.areaTimer += dt;
      if (this.areaTimer >= this.areaDuration) {
        this.spawnBoss();
        return;
      }
    }

    // Air enemies (敵機) — continue attacking during boss fights, and each missed radar multiplies squadron count by 1.5x!
    if (s.enemySpawnRate > 0) {
      this.airSpawnTimer -= dt;
      const airCap = this.bossActive
        ? Math.min(44, Math.round(28 * Math.min(1.5, radarSquadMul)))
        : Math.min(64, Math.round(44 * Math.min(1.5, radarSquadMul)));
      if (this.airSpawnTimer <= 0 && this.airEnemies.length < airCap) {
        const roll = Math.random();
        if (roll < (this.bossActive ? 0.45 : 0.56)) {
          const baseX = (Math.random() - 0.5) * 20;
          const baseCount = Math.max(2, Math.min(7, Math.round(3 * Math.pow(s.enemySpawnRate, 0.35))));
          const count = Math.min(24, Math.max(1, Math.round(baseCount * radarSquadMul)));
          const spacing = count > 8 ? 1.85 : radarSquadMul > 1 ? 2.25 : 2.8;
          for (let i = 0; i < count; i++) {
            this.spawnToroid(
              THREE.MathUtils.clamp(baseX + (i - (count - 1) / 2) * spacing, -14.5, 14.5),
              -38 - i * (count > 10 ? 2.4 : 3.4)
            );
          }
        } else {
          const sx = (Math.random() - 0.5) * 22;
          const fighterCount = Math.min(16, Math.max(2, Math.round(2 * radarSquadMul)));
          for (let i = 0; i < fighterCount; i++) {
            const sideX = i % 2 === 0 ? sx + Math.floor(i / 2) * 3.0 : -sx * 0.7 - Math.floor(i / 2) * 3.0;
            this.spawnInterceptor(THREE.MathUtils.clamp(sideX, -14.5, 14.5), -38 - i * (fighterCount > 6 ? 2.8 : 4.2));
          }
        }
        const baseInterval = this.bossActive
          ? Math.max(0.7, (3.4 - this.area * 0.1) / s.enemySpawnRate)
          : Math.max(0.28, (3.15 - this.area * 0.14) / s.enemySpawnRate);
        this.airSpawnTimer = radarActive ? baseInterval * 0.78 : baseInterval;
      }
    }

    // Pause ground & monolith spawns during boss fight
    if (this.bossActive) return;

    // Spinning indestructible blocks / monolith slabs (ブロック)
    if (s.blockSpawnRate > 0) {
      this.slabSpawnTimer -= dt;
      if (this.slabSpawnTimer <= 0 && this.airEnemies.length < 48) {
        this.spawnMonolithSlab((Math.random() - 0.5) * 24);
        this.slabSpawnTimer = Math.max(0.55, 7.6 / s.blockSpawnRate);
      }
    }

    // Tanks (戦車)
    if (s.tankSpawnRate > 0) {
      this.tankSpawnTimer -= dt;
      if (this.tankSpawnTimer <= 0 && this.groundEnemies.length < 42) {
        this.spawnGroundUnit('tank', (Math.random() - 0.5) * 24, -44);
        this.tankSpawnTimer = Math.max(0.45, 5.2 / s.tankSpawnRate);
      }
    }

    // Surface turrets (地上砲台)
    if (s.turretSpawnRate > 0) {
      this.turretSpawnTimer -= dt;
      if (this.turretSpawnTimer <= 0 && this.groundEnemies.length < 42) {
        this.spawnGroundUnit('turret', (Math.random() - 0.5) * 24, -44);
        this.turretSpawnTimer = Math.max(0.32, 3.8 / s.turretSpawnRate);
      }
    }

    // Buried pop-up turrets (地面に埋まっている砲台)
    if (s.buriedTurretSpawnRate > 0) {
      this.buriedSpawnTimer -= dt;
      if (this.buriedSpawnTimer <= 0 && this.groundEnemies.length < 42) {
        this.spawnGroundUnit('buried', (Math.random() - 0.5) * 22, -44);
        this.buriedSpawnTimer = Math.max(0.48, 6.2 / s.buriedTurretSpawnRate);
      }
    }

    // Occasional radar base or hidden bonus obelisk
    this.bonusGroundTimer -= dt;
    if (this.bonusGroundTimer <= 0) {
      const gx = (Math.random() - 0.5) * 22;
      this.spawnGroundUnit(Math.random() < 0.55 ? 'radar' : 'obelisk', gx, -44);
      this.bonusGroundTimer = 7.5 + Math.random() * 3.0;
    }
  }

  private spawnToroid(x: number, z = -38): void {
    const group = createToroidModel();
    this.applySceneObjectTint(group, this.timeOfDay, 'air');
    group.position.set(x, AIR_Y, z);
    this.scene.add(group);
    this.airEnemies.push({
      kind: 'toroid',
      group,
      hp: 1,
      maxHp: 1,
      x,
      y: AIR_Y,
      z,
      vx: 0,
      vz: 14.5 * this.activeSettings.enemySpeed,
      phase: Math.random() * Math.PI * 2,
      fireCooldown: 0.9 + Math.random() * 1.2,
      radius: 1.35,
      score: 120,
    });
  }

  private spawnInterceptor(x: number, z = -38): void {
    const group = createInterceptorModel();
    this.applySceneObjectTint(group, this.timeOfDay, 'air');
    group.position.set(x, AIR_Y, z);
    this.scene.add(group);
    this.airEnemies.push({
      kind: 'interceptor',
      group,
      hp: 2,
      maxHp: 2,
      x,
      y: AIR_Y,
      z,
      vx: (x > 0 ? -3.4 : 3.4) * this.activeSettings.enemySpeed,
      vz: 18.2 * this.activeSettings.enemySpeed,
      phase: 0,
      fireCooldown: 0.7 + Math.random() * 0.8,
      radius: 1.45,
      score: 240,
    });
  }

  private spawnMonolithSlab(x: number): void {
    const group = createMonolithSlabModel();
    this.applySceneObjectTint(group, this.timeOfDay, 'air');
    group.position.set(x, AIR_Y, -40);
    this.scene.add(group);
    this.airEnemies.push({
      kind: 'slab',
      group,
      hp: 999,
      maxHp: 999,
      x,
      y: AIR_Y,
      z: -40,
      vx: 0,
      vz: 12.8 * this.activeSettings.scrollSpeed,
      phase: Math.random() * Math.PI,
      fireCooldown: 999,
      radius: 1.45,
      score: 0,
      indestructible: true,
    });
  }

  private spawnGroundUnit(kind: 'turret' | 'tank' | 'radar' | 'obelisk' | 'buried', x: number, z: number): void {
    const h = Math.max(-0.4, this.getGroundHeightAtScreen(x, z));
    if (kind === 'obelisk') {
      const { group, tower } = createObeliskSealModel();
      this.applySceneObjectTint(group, this.timeOfDay, 'ground');
      group.position.set(x, h, z);
      this.scene.add(group);
      this.groundEnemies.push({
        kind: 'obelisk',
        group,
        tower,
        revealed: false,
        revealProgress: 0,
        hp: 2, // After reveal, takes 2 more blaster hits to destroy for bonus score
        x,
        z,
        vx: 0,
        fireCooldown: 999,
        radius: 2.0,
        score: 2000,
        alive: true,
      });
      return;
    }

    if (kind === 'buried') {
      const { group, riser, hatchMat } = createBuriedTurretModel(this.textures);
      this.applySceneObjectTint(group, this.timeOfDay, 'ground');
      group.position.set(x, h, z);
      group.visible = false; // Completely hidden until it emerges from the ground
      this.scene.add(group);
      this.groundEnemies.push({
        kind: 'buried',
        group,
        riser,
        hatchMat,
        revealed: false,
        revealProgress: 0,
        firedBurst: false,
        hp: 1,
        x,
        z,
        vx: 0,
        fireCooldown: 0.45,
        radius: 2.1,
        score: 550,
        alive: true,
      });
      return;
    }

    let group: THREE.Group;
    let score = 300;
    const hp = 1;
    let vx = 0;
    let fireCooldown = 1.2;
    let turretPivot: THREE.Group | undefined;

    if (kind === 'turret') {
      group = createTurretModel(this.textures);
      score = 300;
      const rate = this.activeSettings.turretFireRate;
      fireCooldown = rate > 0 ? 0.2 + Math.random() * 0.28 : 999;
    } else if (kind === 'tank') {
      group = createTankModel();
      turretPivot = (group.getObjectByName('turretPivot') as THREE.Group) ?? undefined;
      score = 450;
      vx = (x > 0 ? -3.4 : 3.4) * this.activeSettings.tankSpeed;
      group.rotation.y = vx > 0 ? Math.PI / 2 : -Math.PI / 2;
      const rate = this.activeSettings.tankFireRate;
      fireCooldown = rate > 0 ? 0.18 + Math.random() * 0.25 : 999;
    } else {
      group = createRadarBaseModel();
      score = 600;
      fireCooldown = 999; // Radar bases never fire bullets
    }

    this.applySceneObjectTint(group, this.timeOfDay, 'ground');
    group.position.set(x, h, z);
    this.scene.add(group);

    this.groundEnemies.push({
      kind,
      group,
      turretPivot,
      aimedOnPlayer: false,
      burstRemaining: 0,
      burstTimer: 0,
      hp,
      x,
      z,
      vx,
      fireCooldown,
      radius: 2.1,
      score,
      alive: true,
    });
  }

  private spawnBoss(): void {
    this.bossActive = true;
    this.bossX = 0;
    this.bossZ = -48;
    this.bossPhaseTime = 0;
    this.bossCoreExposed = false;
    this.bossCoreFireCd = 1.2;

    const strength = this.activeSettings.bossStrength;
    this.fortress = createFortressModel(this.textures, strength, this.area);
    this.applySceneObjectTint(this.fortress.group, this.timeOfDay, 'boss');
    this.fortress.group.position.set(0, AIR_Y + 0.4, this.bossZ);
    this.scene.add(this.fortress.group);

    this.bossShadow.visible = true;

    const coreMax = Math.round(18 * strength);
    const totalBatteryMax = this.fortress.batteries.reduce((sum, b) => sum + b.maxHp, 0);
    this.bossMaxHp = coreMax + totalBatteryMax;
    this.bossHp = this.bossMaxHp;

    this.sound.startBgm('boss');
    this.showAreaBanner(`WARNING — 浮遊要塞 ANDOR CORE ${this.area}`);
    this.emitHud(true);
  }

  private updatePlayerShots(dt: number): void {
    for (let i = this.playerShots.length - 1; i >= 0; i--) {
      const s = this.playerShots[i];
      s.z += s.vz * dt;
      s.mesh.position.z = s.z;

      let hit = false;

      // Hit air enemies
      for (let j = this.airEnemies.length - 1; j >= 0; j--) {
        const e = this.airEnemies[j];
        const dx = s.x - e.x;
        const dz = s.z - e.z;
        if (dx * dx + dz * dz < (e.radius + 0.55) * (e.radius + 0.55)) {
          hit = true;
          if (e.indestructible) {
            this.sound.playArmorPing();
            this.spawnParticles(s.x, AIR_Y, s.z, 0x93c5fd, 4, 10);
          } else {
            e.hp -= 1;
            this.spawnParticles(s.x, AIR_Y, s.z, 0xfef08a, 4, 9);
            if (e.hp <= 0) {
              this.destroyAirEnemy(j);
            }
          }
          break;
        }
      }

      // Hit hovering boss fortress
      if (!hit && this.bossActive && this.fortress) {
        if (!this.bossCoreExposed) {
          for (const b of this.fortress.batteries) {
            if (!b.alive) continue;
            const bx = this.bossX + b.offset.x;
            const bz = this.bossZ + b.offset.z;
            if ((s.x - bx) * (s.x - bx) + (s.z - bz) * (s.z - bz) < 2.4 * 2.4) {
              hit = true;
              this.damageBossBattery(b, 1);
              break;
            }
          }
        } else {
          if ((s.x - this.bossX) * (s.x - this.bossX) + (s.z - this.bossZ) * (s.z - this.bossZ) < 2.8 * 2.8) {
            hit = true;
            this.damageBossCore(1);
          }
        }
      }

      if (hit || s.z < -42) {
        this.scene.remove(s.mesh);
        this.playerShots.splice(i, 1);
      }
    }
  }

  private updateBlasterBombs(dt: number): void {
    for (let i = this.blasterBombs.length - 1; i >= 0; i--) {
      const b = this.blasterBombs[i];
      b.elapsed += dt;
      const t = Math.min(1, b.elapsed / b.duration);

      // Parabolic drop arc toward reticle
      const x = THREE.MathUtils.lerp(b.startX, b.targetX, t);
      const z = THREE.MathUtils.lerp(b.startZ, b.targetZ, t);
      const y = THREE.MathUtils.lerp(b.startY, b.targetY, t * t) + Math.sin(t * Math.PI) * 1.4;
      b.mesh.position.set(x, y, z);
      const sc = 1.0 - t * 0.35;
      b.mesh.scale.setScalar(sc);

      if (t >= 1) {
        this.detonateBlaster(b.targetX, b.targetY, b.targetZ);
        this.scene.remove(b.mesh);
        this.blasterBombs.splice(i, 1);
      }
    }
  }

  private detonateBlaster(x: number, y: number, z: number): void {
    this.sound.playExplosion('medium');
    this.spawnShockwave(x, y + 0.2, z, 0xfbbf24, 5.2, 0.38);
    this.spawnParticles(x, y + 0.4, z, 0xf97316, 12, 13);

    const blastRadius = 4.6;
    for (const g of this.groundEnemies) {
      if (!g.alive) continue;
      if (g.kind === 'buried' && !g.revealed) continue;
      const dSq = (g.x - x) * (g.x - x) + (g.z - z) * (g.z - z);
      if (dSq <= blastRadius * blastRadius) {
        if (g.kind === 'obelisk') {
          if (!g.revealed) {
            g.revealed = true;
            g.hp = 2; // Requires 2 additional hits to destroy
            this.addScore(g.score, g.x, 2.8, g.z, 'bonus');
            this.sound.playBonusChime();
            this.spawnShockwave(g.x, 1.0, g.z, 0xfde047, 6.2, 0.55);
          } else {
            g.hp -= 1;
            if (g.hp > 0) {
              this.sound.playArmorPing();
              this.spawnParticles(g.x, 2.4, g.z, 0xfde047, 14, 15);
              this.spawnShockwave(g.x, 1.2, g.z, 0xf97316, 4.2, 0.35);
              this.pushPopup('あと1発!', g.x, 4.2, g.z, 'lock');
              if (g.tower) {
                const towerMat = g.tower.material as THREE.MeshStandardMaterial;
                towerMat.color.setHex(0xf97316);
                towerMat.emissive.setHex(0xea580c);
                towerMat.emissiveIntensity = 1.25;
                g.tower.rotation.z = 0.09;
              }
            } else {
              g.alive = false;
              this.groundDestroyed += 1;
              this.sound.playExplosion('large');
              this.sound.playBonusChime();
              this.addScore(5000, g.x, 3.4, g.z, 'bonus');
              this.pushPopup('BONUS!', g.x, 5.1, g.z, 'bonus');
              this.spawnParticles(g.x, 2.2, g.z, 0xfde047, 26, 20);
              this.spawnShockwave(g.x, 1.4, g.z, 0xfbbf24, 8.2, 0.65);
              this.scene.remove(g.group);
            }
          }
        } else {
          g.alive = false;
          this.groundDestroyed += 1;
          this.addScore(g.score, g.x, 1.8, g.z, 'score');
          if (g.kind === 'radar') {
            this.pushPopup('レーダー破壊！（増援阻止）', g.x, 3.6, g.z, 'bonus');
          }
          this.spawnParticles(g.x, 1.0, g.z, 0xf59e0b, 14, 15);
          this.scene.remove(g.group);
        }
      }
    }

    // Blaster also hits hovering boss batteries for bonus damage!
    if (this.bossActive && this.fortress) {
      if (!this.bossCoreExposed) {
        for (const b of this.fortress.batteries) {
          if (!b.alive) continue;
          const bx = this.bossX + b.offset.x;
          const bz = this.bossZ + b.offset.z;
          if ((bx - x) * (bx - x) + (bz - z) * (bz - z) < 5.2 * 5.2) {
            this.damageBossBattery(b, 3);
          }
        }
      } else {
        if ((this.bossX - x) * (this.bossX - x) + (this.bossZ - z) * (this.bossZ - z) < 6.0 * 6.0) {
          this.damageBossCore(3);
        }
      }
    }
  }

  private updateAirEnemies(dt: number): void {
    for (let i = this.airEnemies.length - 1; i >= 0; i--) {
      const e = this.airEnemies[i];
      if (e.kind === 'toroid') {
        e.z += e.vz * dt;
        e.phase += dt * 2.8;
        e.x += Math.sin(e.phase) * 6.2 * dt;
        e.group.rotation.y += dt * 3.8;
        e.group.rotation.x = Math.sin(e.phase) * 0.28;
      } else if (e.kind === 'interceptor') {
        // Plane-type enemy actively homes toward the player to ram!
        if (this.respawnTimer <= 0 && e.z < this.playerZ + 1.8) {
          const desiredSpeed = 19.2 * this.activeSettings.enemySpeed;
          const dx = this.playerX - e.x;
          const dz = this.playerZ - e.z;
          const dist = Math.hypot(dx, dz) || 1;
          const targetVx = (dx / dist) * desiredSpeed;
          const targetVz = Math.max(desiredSpeed * 0.45, (dz / dist) * desiredSpeed);
          e.vx = THREE.MathUtils.damp(e.vx, targetVx, 3.6, dt);
          e.vz = THREE.MathUtils.damp(e.vz, targetVz, 3.6, dt);
        }
        e.x += e.vx * dt;
        e.z += e.vz * dt;
        const heading = Math.atan2(e.vx, e.vz);
        e.group.rotation.y = THREE.MathUtils.damp(e.group.rotation.y, heading, 7, dt);
        e.group.rotation.z = THREE.MathUtils.damp(e.group.rotation.z, -e.vx * 0.06, 7, dt);
      } else if (e.kind === 'slab') {
        e.z += e.vz * dt;
        e.group.rotation.x += dt * 3.6;
        e.group.rotation.y += dt * 2.1;
      }

      e.group.position.set(e.x, e.y, e.z);

      // Firing (spread fan scaled by enemyBulletCount)
      if (!e.indestructible && this.respawnTimer <= 0 && e.z > -32 && e.z < 5) {
        e.fireCooldown -= dt;
        if (e.fireCooldown <= 0) {
          this.fireSpreadBullets(
            e.x,
            e.y,
            e.z,
            e.kind === 'interceptor' ? 19.5 : 14.5,
            this.activeSettings.enemyBulletCount,
            0.22
          );
          e.fireCooldown = (e.kind === 'interceptor' ? 1.55 : 2.3) / Math.max(0.6, Math.sqrt(this.activeSettings.enemySpeed));
        }
      }

      // Collision with player (skipped during no-hitbox test flight)
      if (!this.testMode && this.respawnTimer <= 0 && this.invulnTimer <= 0) {
        const dx = e.x - this.playerX;
        const dz = e.z - this.playerZ;
        const hitDist = e.radius + 0.85;
        if (dx * dx + dz * dz < hitDist * hitDist) {
          if (!e.indestructible) {
            this.destroyAirEnemy(i);
          }
          this.damagePlayer();
          return;
        }
      }

      if (e.z > 20) {
        this.scene.remove(e.group);
        this.airEnemies.splice(i, 1);
      }
    }
  }

  private updateGroundEnemies(dt: number, scrollStep: number): void {
    const s = this.activeSettings;
    for (let i = this.groundEnemies.length - 1; i >= 0; i--) {
      const g = this.groundEnemies[i];
      g.z += scrollStep;

      if (g.kind === 'tank' && g.alive) {
        g.x += g.vx * dt;
        const maxTankX = FIELD_HALF_X - 2;
        if (Math.abs(g.x) > maxTankX) {
          g.x = Math.sign(g.x) * maxTankX;
          g.vx *= -1;
          g.group.rotation.y = g.vx > 0 ? Math.PI / 2 : -Math.PI / 2;
          if (g.turretPivot) {
            g.turretPivot.rotation.y += Math.PI;
          }
        }
        // Rotate tank turret smoothly to aim at player before firing
        if (g.turretPivot) {
          const worldYaw = Math.atan2(this.playerX - g.x, this.playerZ - g.z);
          const targetLocal = worldYaw - g.group.rotation.y;
          let diff = targetLocal - g.turretPivot.rotation.y;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          const turnSpeed = 4.8 + s.tankSpeed * 0.6;
          const turnStep = Math.min(Math.abs(diff), turnSpeed * dt);
          g.turretPivot.rotation.y += Math.sign(diff) * turnStep;
          while (g.turretPivot.rotation.y > Math.PI) g.turretPivot.rotation.y -= Math.PI * 2;
          while (g.turretPivot.rotation.y < -Math.PI) g.turretPivot.rotation.y += Math.PI * 2;
          g.aimedOnPlayer = Math.abs(diff) < 0.28;
        }
      }

      const h = Math.max(-0.4, this.getGroundHeightAtScreen(g.x, g.z));
      g.group.position.set(g.x, h, g.z);

      if (g.kind === 'radar' && g.alive) {
        const spinner = g.group.getObjectByName('spinner');
        if (spinner) spinner.rotation.y += dt * 2.4;
      }

      if (g.kind === 'obelisk' && g.revealed && g.tower) {
        g.revealProgress = Math.min(1, (g.revealProgress || 0) + dt * 2.5);
        g.tower.position.y = THREE.MathUtils.lerp(-2.4, 2.0, g.revealProgress);
        g.tower.rotation.y += dt * 1.6;
      }

      // Buried pop-up turret stays completely invisible underground until it rises!
      if (g.kind === 'buried' && g.alive && g.riser) {
        if (!g.revealed && g.z > -22) {
          g.revealed = true;
          g.group.visible = true;
          this.spawnParticles(g.x, h + 0.5, g.z, 0xd6d3d1, 10, 10);
          if (g.hatchMat) g.hatchMat.opacity = 0.95;
        }
        if (g.revealed) {
          g.revealProgress = Math.min(1, (g.revealProgress || 0) + dt * 2.4);
          g.riser.position.y = THREE.MathUtils.lerp(-1.65, 0.05, g.revealProgress);
          g.riser.rotation.y = Math.atan2(this.playerX - g.x, this.playerZ - g.z);

          if (!g.firedBurst && g.revealProgress >= 0.9 && this.respawnTimer <= 0) {
            g.firedBurst = true;
            this.fireSpreadBullets(g.x, h + 1.55, g.z, 14.2, s.buriedTurretBurstCount, 0.24);
            this.spawnParticles(g.x, h + 1.8, g.z, 0xfb7185, 6, 8);
          }
        }
      }

      // Ground units fire aerial orbs aimed straight at the player from their actual muzzle heights:
      // - Tanks aim turret at player, then fire rapid consecutive bursts scaled by tankFireRate
      // - Ground turrets fire fan-spread volleys centered on the player scaled by turretFireRate
      // - Radar bases do NOT fire bullets; letting one escape multiplies future air squadrons by 1.5x
      if (g.alive && g.kind !== 'obelisk' && g.kind !== 'buried' && g.kind !== 'radar' && this.respawnTimer <= 0 && g.z > -36 && g.z < 4) {
        if (g.kind === 'tank') {
          const rate = s.tankFireRate;
          if (rate > 0) {
            if ((g.burstRemaining ?? 0) > 0) {
              g.burstTimer = (g.burstTimer ?? 0) - dt;
              if (g.burstTimer <= 0) {
                const yaw = g.group.rotation.y + (g.turretPivot?.rotation.y ?? 0);
                const mx = g.x + Math.sin(yaw) * 1.42;
                const mz = g.z + Math.cos(yaw) * 1.42;
                const my = h + 1.16;
                if (this.fireEnemyBullet(mx, my, mz, 14.5)) {
                  this.spawnParticles(mx, my, mz, 0xfbbf24, 3, 6);
                }
                g.burstRemaining = (g.burstRemaining ?? 1) - 1;
                if (g.burstRemaining > 0) {
                  g.burstTimer = 0.13;
                } else {
                  g.fireCooldown = Math.max(0.75, 1.45 / Math.sqrt(Math.max(0.5, rate)));
                }
              }
            } else {
              g.fireCooldown -= dt;
              if (g.fireCooldown <= 0 && g.aimedOnPlayer === true) {
                const burstCount = Math.max(1, Math.round(rate * 2));
                const yaw = g.group.rotation.y + (g.turretPivot?.rotation.y ?? 0);
                const mx = g.x + Math.sin(yaw) * 1.42;
                const mz = g.z + Math.cos(yaw) * 1.42;
                const my = h + 1.16;
                if (this.fireEnemyBullet(mx, my, mz, 14.5)) {
                  this.spawnParticles(mx, my, mz, 0xfbbf24, 3, 6);
                }
                g.burstRemaining = burstCount - 1;
                if (g.burstRemaining > 0) {
                  g.burstTimer = 0.13;
                } else {
                  g.fireCooldown = Math.max(0.75, 1.45 / Math.sqrt(Math.max(0.5, rate)));
                }
              }
            }
          }
        } else if (g.kind === 'turret') {
          const rate = s.turretFireRate;
          if (rate > 0) {
            g.fireCooldown -= dt;
            if (g.fireCooldown <= 0) {
              const fanCount = Math.max(1, Math.round(rate * 3));
              const spreadStep = fanCount > 1 ? Math.min(0.22, 1.25 / (fanCount - 1)) : 0;
              if (this.fireSpreadBullets(g.x, h + 1.55, g.z, 13.8, fanCount, spreadStep)) {
                this.spawnParticles(g.x, h + 1.55, g.z, 0xfb7185, 4, 7);
              }
              g.fireCooldown = Math.max(0.85, 1.45 / Math.sqrt(Math.max(0.5, rate)));
            }
          }
        }
      }

      if (!g.alive || g.z > 24) {
        if (g.kind === 'radar' && g.alive && g.z > 24) {
          this.missedRadarCount += 1;
          const mul = this.getRadarSquadMultiplier();
          this.pushPopup(`レーダー通過！飛行隊×${mul.toFixed(1)}`, g.x, 3.8, 12, 'bonus');
        }
        this.scene.remove(g.group);
        this.groundEnemies.splice(i, 1);
      }
    }
  }

  private updateBoss(dt: number): void {
    if (!this.bossActive || !this.fortress) return;

    this.bossPhaseTime += dt;

    // Descend gracefully into arena
    if (this.bossZ < this.bossTargetZ) {
      this.bossZ = THREE.MathUtils.damp(this.bossZ, this.bossTargetZ, 1.35, dt);
    }
    this.bossX = Math.sin(this.bossPhaseTime * 0.65) * 6.8;

    this.fortress.group.position.set(
      this.bossX,
      AIR_Y + 0.4 + Math.sin(this.bossPhaseTime * 1.8) * 0.3,
      this.bossZ
    );
    this.fortress.outerRing.rotation.z += dt * 0.65;
    this.fortress.coreMesh.rotation.y += dt * (this.bossCoreExposed ? 3.5 : 1.2);
    this.fortress.coreMesh.rotation.x += dt * 1.0;

    const bgh = Math.max(-0.4, this.getGroundHeightAtScreen(this.bossX, this.bossZ));
    this.bossShadow.position.set(this.bossX + 2.2, bgh + 0.2, this.bossZ + 2.0);

    // Player collision with boss hull (skipped during no-hitbox test flight / invulnerability)
    if (!this.testMode && this.respawnTimer <= 0 && this.invulnTimer <= 0) {
      const dx = this.playerX - this.bossX;
      const dz = this.playerZ - this.bossZ;
      const bossHitRadius = 7.4;
      if (dx * dx + dz * dz < bossHitRadius * bossHitRadius) {
        this.damagePlayer();
        return;
      }
    }

    // Slide shutters open when core is exposed
    if (this.bossCoreExposed) {
      this.fortress.shutterGroup.scale.x = THREE.MathUtils.damp(this.fortress.shutterGroup.scale.x, 2.2, 4, dt);
      this.fortress.shutterGroup.scale.z = THREE.MathUtils.damp(this.fortress.shutterGroup.scale.z, 2.2, 4, dt);
      this.fortress.shutterGroup.position.y = THREE.MathUtils.damp(this.fortress.shutterGroup.position.y, 1.2, 4, dt);
      this.fortress.coreMaterial.emissiveIntensity = 1.8 + Math.sin(this.bossPhaseTime * 12) * 0.55;
    }

    // Fire patterns driven by bossBulletCount AND escalate over elapsed fight time!
    const bossCount = Math.max(1, Math.round(this.activeSettings.bossBulletCount));
    const timeEscalation = Math.min(6, Math.floor(this.bossPhaseTime / 8));
    const cooldownScale = Math.max(0.48, 1 - this.bossPhaseTime * 0.012);
    if (this.respawnTimer <= 0) {
      if (!this.bossCoreExposed) {
        const basePerBattery = Math.max(1, Math.min(3, Math.ceil(bossCount / 4)));
        const perBattery = Math.min(6, basePerBattery + Math.floor((timeEscalation + 1) / 2));
        for (const b of this.fortress.batteries) {
          if (!b.alive) continue;
          b.fireCooldown -= dt;
          if (b.fireCooldown <= 0) {
            this.fireSpreadBullets(
              this.bossX + b.offset.x,
              AIR_Y,
              this.bossZ + b.offset.z,
              15.0 + timeEscalation * 0.35,
              perBattery,
              perBattery >= 4 ? 0.17 : 0.2
            );
            b.fireCooldown = (1.85 + Math.random() * 0.65) * cooldownScale;
          }
        }
      } else {
        this.bossCoreFireCd -= dt;
        if (this.bossCoreFireCd <= 0) {
          const coreBullets = Math.min(18, bossCount + timeEscalation);
          this.fireSpreadBullets(
            this.bossX,
            AIR_Y,
            this.bossZ,
            16.5 + timeEscalation * 0.4,
            coreBullets,
            coreBullets > 7 ? 0.15 : 0.22
          );
          this.bossCoreFireCd = Math.max(0.62, 1.55 * cooldownScale);
        }
      }
    }
  }

  private damageBossBattery(
    battery: FortressRig['batteries'][number],
    damage: number
  ): void {
    if (!battery.alive || !this.fortress) return;
    battery.hp -= damage;
    this.bossHp = Math.max(0, this.bossHp - damage);
    const hpRatio = Math.max(0, battery.hp / Math.max(1, battery.maxHp));
    battery.domeMat.emissiveIntensity = 0.45 + hpRatio * 1.15;
    const bx = this.bossX + battery.offset.x;
    const bz = this.bossZ + battery.offset.z;
    this.spawnParticles(bx, AIR_Y + 1.5, bz, 0x38bdf8, 5, 10);

    if (battery.hp <= 0) {
      battery.alive = false;
      battery.mesh.visible = false;
      this.sound.playExplosion('medium');
      this.shakeIntensity = Math.max(this.shakeIntensity, 0.45);
      this.spawnShockwave(bx, AIR_Y + 1.2, bz, 0x38bdf8, 5.5, 0.45);
      this.addScore(1000, bx, AIR_Y + 1.8, bz, 'bonus');

      // Check if all batteries destroyed -> expose central core!
      if (this.fortress.batteries.every((b) => !b.alive)) {
        this.bossCoreExposed = true;
        this.sound.playBonusChime();
        this.showAreaBanner('コア露出 — 中央を集中攻撃せよ！');
      }
    }
  }

  private damageBossCore(damage: number): void {
    if (!this.bossActive || !this.fortress) return;
    this.bossHp = Math.max(0, this.bossHp - damage);
    this.spawnParticles(this.bossX, AIR_Y + 2.0, this.bossZ, 0xfbbf24, 6, 12);

    if (this.bossHp <= 0) {
      this.defeatBoss();
    }
  }

  private defeatBoss(): void {
    const bx = this.bossX;
    const bz = this.bossZ;

    this.sound.playExplosion('large');
    this.shakeIntensity = 1.1;
    this.spawnShockwave(bx, AIR_Y + 1, bz, 0xfbbf24, 16, 0.8);
    this.spawnShockwave(bx, AIR_Y + 1, bz, 0xf43f5e, 11, 0.65);
    this.spawnParticles(bx, AIR_Y + 1.5, bz, 0xf97316, 36, 22);

    // Clear all enemy bullets on boss kill
    for (const eb of this.enemyBullets) {
      this.spawnParticles(eb.x, eb.y, eb.z, 0xfde047, 2, 8);
      this.scene.remove(eb.mesh);
    }
    this.enemyBullets = [];

    if (this.fortress) {
      this.scene.remove(this.fortress.group);
      this.fortress = null;
    }
    this.bossActive = false;
    this.bossShadow.visible = false;

    this.addScore(5000, bx, AIR_Y + 2, bz, 'bonus');
    this.bombs = Math.min(9, this.bombs + 1);
    this.pushPopup('BOMB +1', bx, AIR_Y + 4, bz, 'bomb');
    this.sound.playBonusChime();

    // Advance to next Area!
    this.area += 1;
    this.areaTimer = 0;
    this.missedRadarCount = 0;
    this.applyAreaAtmosphere(this.area);
    this.sound.startBgm('normal');
    const todLabel = TIME_OF_DAY_LABELS[this.timeOfDay];
    const showWeather = this.timeOfDay === 'morning' || this.timeOfDay === 'noon' || this.timeOfDay === 'afternoon';
    const stageLabel = showWeather ? `${todLabel}・${WEATHER_LABELS[this.weather]}` : todLabel;
    const cycleTag = isStageFullAuto(this.stageSelection) ? `S${this.seasonCycle} · ` : '';
    this.showAreaBanner(`AREA ${String(this.area).padStart(2, '0')}（${cycleTag}${stageLabel}）— 突破！次の宙域へ`);
    this.emitHud(true);
  }

  private fireEnemyBullet(x: number, y: number, z: number, speed: number): boolean {
    const angle = Math.atan2(this.playerZ - z, this.playerX - x);
    return this.spawnDirectedBullet(x, y, z, angle, speed);
  }

  private fireSpreadBullets(
    x: number,
    y: number,
    z: number,
    speed: number,
    count: number,
    spreadRad: number
  ): boolean {
    const n = Math.max(1, Math.round(count));
    const baseAngle = Math.atan2(this.playerZ - z, this.playerX - x);
    let spawnedAny = false;
    for (let k = 0; k < n; k++) {
      const ang = baseAngle + (k - (n - 1) / 2) * spreadRad;
      if (this.spawnDirectedBullet(x, y, z, ang, speed)) {
        spawnedAny = true;
      }
    }
    return spawnedAny;
  }

  private spawnDirectedBullet(x: number, y: number, z: number, angle: number, speed: number): boolean {
    if (this.enemyBullets.length >= 600) return false;
    const mesh = new THREE.Mesh(this.eBulletGeo, this.eBulletMat);
    const core = new THREE.Mesh(this.eBulletCoreGeo, this.eBulletCoreMat);
    mesh.add(core);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);

    const s = speed * this.diff.bulletSpeedMul;
    let vy = 0;
    if (y < AIR_Y - 0.05) {
      const dist = Math.max(4, Math.hypot(this.playerX - x, this.playerZ - z));
      const travelTime = dist / Math.max(1, s);
      vy = (AIR_Y - y) / travelTime;
    }

    this.enemyBullets.push({
      mesh,
      x,
      y,
      z,
      vx: Math.cos(angle) * s,
      vy,
      vz: Math.sin(angle) * s,
      radius: 0.31,
    });
    return true;
  }

  private updateEnemyBullets(dt: number): void {
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      if (!b) continue;
      b.x += b.vx * dt;
      b.z += b.vz * dt;
      if (b.y < AIR_Y) {
        b.y = Math.min(AIR_Y, b.y + b.vy * dt);
      }
      b.mesh.position.set(b.x, b.y, b.z);

      // Tighter, fairer player hitbox matching half-size enemy bullets (skipped during test flight)
      if (!this.testMode && this.respawnTimer <= 0 && this.invulnTimer <= 0) {
        const dx = b.x - this.playerX;
        const dz = b.z - this.playerZ;
        if (dx * dx + dz * dz < 0.72 * 0.72) {
          this.scene.remove(b.mesh);
          this.enemyBullets.splice(i, 1);
          this.damagePlayer();
          // damagePlayer() removes nearby bullets from this.enemyBullets; stop iterating.
          return;
        }
      }

      if (Math.abs(b.x) > 30 || b.z > 22 || b.z < -48) {
        this.scene.remove(b.mesh);
        this.enemyBullets.splice(i, 1);
      }
    }
  }

  private updateSmartBombWave(dt: number): void {
    if (!this.smartBombWave.active) return;

    const w = this.smartBombWave;
    w.elapsed += dt;
    const t = Math.min(1, w.elapsed / w.duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const radius = eased * 44;

    w.dome.scale.set(radius, radius * 0.45, radius);
    w.ring.scale.setScalar(Math.max(0.5, radius));
    const fade = (1 - t) * (1 - t);
    (w.dome.material as THREE.MeshBasicMaterial).opacity = fade * 0.28;
    (w.ring.material as THREE.MeshBasicMaterial).opacity = fade * 0.92;

    // Vaporize all enemy bullets caught in the shockwave
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      const dx = b.x - w.originX;
      const dz = b.z - w.originZ;
      if (dx * dx + dz * dz <= radius * radius) {
        this.spawnParticles(b.x, b.y, b.z, 0x7dd3fc, 3, 10);
        this.addScore(50, b.x, b.y, b.z, 'score');
        this.scene.remove(b.mesh);
        this.enemyBullets.splice(i, 1);
      }
    }

    // Destroy air enemies caught in wave
    for (let i = this.airEnemies.length - 1; i >= 0; i--) {
      const e = this.airEnemies[i];
      if (e.indestructible) continue;
      const dx = e.x - w.originX;
      const dz = e.z - w.originZ;
      if (dx * dx + dz * dz <= radius * radius) {
        this.destroyAirEnemy(i);
      }
    }

    // Destroy ground enemies caught in wave
    for (const g of this.groundEnemies) {
      if (!g.alive || g.kind === 'obelisk') continue;
      if (g.kind === 'buried' && !g.revealed) continue;
      const dx = g.x - w.originX;
      const dz = g.z - w.originZ;
      if (dx * dx + dz * dz <= radius * radius) {
        g.alive = false;
        this.groundDestroyed += 1;
        this.addScore(g.score, g.x, 1.5, g.z, 'score');
        this.spawnParticles(g.x, 1.0, g.z, 0x38bdf8, 10, 14);
        this.scene.remove(g.group);
      }
    }

    // Once wave sweeps boss, apply EMP burst damage once
    if (this.bossActive && this.fortress && w.clearedRadius < 1 && radius > 20) {
      w.clearedRadius = radius;
      if (!this.bossCoreExposed) {
        for (const b of this.fortress.batteries) {
          if (b.alive) this.damageBossBattery(b, 4);
        }
      } else {
        this.damageBossCore(6);
      }
    }

    if (t >= 1) {
      w.active = false;
      w.dome.visible = false;
      w.ring.visible = false;
    }
  }

  private destroyAirEnemy(index: number): void {
    const e = this.airEnemies[index];
    this.sound.playExplosion('small');
    this.spawnParticles(e.x, e.y, e.z, 0xfbbf24, 10, 14);
    this.spawnShockwave(e.x, e.y, e.z, 0xf97316, 3.2, 0.3);
    this.enemiesDestroyed += 1;
    this.addScore(e.score, e.x, e.y, e.z, 'score');
    this.scene.remove(e.group);
    this.airEnemies.splice(index, 1);
  }

  private damagePlayer(): void {
    if (this.testMode || this.phase !== 'playing' || this.invulnTimer > 0 || this.respawnTimer > 0) return;

    this.sound.playExplosion('large');
    this.spawnParticles(this.playerX, AIR_Y, this.playerZ, 0x38bdf8, 18, 18);
    this.spawnParticles(this.playerX, AIR_Y, this.playerZ, 0xf97316, 16, 16);
    this.spawnShockwave(this.playerX, AIR_Y, this.playerZ, 0xf43f5e, 6.5, 0.55);

    this.shakeIntensity = 0.9;
    this.damageFlashKey += 1;
    this.lives -= 1;

    // Clear nearby enemy bullets on hit so respawn is fair
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      if ((b.x - this.playerX) * (b.x - this.playerX) + (b.z - this.playerZ) * (b.z - this.playerZ) < 16 * 16) {
        this.scene.remove(b.mesh);
        this.enemyBullets.splice(i, 1);
      }
    }

    this.playerRig.group.visible = false;
    this.playerShadow.visible = false;

    if (this.lives <= 0) {
      this.lives = 0;
      this.gameOverReason = 'lives';
      this.phase = 'gameover';
      this.sound.stopBgm();
      this.recordScoreToTable();
    } else {
      this.respawnTimer = 1.45;
    }

    this.emitHud(true);
  }

  private addScore(basePoints: number, wx: number, wy: number, wz: number, tone: ScorePopup['tone']): void {
    const totalMul = this.activeScoreMultiplier * this.stageScoreMultiplier;
    const pts = Math.max(1, Math.round(basePoints * totalMul));
    this.score += pts;
    if (!this.testMode) {
      this.recordScoreToTable();
    }
    this.pushPopup(`+${pts.toLocaleString()}`, wx, wy, wz, tone);

    // Extra life (1UP) tracks base points so high multipliers do not grant infinite instant 1UPs
    if (!this.testMode) {
      this.rawScoreForLife += basePoints;
      if (this.rawScoreForLife >= this.nextExtraLifeScore) {
        this.nextExtraLifeScore += this.diff.extraLifeInterval;
        this.lives = Math.min(9, this.lives + 1);
        this.sound.playBonusChime();
        this.pushPopup('1UP!', this.playerX, AIR_Y + 2.2, this.playerZ, 'life');
      }
    }
  }

  private pushPopup(text: string, wx: number, wy: number, wz: number, tone: ScorePopup['tone']): void {
    if (this.popups.length > 10) return;
    _v2.set(wx, wy, wz).project(this.camera);
    const xPct = (_v2.x * 0.5 + 0.5) * 100;
    const yPct = (-_v2.y * 0.5 + 0.5) * 100;
    if (xPct < 4 || xPct > 96 || yPct < 6 || yPct > 92) return;

    const id = this.popupIdSeq++;
    this.popups.push({ id, text, xPct, yPct, tone });
    this.popupTimers.set(id, 0.85);
  }

  private updatePopups(dt: number): void {
    if (this.popups.length === 0) return;
    this.popups = this.popups.filter((p) => {
      const left = (this.popupTimers.get(p.id) || 0) - dt;
      if (left <= 0) {
        this.popupTimers.delete(p.id);
        return false;
      }
      this.popupTimers.set(p.id, left);
      return true;
    });
  }

  private showAreaBanner(text: string): void {
    this.areaBannerText = text;
    this.areaBannerTimer = 2.8;
  }

  private spawnParticles(x: number, y: number, z: number, colorHex: number, count: number, speed: number): void {
    let mat = this.particleMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.particleMats.set(colorHex, mat);
    }
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.75);
      const scale0 = 0.55 + Math.random() * 0.9;
      mesh.scale.setScalar(scale0);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: (Math.random() - 0.15) * spd * 0.65,
        vz: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        rotSpeed: 4 + Math.random() * 8,
        scale0,
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      const t = p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy -= 12 * dt;
      p.mesh.rotation.x += p.rotSpeed * dt;
      p.mesh.rotation.y += p.rotSpeed * dt;
      p.mesh.scale.setScalar(Math.max(0.01, p.scale0 * (1 - t)));

      if (t >= 1) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }
  }

  private spawnShockwave(x: number, y: number, z: number, colorHex: number, maxScale: number, maxLife: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(0.3);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, life: 0, maxLife, maxScale });
  }

  private updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const r = this.shockwaves[i];
      r.life += dt;
      const t = Math.min(1, r.life / r.maxLife);
      const eased = 1 - Math.pow(1 - t, 2);
      r.mesh.scale.setScalar(0.3 + eased * r.maxScale);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;

      if (t >= 1) {
        this.scene.remove(r.mesh);
        (r.mesh.material as THREE.MeshBasicMaterial).dispose();
        this.shockwaves.splice(i, 1);
      }
    }
  }

  private updateCamera(dt: number): void {
    const camTargetX = this.playerX * 0.28;
    const camTargetY = 33;
    const camTargetZ = 25;

    this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, camTargetX, 5.2, dt);
    this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, camTargetY, 5.2, dt);
    this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, camTargetZ, 5.2, dt);

    if (this.shakeIntensity > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity * 1.4;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.9;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 8, dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.cameraFovTarget = THREE.MathUtils.damp(this.cameraFovTarget, 46, 4, dt);
    if (Math.abs(this.camera.fov - this.cameraFovTarget) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.cameraFovTarget, 8, dt);
      this.camera.updateProjectionMatrix();
    }

    this.camera.lookAt(this.playerX * 0.14, 0, -9);
  }

  private isScoreRecordEligible(): boolean {
    if (this.testMode) return false;
    if (!isStageFullAuto(this.stageSelection)) return false;
    if (this.timeAttackEnabled) {
      return this.timeAttackMinutes === 3;
    }
    if (this.difficultyId === 'custom') {
      return sumCustomSettings(this.customSettings) > HARD_SETTINGS_SUM;
    }
    return true;
  }

  private recordScoreToTable(): void {
    if (!this.isScoreRecordEligible()) {
      return;
    }

    let changed = false;
    if (this.timeAttackEnabled) {
      const prev = this.highScores.timeattack3m;
      if (prev === null || this.score > prev) {
        this.highScores.timeattack3m = this.score;
        changed = true;
      }
      this.highScore = this.highScores.timeattack3m ?? this.score;
    } else {
      const key = this.difficultyId;
      const prev = this.highScores[key];
      if (prev === null || this.score > prev) {
        this.highScores[key] = this.score;
        changed = true;
      }
      this.highScore = this.highScores[key] ?? this.score;
    }

    if (changed) {
      this.saveHighScore();
    }
  }

  private saveHighScore(): void {
    const serialized = JSON.stringify(this.highScores);
    writeCookie(HIGH_SCORE_COOKIE_NAME, serialized, 365);
    try {
      window.localStorage.setItem(HIGH_SCORE_TABLE_KEY, serialized);
    } catch {
      // ignore storage errors
    }
  }

  private emitHud(force: boolean): void {
    void force;
    const totalMul = this.activeScoreMultiplier * this.stageScoreMultiplier;
    this.callbacks.onHudUpdate({
      phase: this.phase,
      difficulty: this.difficultyId,
      controlMode: this.controlMode,
      testMode: this.testMode,
      gamepadConnected: this.gamepadConnected,
      gamepadConfig: {
        deadzone: this.gamepadConfig.deadzone,
        mapping: { ...this.gamepadConfig.mapping },
        preferredGamepadId: this.gamepadConfig.preferredGamepadId,
        preferredGamepadIndex: this.gamepadConfig.preferredGamepadIndex,
      },
      gamepadLive: {
        ...this.gamepadLive,
        pressedButtons: [...this.gamepadLive.pressedButtons],
        devices: this.gamepadLive.devices.map((d) => ({
          ...d,
          pressedButtons: [...d.pressedButtons],
        })),
      },
      customSettings: { ...this.customSettings },
      customSettingsSum: sumCustomSettings(this.customSettings),
      stageSelection: { ...this.stageSelection },
      stageFullAuto: isStageFullAuto(this.stageSelection),
      timeAttackEnabled: this.timeAttackEnabled,
      timeAttackMinutes: this.timeAttackMinutes,
      timeRemaining: this.timeRemaining,
      gameOverReason: this.gameOverReason,
      scoreRecordEligible: this.isScoreRecordEligible(),
      scoreMultiplier: this.activeScoreMultiplier,
      stageMultiplier: this.stageScoreMultiplier,
      totalMultiplier: totalMul,
      score: this.score,
      highScore: this.highScore,
      previousHighScore: this.previousHighScoreAtStart,
      highScores: { ...this.highScores },
      lives: this.lives,
      bombs: this.bombs,
      area: this.area,
      seasonCycle: this.seasonCycle,
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      areaProgress: this.bossActive ? 1 : Math.min(1, this.areaTimer / this.areaDuration),
      radarActive: this.hasActiveRadar(),
      radarSquadMultiplier: this.getRadarSquadMultiplier(),
      bossEscalated: this.bossActive && this.bossPhaseTime >= 16,
      boss: {
        active: this.bossActive,
        name: `ANDOR CORE ${this.area}`,
        hp: this.bossHp,
        maxHp: this.bossMaxHp,
        coreExposed: this.bossCoreExposed,
      },
      muted: this.sound.isMuted(),
      rapidFire: this.rapidFire,
      enemiesDestroyed: this.enemiesDestroyed,
      groundDestroyed: this.groundDestroyed,
      targetLocked: this.targetLocked,
      bombFlashKey: this.bombFlashKey,
      damageFlashKey: this.damageFlashKey,
      areaBannerText: this.areaBannerText,
      popups: this.popups,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
    this.resizeObserver?.disconnect();
    this.sound.dispose();
    this.textures?.dispose();
    this.particleMats.forEach((m) => m.dispose());
    this.particleMats.clear();
    if (this.rainLines) {
      this.rainLines.geometry.dispose();
      (this.rainLines.material as THREE.Material).dispose();
    }
    if (this.snowPoints) {
      this.snowPoints.geometry.dispose();
      (this.snowPoints.material as THREE.Material).dispose();
    }
    this.renderer?.dispose();
  }
}
