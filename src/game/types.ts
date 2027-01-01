export type DifficultyId = 'easy' | 'normal' | 'hard' | 'custom';

export type PresetDifficultyId = 'easy' | 'normal' | 'hard';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export interface CustomDifficultySettings {
  enemySpawnRate: number;         // 敵機の出現数 (0.3 - 2.5)
  enemySpeed: number;             // 敵機の動き速さ (0.5 - 2.2)
  enemyBulletCount: number;       // 敵弾数 (1 - 5)
  tankSpawnRate: number;          // 戦車の台数 (0 - 2.5)
  tankSpeed: number;              // 戦車の動きの速さ (0.5 - 2.2)
  tankFireRate: number;           // 戦車の砲撃数 (0 - 2.5)
  turretSpawnRate: number;        // 砲台数 (0 - 2.5)
  turretFireRate: number;         // 砲台の砲撃数 (0 - 2.5)
  bossStrength: number;           // ボスの強度 (0.5 - 3.0)
  bossBulletCount: number;        // ボスの弾幕数 (1 - 12)
  buriedTurretSpawnRate: number;  // 地面に埋まっている砲台数 (0 - 2.5)
  buriedTurretBurstCount: number; // 出現した時の砲弾数 (1 - 6)
  blockSpawnRate: number;         // ブロックの出現数 (0 - 2.5)
  scrollSpeed: number;            // スクロールスピード (0.5 - 2.2)
}

export const PRESET_SETTINGS: Record<PresetDifficultyId, CustomDifficultySettings> = {
  easy: {
    enemySpawnRate: 0.75,
    enemySpeed: 0.8,
    enemyBulletCount: 1,
    tankSpawnRate: 0.7,
    tankSpeed: 0.75,
    tankFireRate: 0.6,
    turretSpawnRate: 0.75,
    turretFireRate: 0.6,
    bossStrength: 0.75,
    bossBulletCount: 3,
    buriedTurretSpawnRate: 0.6,
    buriedTurretBurstCount: 2,
    blockSpawnRate: 0.6,
    scrollSpeed: 0.85,
  },
  normal: {
    enemySpawnRate: 1.0,
    enemySpeed: 1.0,
    enemyBulletCount: 1,
    tankSpawnRate: 1.0,
    tankSpeed: 1.0,
    tankFireRate: 1.0,
    turretSpawnRate: 1.0,
    turretFireRate: 1.0,
    bossStrength: 1.0,
    bossBulletCount: 5,
    buriedTurretSpawnRate: 1.0,
    buriedTurretBurstCount: 3,
    blockSpawnRate: 1.0,
    scrollSpeed: 1.0,
  },
  hard: {
    enemySpawnRate: 1.35,
    enemySpeed: 1.25,
    enemyBulletCount: 3,
    tankSpawnRate: 1.3,
    tankSpeed: 1.3,
    tankFireRate: 1.4,
    turretSpawnRate: 1.35,
    turretFireRate: 1.4,
    bossStrength: 1.45,
    bossBulletCount: 8,
    buriedTurretSpawnRate: 1.35,
    buriedTurretBurstCount: 5,
    blockSpawnRate: 1.4,
    scrollSpeed: 1.2,
  },
};

export function sumCustomSettings(s: CustomDifficultySettings): number {
  const sum =
    s.enemySpawnRate +
    s.enemySpeed +
    s.enemyBulletCount +
    s.tankSpawnRate +
    s.tankSpeed +
    s.tankFireRate +
    s.turretSpawnRate +
    s.turretFireRate +
    s.bossStrength +
    s.bossBulletCount +
    s.buriedTurretSpawnRate +
    s.buriedTurretBurstCount +
    s.blockSpawnRate +
    s.scrollSpeed;
  return Math.round(sum * 100) / 100;
}

export const HARD_SETTINGS_SUM = sumCustomSettings(PRESET_SETTINGS.hard);

export function computeCustomScoreMultiplier(s: CustomDifficultySettings): number {
  // Sum all 14 setting values and divide by 10.
  return Math.round((sumCustomSettings(s) / 10) * 1000) / 1000;
}

export function formatScoreMultiplier(value: number): string {
  const rounded = Math.round(value * 1000) / 1000;
  return `×${rounded.toFixed(3).replace(/0$/, '')}`;
}

export interface DifficultyConfig {
  id: DifficultyId;
  labelEn: string;
  labelJa: string;
  subtitle: string;
  lives: number;
  bombs: number;
  scoreMultiplier: number;
  bulletSpeedMul: number;
  extraLifeInterval: number;
  settings: CustomDifficultySettings;
}

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  easy: {
    id: 'easy',
    labelEn: 'EASY',
    labelJa: '初級',
    subtitle: '残機 5 / ボム 4 / ゆったり',
    lives: 5,
    bombs: 4,
    scoreMultiplier: computeCustomScoreMultiplier(PRESET_SETTINGS.easy),
    bulletSpeedMul: 0.72,
    extraLifeInterval: 15000,
    settings: PRESET_SETTINGS.easy,
  },
  normal: {
    id: 'normal',
    labelEn: 'NORMAL',
    labelJa: '中級',
    subtitle: '残機 3 / ボム 3 / 標準',
    lives: 3,
    bombs: 3,
    scoreMultiplier: computeCustomScoreMultiplier(PRESET_SETTINGS.normal),
    bulletSpeedMul: 1.0,
    extraLifeInterval: 20000,
    settings: PRESET_SETTINGS.normal,
  },
  hard: {
    id: 'hard',
    labelEn: 'HARD',
    labelJa: '上級',
    subtitle: '残機 3 / ボム 2 / 高速弾幕',
    lives: 3,
    bombs: 2,
    scoreMultiplier: computeCustomScoreMultiplier(PRESET_SETTINGS.hard),
    bulletSpeedMul: 1.26,
    extraLifeInterval: 25000,
    settings: PRESET_SETTINGS.hard,
  },
  custom: {
    id: 'custom',
    labelEn: 'CUSTOM',
    labelJa: '詳細設定',
    subtitle: '14項目を自由に調整',
    lives: 3,
    bombs: 3,
    scoreMultiplier: computeCustomScoreMultiplier(PRESET_SETTINGS.normal),
    bulletSpeedMul: 1.0,
    extraLifeInterval: 20000,
    settings: PRESET_SETTINGS.normal,
  },
};

export interface ScorePopup {
  id: number;
  text: string;
  xPct: number;
  yPct: number;
  tone: 'score' | 'bonus' | 'life' | 'bomb' | 'lock';
}

export interface BossHudState {
  active: boolean;
  name: string;
  hp: number;
  maxHp: number;
  coreExposed: boolean;
}

export type ControlMode = 'keyboard' | 'gamepad';

export type GamepadAction = 'shot' | 'blaster' | 'bomb' | 'pause';

export interface GamepadButtonMapping {
  shot: number;
  blaster: number;
  bomb: number;
  pause: number;
}

export interface GamepadConfig {
  deadzone: number;
  mapping: GamepadButtonMapping;
  preferredGamepadId: string | null;
  preferredGamepadIndex: number | null;
}

export const DEFAULT_GAMEPAD_CONFIG: GamepadConfig = {
  deadzone: 0.18,
  mapping: {
    shot: 0,    // A / Cross
    blaster: 2, // X / Square
    bomb: 5,    // RB / R1
    pause: 9,   // Start / Options
  },
  preferredGamepadId: null,
  preferredGamepadIndex: null,
};

export interface GamepadDeviceInfo {
  index: number;
  id: string;
  mapping: string;
  isStandard: boolean;
  likelyNonGamepad: boolean;
  axesCount: number;
  buttonsCount: number;
  pressedButtons: number[];
  axisActivity: boolean;
}

export interface GamepadLiveState {
  connected: boolean;
  name: string;
  activeIndex: number | null;
  usingFallback: boolean;
  preferredMissing: boolean;
  detectingGamepad: boolean;
  axisX: number;
  axisY: number;
  dpadX: number;
  dpadY: number;
  pressedButtons: number[];
  devices: GamepadDeviceInfo[];
}

export type TimeOfDayId = 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night';

export const TIME_OF_DAY_ORDER: TimeOfDayId[] = ['morning', 'noon', 'afternoon', 'dusk', 'night'];

export const TIME_OF_DAY_LABELS: Record<TimeOfDayId, string> = {
  morning: '朝',
  noon: '昼',
  afternoon: '午後',
  dusk: '夕方',
  night: '夜',
};

export type WeatherId = 'clear' | 'rain' | 'snow';

export const WEATHER_ORDER: WeatherId[] = ['clear', 'rain', 'snow'];

export const WEATHER_LABELS: Record<WeatherId, string> = {
  clear: '晴れ',
  rain: '雨',
  snow: '雪',
};

export type StagePoolKey = 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'rain' | 'snow';

export interface StageSelection {
  morning: boolean;
  noon: boolean;
  afternoon: boolean;
  dusk: boolean;
  night: boolean;
  rain: boolean;
  snow: boolean;
}

export const STAGE_POOL_ORDER: StagePoolKey[] = [
  'morning',
  'noon',
  'afternoon',
  'dusk',
  'night',
  'rain',
  'snow',
];

export const STAGE_POOL_LABELS: Record<StagePoolKey, string> = {
  morning: '朝',
  noon: '昼',
  afternoon: '午後',
  dusk: '夕方',
  night: '夜',
  rain: '雨',
  snow: '雪',
};

export const STAGE_POOL_MULTIPLIER_LABEL: Record<StagePoolKey, string> = {
  morning: '×1.0',
  noon: '×1.0',
  afternoon: '×1.0',
  dusk: '×1.2',
  night: '×1.5',
  rain: '×1.0',
  snow: '×2.0',
};

export const DEFAULT_STAGE_SELECTION: StageSelection = {
  morning: true,
  noon: true,
  afternoon: true,
  dusk: true,
  night: true,
  rain: true,
  snow: true,
};

export function isStageFullAuto(sel: StageSelection): boolean {
  const vals = STAGE_POOL_ORDER.map((k) => sel[k]);
  return vals.every(Boolean) || vals.every((v) => !v);
}

export function getStageScoreMultiplier(timeOfDay: TimeOfDayId, weather: WeatherId): number {
  if (timeOfDay === 'dusk') return 1.2;
  if (timeOfDay === 'night') return 1.5;
  if (weather === 'snow') return 2.0;
  return 1.0; // morning / noon / afternoon with clear or rain
}

export interface SeasonProgress {
  cycle: number;
  timeOfDay: TimeOfDayId;
  allowRain: boolean;
  allowSnow: boolean;
  snowChance: number; // probability of snow on day stages (morning/noon/afternoon)
}

export function getSeasonProgress(difficulty: DifficultyId, areaNum: number): SeasonProgress {
  const safeArea = Math.max(1, Math.floor(areaNum));
  let remaining = safeArea - 1;
  let cycle = 1;

  while (true) {
    let times: TimeOfDayId[] = TIME_OF_DAY_ORDER;
    let allowRain = true;
    let allowSnow = true;
    let snowChance = 1 / 3;

    if (difficulty === 'easy') {
      if (cycle === 1) {
        times = ['morning', 'noon', 'afternoon'];
        allowRain = false;
        allowSnow = false;
        snowChance = 0;
      } else if (cycle === 2) {
        times = ['morning', 'noon', 'afternoon'];
        allowRain = true;
        allowSnow = false;
        snowChance = 0;
      } else if (cycle === 3) {
        times = ['morning', 'noon', 'afternoon', 'dusk'];
        allowRain = true;
        allowSnow = false;
        snowChance = 0;
      } else if (cycle === 4) {
        times = TIME_OF_DAY_ORDER;
        allowRain = true;
        allowSnow = false;
        snowChance = 0;
      }
    } else if (difficulty === 'normal') {
      if (cycle === 1) {
        times = ['morning', 'noon', 'afternoon', 'dusk'];
        allowRain = true;
        allowSnow = false;
        snowChance = 0;
      } else if (cycle === 2) {
        times = TIME_OF_DAY_ORDER;
        allowRain = true;
        allowSnow = false;
        snowChance = 0;
      }
    } else if (difficulty === 'hard') {
      times = TIME_OF_DAY_ORDER;
      allowRain = true;
      if (cycle === 1) {
        allowSnow = false;
        snowChance = 0;
      } else {
        allowSnow = true;
        // Cycle 2: 1/6, linearly rising to 1/3 at cycle 5+
        const t = Math.min(1, (cycle - 2) / 3);
        snowChance = 1 / 6 + (1 / 3 - 1 / 6) * t;
      }
    }

    if (remaining < times.length) {
      return {
        cycle,
        timeOfDay: times[remaining],
        allowRain,
        allowSnow,
        snowChance,
      };
    }
    remaining -= times.length;
    cycle += 1;
  }
}

export interface HighScoreTable {
  easy: number | null;
  normal: number | null;
  hard: number | null;
  custom: number | null;
  timeattack3m: number | null; // Recorded only when Time Attack duration is 3 minutes
}

export const EMPTY_HIGH_SCORE_TABLE: HighScoreTable = {
  easy: null,
  normal: null,
  hard: null,
  custom: null,
  timeattack3m: null,
};

export type GameOverReason = 'lives' | 'timeup';

export interface GameHudSnapshot {
  phase: GamePhase;
  difficulty: DifficultyId;
  controlMode: ControlMode;
  testMode: boolean;
  gamepadConnected: boolean;
  gamepadConfig: GamepadConfig;
  gamepadLive: GamepadLiveState;
  customSettings: CustomDifficultySettings;
  customSettingsSum: number;
  stageSelection: StageSelection;
  stageFullAuto: boolean;
  timeAttackEnabled: boolean;
  timeAttackMinutes: number;
  timeRemaining: number; // seconds left when Time Attack is active
  gameOverReason: GameOverReason;
  scoreRecordEligible: boolean;
  scoreMultiplier: number; // settings sum / 10 multiplier
  stageMultiplier: number; // current stage multiplier (1.0 / 1.2 / 1.5 / 2.0)
  totalMultiplier: number; // scoreMultiplier * stageMultiplier
  score: number;
  highScore: number;
  previousHighScore: number | null;
  highScores: HighScoreTable;
  lives: number;
  bombs: number;
  area: number;
  seasonCycle: number;
  timeOfDay: TimeOfDayId;
  weather: WeatherId;
  areaProgress: number; // 0..1 until boss
  radarActive: boolean;
  radarSquadMultiplier: number;
  bossEscalated: boolean;
  boss: BossHudState;
  muted: boolean;
  rapidFire: boolean;
  enemiesDestroyed: number;
  groundDestroyed: number;
  targetLocked: boolean;
  bombFlashKey: number;
  damageFlashKey: number;
  areaBannerText: string | null;
  popups: ScorePopup[];
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: GameHudSnapshot) => void;
  onWebglError?: (message: string) => void;
  onScoreRecord?: (record: { mode: keyof HighScoreTable; score: number }) => void;
}
