import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Clock, CloudSun, Gamepad2, Keyboard, Minus, Pause, Play, Plus, Radio, RefreshCw, RotateCcw, Settings2, Shield, ShieldCheck, SlidersHorizontal, Trophy, Volume2, VolumeX, X, Zap } from 'lucide-react';
import { XeviousEngine } from './game/engine';
import { GamepadMenuScope, useGamepadMenu } from './hooks/useGamepadMenu';
import {
  fetchAllModeScores,
  LeaderboardEntry,
  LeaderboardMode,
  readPlayerName,
  saveScore,
  writePlayerName,
} from './services/leaderboard';
import {
  CustomDifficultySettings,
  DEFAULT_GAMEPAD_CONFIG,
  DEFAULT_STAGE_SELECTION,
  DIFFICULTIES,
  DifficultyId,
  EMPTY_HIGH_SCORE_TABLE,
  formatScoreMultiplier,
  GameHudSnapshot,
  GamepadAction,
  HARD_SETTINGS_SUM,
  HighScoreTable,
  PRESET_SETTINGS,
  PresetDifficultyId,
  STAGE_POOL_LABELS,
  STAGE_POOL_MULTIPLIER_LABEL,
  STAGE_POOL_ORDER,
  StagePoolKey,
  sumCustomSettings,
  TIME_OF_DAY_LABELS,
  WEATHER_LABELS,
} from './game/types';

const INITIAL_HUD: GameHudSnapshot = {
  phase: 'title',
  difficulty: 'normal',
  controlMode: 'keyboard',
  testMode: false,
  gamepadConnected: false,
  gamepadConfig: {
    deadzone: DEFAULT_GAMEPAD_CONFIG.deadzone,
    mapping: { ...DEFAULT_GAMEPAD_CONFIG.mapping },
    preferredGamepadId: null,
    preferredGamepadIndex: null,
  },
  gamepadLive: {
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
  },
  customSettings: PRESET_SETTINGS.normal,
  customSettingsSum: sumCustomSettings(PRESET_SETTINGS.normal),
  stageSelection: { ...DEFAULT_STAGE_SELECTION },
  stageFullAuto: true,
  timeAttackEnabled: false,
  timeAttackMinutes: 3,
  timeRemaining: 180,
  gameOverReason: 'lives',
  scoreRecordEligible: true,
  scoreMultiplier: DIFFICULTIES.normal.scoreMultiplier,
  stageMultiplier: 1.0,
  totalMultiplier: DIFFICULTIES.normal.scoreMultiplier,
  score: 0,
  highScore: 0,
  previousHighScore: null,
  highScores: { ...EMPTY_HIGH_SCORE_TABLE },
  lives: 3,
  bombs: 3,
  area: 1,
  seasonCycle: 1,
  timeOfDay: 'morning',
  weather: 'clear',
  areaProgress: 0,
  radarActive: false,
  radarSquadMultiplier: 1,
  boss: { active: false, name: '', hp: 0, maxHp: 1, coreExposed: false },
  bossEscalated: false,
  muted: false,
  rapidFire: false,
  enemiesDestroyed: 0,
  groundDestroyed: 0,
  targetLocked: false,
  bombFlashKey: 0,
  damageFlashKey: 0,
  areaBannerText: null,
  popups: [],
};

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const SCORE_TABLE_SLOTS: Array<{
  key: keyof HighScoreTable;
  label: string;
  shortLabel: string;
  accent: string;
  barClass: string;
  condition: string;
}> = [
  { key: 'easy', label: 'EASY', shortLabel: 'EASY', accent: 'text-emerald-300', barClass: 'bg-emerald-400', condition: 'フルオート・通常プレイ' },
  { key: 'normal', label: 'NORMAL', shortLabel: 'NORMAL', accent: 'text-amber-300', barClass: 'bg-amber-400', condition: 'フルオート・通常プレイ' },
  { key: 'hard', label: 'HARD', shortLabel: 'HARD', accent: 'text-rose-300', barClass: 'bg-rose-400', condition: 'フルオート・通常プレイ' },
  { key: 'custom', label: 'CUSTOM', shortLabel: 'CUSTOM', accent: 'text-sky-300', barClass: 'bg-sky-400', condition: `フルオート・HARD合計値（${HARD_SETTINGS_SUM.toFixed(2)}）超` },
  { key: 'timeattack3m', label: 'TIME ATTACK (3分)', shortLabel: 'TA 3分', accent: 'text-violet-300', barClass: 'bg-violet-400', condition: 'フルオート・3分設定時' },
];

function getStageMultiplierBadgeClass(key: StagePoolKey): string {
  if (key === 'snow') return 'border-sky-300/60 bg-sky-500/20 text-sky-100';
  if (key === 'night') return 'border-indigo-400/60 bg-indigo-500/20 text-indigo-200';
  if (key === 'dusk') return 'border-orange-400/60 bg-orange-500/20 text-orange-200';
  return 'border-white/20 bg-slate-800/80 text-slate-300';
}

const GAMEPAD_ACTIONS: Array<{ key: GamepadAction; label: string }> = [
  { key: 'shot', label: '対空ショット' },
  { key: 'blaster', label: '対地ブラスター' },
  { key: 'bomb', label: 'ボム（弾消し回避）' },
  { key: 'pause', label: '一時停止 / 開始' },
];

function formatGamepadButton(index: number): string {
  switch (index) {
    case 0: return 'B0 (A / ×)';
    case 1: return 'B1 (B / ○)';
    case 2: return 'B2 (X / □)';
    case 3: return 'B3 (Y / △)';
    case 4: return 'B4 (LB / L1)';
    case 5: return 'B5 (RB / R1)';
    case 6: return 'B6 (LT / L2)';
    case 7: return 'B7 (RT / R2)';
    case 8: return 'B8 (Back)';
    case 9: return 'B9 (Start)';
    case 10: return 'B10 (L3)';
    case 11: return 'B11 (R3)';
    case 12: return 'B12 (↑)';
    case 13: return 'B13 (↓)';
    case 14: return 'B14 (←)';
    case 15: return 'B15 (→)';
    default: return `B${index}`;
  }
}

function formatGamepadButtonShort(index: number): string {
  switch (index) {
    case 0: return 'A / ×';
    case 1: return 'B / ○';
    case 2: return 'X / □';
    case 3: return 'Y / △';
    case 4: return 'LB / L1';
    case 5: return 'RB / R1';
    case 6: return 'LT / L2';
    case 7: return 'RT / R2';
    case 8: return 'Back';
    case 9: return 'Start';
    default: return `B${index}`;
  }
}

const DIFFICULTY_ORDER: DifficultyId[] = ['easy', 'normal', 'hard', 'custom'];

interface SliderDef {
  key: keyof CustomDifficultySettings;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: 'mul' | 'count';
}

const SETTING_GROUPS: Array<{ title: string; items: SliderDef[] }> = [
  {
    title: '空中敵（敵機）',
    items: [
      { key: 'enemySpawnRate', label: '敵機の出現数', min: 0.3, max: 10.0, step: 0.1, unit: 'mul' },
      { key: 'enemySpeed', label: '敵機の動き速さ', min: 0.5, max: 2.2, step: 0.1, unit: 'mul' },
      { key: 'enemyBulletCount', label: '敵弾数', min: 1, max: 5, step: 1, unit: 'count' },
    ],
  },
  {
    title: '戦車',
    items: [
      { key: 'tankSpawnRate', label: '戦車の台数', min: 0, max: 10.0, step: 0.1, unit: 'mul' },
      { key: 'tankSpeed', label: '戦車の動きの速さ', min: 0.5, max: 2.2, step: 0.1, unit: 'mul' },
      { key: 'tankFireRate', label: '戦車の砲撃数', min: 0, max: 2.5, step: 0.1, unit: 'mul' },
    ],
  },
  {
    title: '地上砲台',
    items: [
      { key: 'turretSpawnRate', label: '砲台数', min: 0, max: 10.0, step: 0.1, unit: 'mul' },
      { key: 'turretFireRate', label: '砲台の砲撃数', min: 0, max: 2.5, step: 0.1, unit: 'mul' },
    ],
  },
  {
    title: 'ボス（浮遊要塞）',
    items: [
      { key: 'bossStrength', label: 'ボスの強度', min: 0.5, max: 3.0, step: 0.1, unit: 'mul' },
      { key: 'bossBulletCount', label: 'ボスの弾幕数', min: 1, max: 12, step: 1, unit: 'count' },
    ],
  },
  {
    title: '地中砲台・ブロック・速度',
    items: [
      { key: 'buriedTurretSpawnRate', label: '地面に埋まっている砲台数', min: 0, max: 10.0, step: 0.1, unit: 'mul' },
      { key: 'buriedTurretBurstCount', label: '出現時の砲弾数', min: 1, max: 6, step: 1, unit: 'count' },
      { key: 'blockSpawnRate', label: 'ブロックの出現数', min: 0, max: 10.0, step: 0.1, unit: 'mul' },
      { key: 'scrollSpeed', label: 'スクロールスピード', min: 0.5, max: 2.2, step: 0.1, unit: 'mul' },
    ],
  },
];

const SLIDER_DEF_MAP: Record<string, SliderDef> = {};
for (const group of SETTING_GROUPS) {
  for (const item of group.items) {
    SLIDER_DEF_MAP[item.key] = item;
  }
}

function formatSettingValue(value: number, unit: 'mul' | 'count'): string {
  if (unit === 'count') return `${Math.round(value)}発`;
  if (value === 0) return 'なし';
  return `×${value.toFixed(1)}`;
}

function FighterIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 2L14.6 10.2L22 15.8L21.2 18L14.4 15.5L13.5 19.6L15.8 21.3L15.2 22.5L12 21.2L8.8 22.5L8.2 21.3L10.5 19.6L9.6 15.5L2.8 18L2 15.8L9.4 10.2L12 2Z" />
    </svg>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<XeviousEngine | null>(null);
  const [hud, setHud] = useState<GameHudSnapshot>(INITIAL_HUD);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showGamepadModal, setShowGamepadModal] = useState(false);
  const [showStageModal, setShowStageModal] = useState(false);
  const [showScoreboardModal, setShowScoreboardModal] = useState(false);
  const [rebindingAction, setRebindingAction] = useState<GamepadAction | null>(null);
  const rebindWaitReleaseRef = useRef(false);
  const [leaderboardEntries, setLeaderboardEntries] = useState<Partial<Record<LeaderboardMode, LeaderboardEntry[]>>>({});
  const [leaderboardSource, setLeaderboardSource] = useState<'loading' | 'api' | 'partial' | 'local'>('loading');
  const [refreshingScores, setRefreshingScores] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'not_in_top_5' | 'not_saved' | 'local'>('idle');
  const [playerName, setPlayerName] = useState<string>(() => readPlayerName());
  const playerNameRef = useRef(playerName);
  const mountedRef = useRef(true);

  useEffect(() => {
    playerNameRef.current = playerName;
  }, [playerName]);

  const refreshLeaderboard = useCallback(async () => {
    setRefreshingScores(true);
    const result = await fetchAllModeScores(10);
    if (!mountedRef.current) return;
    setLeaderboardEntries(result.entriesByMode);
    setLeaderboardSource(result.source);
    engineRef.current?.applyRemoteHighScores(result.highScores);
    setRefreshingScores(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!mountRef.current) return;
    const engine = new XeviousEngine(mountRef.current, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onWebglError: (msg) => setWebglError(msg),
      onScoreRecord: ({ mode, score }) => {
        setSaveStatus('saving');
        void saveScore({
          mode,
          score,
          playerName: playerNameRef.current,
        })
          .then(async (result) => {
            if (!mountedRef.current) return;
            if (result.ok && result.saved) {
              setSaveStatus('saved');
              await refreshLeaderboard();
            } else if (result.ok && result.reason === 'not_in_top_5') {
              setSaveStatus('not_in_top_5');
            } else if (result.ok) {
              setSaveStatus('not_saved');
            } else {
              setSaveStatus('local');
              await refreshLeaderboard();
            }
          })
          .catch(async () => {
            if (!mountedRef.current) return;
            setSaveStatus('local');
            await refreshLeaderboard();
          });
      },
    });
    engineRef.current = engine;
    void refreshLeaderboard();
    return () => {
      mountedRef.current = false;
      engine.dispose();
      engineRef.current = null;
    };
  }, [refreshLeaderboard]);

  useEffect(() => {
    if (showScoreboardModal) {
      void refreshLeaderboard();
    }
  }, [showScoreboardModal, refreshLeaderboard]);

  useEffect(() => {
    if (hud.phase === 'playing') {
      setSaveStatus('idle');
    }
  }, [hud.phase]);

  useEffect(() => {
    engineRef.current?.setGamepadSettingsOpen(showGamepadModal);
    if (!showGamepadModal) {
      setRebindingAction(null);
      rebindWaitReleaseRef.current = false;
    }
  }, [showGamepadModal]);

  useEffect(() => {
    engineRef.current?.setMenuModalOpen(showSettingsModal || showStageModal || showScoreboardModal);
  }, [showSettingsModal, showStageModal, showScoreboardModal]);

  useEffect(() => {
    if (!showGamepadModal || !rebindingAction || hud.gamepadLive.detectingGamepad) return;
    const pressed = hud.gamepadLive.pressedButtons;
    if (rebindWaitReleaseRef.current) {
      if (pressed.length === 0) {
        rebindWaitReleaseRef.current = false;
      }
      return;
    }
    if (pressed.length > 0) {
      engineRef.current?.setGamepadButtonBinding(rebindingAction, pressed[0]);
      setRebindingAction(null);
    }
  }, [showGamepadModal, rebindingAction, hud.gamepadLive.detectingGamepad, hud.gamepadLive.pressedButtons]);

  const gpMenuScope: GamepadMenuScope = showGamepadModal
    ? null
    : hud.phase === 'title'
    ? showScoreboardModal
      ? 'scoreboard'
      : showStageModal
      ? 'stage'
      : showSettingsModal
      ? 'settings'
      : 'title'
    : hud.phase === 'paused'
    ? 'pause'
    : hud.phase === 'gameover'
    ? 'gameover'
    : null;

  useGamepadMenu({
    activeScope: gpMenuScope,
    gamepadConnected: hud.gamepadConnected,
    activeGamepadIndex: hud.gamepadLive.activeIndex,
    deadzone: hud.gamepadConfig.deadzone,
    onNavigate: () => engineRef.current?.playMenuNavSound(),
    onItemButton: (itemId, kind, btn, el) => {
      const eng = engineRef.current;
      if (!eng) return;

      if (kind === 'toggle') {
        const turnOn = btn === 'a';
        if (itemId === 'sound-toggle') {
          eng.setSoundMuted(!turnOn);
        } else if (itemId === 'rapid-toggle') {
          eng.setRapidFire(turnOn);
        } else if (itemId === 'ta-toggle' || itemId === 'settings-ta-toggle') {
          eng.setTimeAttackConfig(turnOn);
        } else if (itemId.startsWith('stage-')) {
          const key = itemId.slice(6) as StagePoolKey;
          eng.setStageSelectionKey(key, turnOn);
        }
        return;
      }

      if (kind === 'stepper') {
        const delta = btn === 'a' ? 1 : -1;
        const nextMin = Math.max(1, Math.min(15, hud.timeAttackMinutes + delta));
        eng.setTimeAttackConfig(true, nextMin);
        return;
      }

      if (kind === 'range' && itemId.startsWith('slider-')) {
        const key = itemId.slice(7) as keyof CustomDifficultySettings;
        const def = SLIDER_DEF_MAP[key];
        if (!def) return;
        const cur = hud.customSettings[key];
        const delta = btn === 'a' ? def.step : -def.step;
        const raw = cur + delta;
        const snapped = Math.round(raw / def.step) * def.step;
        const clamped = Math.max(def.min, Math.min(def.max, Number(snapped.toFixed(2))));
        if (clamped !== cur) {
          eng.updateCustomSettings({ [key]: clamped });
        }
        return;
      }

      if (btn === 'a') {
        el.click();
      }
    },
    onBack: () => {
      if (showScoreboardModal) {
        engineRef.current?.playMenuNavSound();
        setShowScoreboardModal(false);
      } else if (showStageModal) {
        engineRef.current?.playMenuNavSound();
        setShowStageModal(false);
      } else if (showSettingsModal) {
        engineRef.current?.playMenuNavSound();
        setShowSettingsModal(false);
      } else if (hud.phase === 'paused') {
        engineRef.current?.togglePause();
      } else if (hud.phase === 'gameover') {
        engineRef.current?.returnToTitle();
      }
    },
  });

  const currentDiff = DIFFICULTIES[hud.difficulty];
  const bossPct = hud.boss.maxHp > 0 ? Math.max(0, Math.min(100, (hud.boss.hp / hud.boss.maxHp) * 100)) : 0;
  const gpMap = hud.gamepadConfig.mapping;
  const stickMag = Math.hypot(hud.gamepadLive.axisX, hud.gamepadLive.axisY);
  const stickOutsideDz = stickMag > hud.gamepadConfig.deadzone;
  const selectedStageCount = STAGE_POOL_ORDER.filter((k) => hud.stageSelection[k]).length;
  const stageBadgeText = hud.stageFullAuto
    ? 'フルオート'
    : `${STAGE_POOL_ORDER.filter((k) => hud.stageSelection[k]).map((k) => STAGE_POOL_LABELS[k]).join('・')}`;
  const isTimeCritical = hud.timeAttackEnabled && !hud.testMode && hud.timeRemaining <= 10;
  const isTimeWarning = hud.timeAttackEnabled && !hud.testMode && hud.timeRemaining > 10 && hud.timeRemaining <= 30;
  const activeScoreSlotKey: keyof HighScoreTable | null = hud.timeAttackEnabled
    ? hud.timeAttackMinutes === 3
      ? 'timeattack3m'
      : null
    : hud.difficulty;
  const customOverHard = hud.customSettingsSum > HARD_SETTINGS_SUM;
  const ineligibleReason = hud.testMode
    ? 'テスト飛行'
    : !hud.stageFullAuto
    ? 'ステージ選択中'
    : hud.timeAttackEnabled && hud.timeAttackMinutes !== 3
    ? 'TA記録外'
    : !hud.timeAttackEnabled && hud.difficulty === 'custom' && !customOverHard
    ? 'HARD超過必要'
    : null;
  const maxRecordedScore = Math.max(
    1,
    ...SCORE_TABLE_SLOTS.map((slot) => hud.highScores[slot.key] ?? 0)
  );
  const currentSlotBest = activeScoreSlotKey ? hud.highScores[activeScoreSlotKey] : null;
  const compareBase = hud.scoreRecordEligible ? hud.previousHighScore : currentSlotBest;
  const compareDiff = compareBase !== null ? hud.score - compareBase : null;
  const compareMaxBar = Math.max(1, hud.score, compareBase ?? 0);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b1622] text-slate-100">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Fallback if WebGL is unavailable */}
      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-6">
          <div className="max-w-md border border-slate-700 bg-slate-900 p-6 text-center">
            <h2 className="font-display text-xl font-bold text-white">3D表示を利用できません</h2>
            <p className="mt-2 text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {/* Fullscreen EMP smart-bomb & damage flashes */}
      {hud.bombFlashKey > 0 && (
        <div
          key={`bomb-${hud.bombFlashKey}`}
          className="bomb-flash pointer-events-none fixed inset-0 z-20 bg-sky-300/70"
        />
      )}
      {hud.damageFlashKey > 0 && (
        <div
          key={`dmg-${hud.damageFlashKey}`}
          className="bomb-flash pointer-events-none fixed inset-0 z-20 bg-rose-500/60"
        />
      )}

      {/* Floating 3D-projected score popups */}
      {hud.phase === 'playing' && (
        <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
          {hud.popups.map((p) => (
            <div
              key={p.id}
              className={`popup-float absolute font-mono font-bold tracking-wide drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] ${
                p.tone === 'life'
                  ? 'text-lg text-emerald-300'
                  : p.tone === 'bomb'
                  ? 'text-base text-sky-300'
                  : p.tone === 'bonus'
                  ? 'text-base text-amber-300'
                  : 'text-sm text-white'
              }`}
              style={{ left: `${p.xPct}%`, top: `${p.yPct}%` }}
            >
              {p.text}
            </div>
          ))}
        </div>
      )}

      {/* Active Gameplay Top HUD */}
      {hud.phase !== 'title' && (
        <header className="pointer-events-none fixed inset-x-0 top-0 z-30 px-5 pt-4">
          <div className="mx-auto flex max-w-[1380px] items-start justify-between gap-6">
            {/* Score block */}
            <div className="flex items-baseline gap-5 border border-white/15 bg-slate-950/70 px-4 py-2">
              <div>
                <div className="flex items-center gap-2 text-[11px] font-medium tracking-wider text-slate-300">
                  <span>SCORE</span>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-sky-300">
                    {formatScoreMultiplier(hud.totalMultiplier)}
                    {hud.stageMultiplier !== 1 ? ` (舞台×${hud.stageMultiplier.toFixed(1)})` : ''}
                  </span>
                </div>
                <div className="font-mono text-2xl font-bold leading-tight tabular-nums text-white">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="border-l border-white/15 pl-4">
                <div className="text-[11px] font-medium tracking-wider text-slate-300">
                  {hud.scoreRecordEligible ? 'HIGH' : (ineligibleReason ?? '記録対象外')}
                </div>
                <div className="font-mono text-lg font-bold leading-tight tabular-nums text-amber-300">
                  {hud.scoreRecordEligible ? hud.highScore.toLocaleString() : '---'}
                </div>
              </div>
            </div>

            {/* Area / Boss progress bar + Time Attack Countdown */}
            <div className="hidden min-w-[270px] flex-1 max-w-md flex-col items-center border border-white/15 bg-slate-950/70 px-4 py-2 md:flex">
              {hud.timeAttackEnabled && !hud.testMode && (
                <div className="mb-1 flex w-full items-center justify-between border-b border-white/10 pb-1 text-xs">
                  <span className="flex items-center gap-1 font-medium tracking-wider text-violet-300">
                    <Clock className="h-3.5 w-3.5" />
                    TIME ATTACK ({hud.timeAttackMinutes}分)
                  </span>
                  <span
                    className={`font-mono text-base font-bold leading-none tabular-nums ${
                      isTimeCritical
                        ? 'text-rose-400'
                        : isTimeWarning
                        ? 'text-amber-300'
                        : 'text-white'
                    }`}
                  >
                    {formatCountdown(hud.timeRemaining)}
                  </span>
                </div>
              )}
              {hud.boss.active ? (
                <>
                  <div className="flex w-full items-center justify-between gap-2 text-xs font-medium tracking-wider">
                    <span className="font-display font-semibold text-rose-300">{hud.boss.name}</span>
                    <div className="flex items-center gap-1.5">
                      {hud.bossEscalated && (
                        <span className="border border-rose-400/60 bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-200 whitespace-nowrap">
                          弾幕強化中
                        </span>
                      )}
                      <span className="text-amber-300 whitespace-nowrap">
                        {hud.boss.coreExposed ? 'コア露出中' : '砲台を破壊'}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden bg-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-rose-500 via-amber-400 to-yellow-300 transition-[width] duration-100"
                      style={{ width: `${bossPct}%` }}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="flex w-full items-center justify-between gap-2 text-xs text-slate-200">
                    <span className="font-display font-semibold tracking-wider">
                      AREA {String(hud.area).padStart(2, '0')}
                      {hud.stageFullAuto ? ` · S${hud.seasonCycle}` : ''} · {TIME_OF_DAY_LABELS[hud.timeOfDay]}
                      {(hud.timeOfDay === 'morning' || hud.timeOfDay === 'noon' || hud.timeOfDay === 'afternoon')
                        ? `・${WEATHER_LABELS[hud.weather]}`
                        : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {hud.radarActive && (
                        <span className="border border-amber-400/60 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 whitespace-nowrap">
                          レーダー稼働
                        </span>
                      )}
                      {hud.radarSquadMultiplier > 1 && (
                        <span className="border border-rose-400/60 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-rose-200 whitespace-nowrap">
                          飛行隊×{hud.radarSquadMultiplier.toFixed(1)}
                        </span>
                      )}
                      <span className="text-slate-300 whitespace-nowrap">
                        {currentDiff.labelEn} · {Math.round(hud.areaProgress * 100)}%
                      </span>
                    </div>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-slate-800">
                    <div
                      className="h-full bg-sky-400 transition-[width] duration-150"
                      style={{ width: `${hud.areaProgress * 100}%` }}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Lives, Bombs & Utility buttons */}
            <div className="pointer-events-auto flex items-center gap-4 border border-white/15 bg-slate-950/70 px-4 py-2">
              <div className="flex flex-col items-end">
                <div className="flex items-center gap-1 text-sky-300" aria-label={`残機 ${hud.lives}`}>
                  <span className="mr-1 text-[11px] font-medium tracking-wider text-slate-300">残機</span>
                  {Array.from({ length: Math.min(hud.lives, 6) }).map((_, i) => (
                    <FighterIcon key={i} className="h-4 w-4 text-white" />
                  ))}
                  {hud.lives > 6 && (
                    <span className="font-mono text-xs font-bold text-white">+{hud.lives - 6}</span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-amber-300" aria-label={`ボム ${hud.testMode ? '無限' : hud.bombs}`}>
                  <span className="mr-1 text-[11px] font-medium tracking-wider text-slate-300">ボム</span>
                  {hud.testMode ? (
                    <span className="flex items-center gap-1 font-mono text-xs font-bold text-sky-300">
                      <Shield className="h-3.5 w-3.5 fill-sky-400/80 text-sky-200" />∞
                    </span>
                  ) : (
                    <>
                      {Array.from({ length: Math.min(hud.bombs, 6) }).map((_, i) => (
                        <Shield key={i} className="h-3.5 w-3.5 fill-sky-400/80 text-sky-200" />
                      ))}
                      {hud.bombs === 0 && (
                        <span className="font-mono text-[11px] text-slate-400">0</span>
                      )}
                      {hud.bombs > 6 && (
                        <span className="font-mono text-xs font-bold text-sky-200">+{hud.bombs - 6}</span>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 border-l border-white/15 pl-3">
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleMute()}
                  title="ミュート切替 (M)"
                  aria-label={hud.muted ? '音声オン' : 'ミュート'}
                  className="flex h-9 w-9 items-center justify-center border border-white/15 bg-slate-900/80 text-slate-200 transition-colors hover:border-white/40 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleRapidFire()}
                  title={hud.rapidFire ? '連射 OFF にする' : '連射 ON にする（自動連射）'}
                  aria-label={hud.rapidFire ? '連射オン' : '連射オフ'}
                  className={`flex h-9 items-center gap-1 border px-2.5 text-[11px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap ${
                    hud.rapidFire
                      ? 'border-amber-400 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30'
                      : 'border-white/15 bg-slate-900/80 text-slate-300 hover:border-white/40 hover:text-white'
                  }`}
                >
                  <Zap className={`h-3.5 w-3.5 ${hud.rapidFire ? 'fill-amber-300 text-amber-300' : ''}`} />
                  {hud.rapidFire ? '連射ON' : '連射OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.togglePause()}
                  title="一時停止 (P)"
                  aria-label={hud.phase === 'paused' ? '再開' : '一時停止'}
                  className="flex h-9 w-9 items-center justify-center border border-white/15 bg-slate-900/80 text-slate-200 transition-colors hover:border-white/40 hover:text-white focus-visible:outline-2 focus-visible:outline-sky-400"
                >
                  {hud.phase === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>
        </header>
      )}

      {/* Test Flight Mode Badge Bar */}
      {hud.phase === 'playing' && hud.testMode && (
        <div className="fixed inset-x-0 top-20 z-30 flex justify-center px-4">
          <div className="flex flex-wrap items-center gap-3 border border-sky-400/60 bg-slate-950/85 px-4 py-1.5 text-xs text-sky-100">
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="h-4 w-4 text-sky-300" />
              テスト飛行中（当たり判定なし）
            </span>
            <button
              type="button"
              onClick={() => {
                engineRef.current?.togglePause();
                setShowGamepadModal(true);
              }}
              className="flex items-center gap-1 border border-sky-400/50 bg-sky-950/80 px-2.5 py-0.5 text-[11px] font-medium text-sky-200 transition-colors hover:border-sky-300 hover:text-white"
            >
              <Settings2 className="h-3 w-3" />
              パッド設定
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.returnToTitle()}
              className="border border-white/25 bg-slate-900 px-2.5 py-0.5 text-[11px] text-slate-200 transition-colors hover:border-white/50 hover:text-white"
            >
              テスト終了
            </button>
          </div>
        </div>
      )}

      {/* Area / Boss Warning Banner */}
      {hud.phase === 'playing' && hud.areaBannerText && !hud.testMode && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-30 flex justify-center px-4">
          <div className="border-y border-amber-300/60 bg-slate-950/80 px-8 py-2 font-display text-lg font-bold tracking-wider text-amber-200">
            {hud.areaBannerText}
          </div>
        </div>
      )}

      {/* Slim Bottom Key Hint Bar during gameplay */}
      {hud.phase === 'playing' && (
        <div className="fixed inset-x-0 bottom-3 z-30 flex justify-center px-4">
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 border border-white/15 bg-slate-950/70 px-4 py-1.5 text-xs text-slate-200">
            <span className="whitespace-nowrap">
              <kbd className="mr-1.5 border border-white/25 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-white">
                {hud.controlMode === 'gamepad' ? 'Lスティック / 十字キー' : '↑↓←→ / WASD'}
              </kbd>
              移動
            </span>
            <span className="whitespace-nowrap">
              <kbd className="mr-1.5 border border-white/25 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-white">
                {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.shot) : 'Z / Space'}
              </kbd>
              対空ショット
            </span>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerBlaster()}
              className={`whitespace-nowrap transition-colors hover:text-amber-300 ${
                hud.targetLocked ? 'font-semibold text-rose-300' : ''
              }`}
            >
              <kbd className="mr-1.5 border border-white/25 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-white">
                {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.blaster) : 'X / Shift'}
              </kbd>
              対地ブラスター{hud.targetLocked ? '（ロック中）' : ''}
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerSmartBomb()}
              disabled={!hud.testMode && hud.bombs <= 0}
              className="whitespace-nowrap text-sky-300 transition-colors hover:text-sky-100 disabled:text-slate-500"
            >
              <kbd className="mr-1.5 border border-sky-400/50 bg-sky-950/80 px-1.5 py-0.5 font-mono text-[11px] text-sky-200">
                {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.bomb) : 'C / B'}
              </kbd>
              ボム緊急回避 ({hud.testMode ? '∞' : hud.bombs})
            </button>
          </div>
        </div>
      )}

      {/* Title & Difficulty Selection Screen */}
      {hud.phase === 'title' && !showSettingsModal && !showGamepadModal && !showStageModal && !showScoreboardModal && (
        <main className="fixed inset-0 z-30 flex flex-col items-center justify-center px-4 py-4">
          <div
            data-gp-scope="title"
            className="w-full max-w-4xl border border-white/15 bg-slate-950/78 px-6 py-5 text-center sm:px-7"
          >
            <div className="text-[11px] font-medium tracking-[0.26em] text-amber-300">
              3D VERTICAL SHOOTER
            </div>
            <h1 className="mt-0.5 font-display text-4xl font-bold tracking-[0.14em] text-white sm:text-5xl">
              AETHELIOS
            </h1>
            <p className="mt-1.5 text-xs text-slate-300 sm:text-sm">
              対空ショット・対地ブラスター・緊急回避ボムで浮遊要塞を撃破せよ
            </p>

            {/* Difficulty Selection */}
            <div className="mt-4">
              <div className="mb-2 text-[11px] font-medium tracking-widest text-slate-300">
                難易度を選択（← → キー／スティックで選択可能）
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {DIFFICULTY_ORDER.map((id) => {
                  const cfg = DIFFICULTIES[id];
                  const active = hud.difficulty === id;
                  const isCustom = id === 'custom';
                  const mulText = isCustom
                    ? formatScoreMultiplier(hud.scoreMultiplier)
                    : formatScoreMultiplier(cfg.scoreMultiplier);
                  return (
                    <button
                      key={id}
                      type="button"
                      data-gp-item={`diff-${id}`}
                      data-gp-kind="action"
                      onClick={() => {
                        engineRef.current?.setDifficulty(id);
                        if (isCustom) setShowSettingsModal(true);
                      }}
                      className={`border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                        active
                          ? isCustom
                            ? 'border-sky-400 bg-sky-500/20 text-white'
                            : 'border-amber-400 bg-amber-500/20 text-white'
                          : 'border-white/15 bg-slate-900/70 text-slate-300 hover:border-white/35 hover:text-white'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-base font-bold tracking-wider whitespace-nowrap">
                          {cfg.labelEn}
                        </span>
                        <span className={`text-[11px] font-medium whitespace-nowrap ${isCustom ? 'text-sky-300' : 'text-amber-300'}`}>
                          {cfg.labelJa}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-slate-300">
                        <span className="truncate">{isCustom ? 'クリックで編集' : cfg.subtitle}</span>
                        <span className="shrink-0 font-mono font-bold tabular-nums text-sky-300">{mulText}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Start CTA, Custom Settings, Stage Select & Audio */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-gp-item="start"
                data-gp-kind="action"
                data-gp-default="true"
                onClick={() => engineRef.current?.startGame(hud.difficulty)}
                className="flex items-center gap-2 bg-amber-400 px-8 py-2.5 font-display text-base font-bold tracking-wider text-slate-950 transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                {hud.timeAttackEnabled ? `タイムアタック開始 (${hud.timeAttackMinutes}分)` : 'ゲームスタート'}
              </button>
              <button
                type="button"
                data-gp-item="stage-modal"
                data-gp-kind="action"
                onClick={() => setShowStageModal(true)}
                className="flex items-center gap-2 border border-amber-400/50 bg-amber-950/55 px-4 py-2.5 text-xs font-medium text-amber-100 transition-colors hover:border-amber-300 hover:text-white whitespace-nowrap sm:text-sm"
              >
                <CloudSun className="h-4 w-4 text-amber-300" />
                ステージ選択（{hud.stageFullAuto ? 'フルオート' : `${selectedStageCount}種`}）
              </button>
              <button
                type="button"
                data-gp-item="settings-modal"
                data-gp-kind="action"
                onClick={() => {
                  engineRef.current?.setDifficulty('custom');
                  setShowSettingsModal(true);
                }}
                className="flex items-center gap-2 border border-sky-400/50 bg-sky-950/65 px-4 py-2.5 text-xs font-medium text-sky-200 transition-colors hover:border-sky-300 hover:text-white whitespace-nowrap sm:text-sm"
              >
                <SlidersHorizontal className="h-4 w-4" />
                難易度設定
              </button>
              <button
                type="button"
                data-gp-item="scoreboard-modal"
                data-gp-kind="action"
                onClick={() => setShowScoreboardModal(true)}
                className="flex items-center gap-2 border border-amber-300/45 bg-slate-900/85 px-4 py-2.5 text-xs font-medium text-amber-200 transition-colors hover:border-amber-300 hover:text-white whitespace-nowrap sm:text-sm"
              >
                <Trophy className="h-4 w-4 text-amber-300" />
                スコアボード
              </button>
              <button
                type="button"
                data-gp-item="sound-toggle"
                data-gp-kind="toggle"
                onClick={() => engineRef.current?.toggleMute()}
                className="flex items-center gap-1.5 border border-white/25 bg-slate-900/80 px-3.5 py-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap sm:text-sm"
              >
                {hud.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                {hud.muted ? '音OFF' : '音ON'}
              </button>
              <button
                type="button"
                data-gp-item="rapid-toggle"
                data-gp-kind="toggle"
                onClick={() => engineRef.current?.toggleRapidFire()}
                className={`flex items-center gap-1.5 border px-3.5 py-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  hud.rapidFire
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200 hover:border-amber-300 hover:text-white'
                    : 'border-white/25 bg-slate-900/80 text-slate-200 hover:border-white/50 hover:text-white'
                }`}
              >
                <Zap className={`h-4 w-4 ${hud.rapidFire ? 'fill-amber-300 text-amber-300' : ''}`} />
                {hud.rapidFire ? '連射ON' : '連射OFF'}
              </button>
            </div>

            {/* Time Attack & Stage Status Row */}
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-white/10 pt-3">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-gp-item="ta-toggle"
                  data-gp-kind="toggle"
                  onClick={() => engineRef.current?.setTimeAttackConfig(!hud.timeAttackEnabled)}
                  className={`flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    hud.timeAttackEnabled
                      ? 'border-violet-400 bg-violet-500/25 text-white'
                      : 'border-white/20 bg-slate-900/75 text-slate-300 hover:border-white/40 hover:text-white'
                  }`}
                >
                  <Clock className={`h-3.5 w-3.5 ${hud.timeAttackEnabled ? 'text-violet-300' : 'text-slate-400'}`} />
                  タイムアタック：{hud.timeAttackEnabled ? 'ON' : 'OFF'}
                </button>
                <div
                  data-gp-item="ta-minutes"
                  data-gp-kind="stepper"
                  className="inline-flex items-center border border-white/20 bg-slate-900/80"
                >
                  <button
                    type="button"
                    aria-label="制限時間を1分減らす"
                    disabled={hud.timeAttackMinutes <= 1}
                    onClick={() => engineRef.current?.setTimeAttackConfig(true, hud.timeAttackMinutes - 1)}
                    className="flex h-7 w-7 items-center justify-center text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:text-slate-600"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[3.4rem] px-2 font-mono text-xs font-bold tabular-nums text-violet-200">
                    {hud.timeAttackMinutes}分
                  </span>
                  <button
                    type="button"
                    aria-label="制限時間を1分増やす"
                    disabled={hud.timeAttackMinutes >= 15}
                    onClick={() => engineRef.current?.setTimeAttackConfig(true, hud.timeAttackMinutes + 1)}
                    className="flex h-7 w-7 items-center justify-center text-slate-200 transition-colors hover:bg-slate-800 hover:text-white disabled:text-slate-600"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <span className="text-[11px] text-slate-400">
                  {hud.timeAttackEnabled && hud.timeAttackMinutes !== 3
                    ? '※スコア表への記録は3分設定時のみ'
                    : '1分単位設定（3分のみ記録）'}
                </span>
              </div>

              <div className="hidden h-4 w-px bg-white/15 sm:block" />

              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span className="text-slate-400">出現ステージ：</span>
                <span className="max-w-[200px] truncate font-medium text-amber-200" title={stageBadgeText}>
                  {stageBadgeText}
                </span>
              </div>
            </div>

            {/* Control Mode Selector */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-3 border-t border-white/10 pt-3">
              <span className="text-xs font-medium tracking-wider text-slate-300">操作モード</span>
              <div className="inline-flex border border-white/20 bg-slate-900/80 p-0.5">
                <button
                  type="button"
                  data-gp-item="ctrl-keyboard"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setControlMode('keyboard')}
                  className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    hud.controlMode === 'keyboard'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  キーボード
                </button>
                <button
                  type="button"
                  data-gp-item="ctrl-gamepad"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setControlMode('gamepad')}
                  className={`flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    hud.controlMode === 'gamepad'
                      ? 'bg-sky-400 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  ゲームパッド
                </button>
              </div>
              {hud.controlMode === 'gamepad' && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <span className={`text-xs ${hud.gamepadConnected ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {!hud.gamepadConnected
                      ? '未接続（ボタン押下で検出）'
                      : hud.gamepadLive.devices.length > 1
                      ? `検出 ${hud.gamepadLive.devices.length}台 / #${hud.gamepadLive.activeIndex ?? 0} 使用中`
                      : '接続済み'}
                  </span>
                  <button
                    type="button"
                    data-gp-item="gp-modal"
                    data-gp-kind="action"
                    onClick={() => setShowGamepadModal(true)}
                    className="flex items-center gap-1.5 border border-sky-400/55 bg-sky-950/70 px-2.5 py-1 text-xs font-medium text-sky-200 transition-colors hover:border-sky-300 hover:text-white whitespace-nowrap"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    パッド設定・確認
                  </button>
                  <button
                    type="button"
                    data-gp-item="test-flight"
                    data-gp-kind="action"
                    onClick={() => engineRef.current?.startTestMode()}
                    className="flex items-center gap-1.5 border border-emerald-400/55 bg-emerald-950/65 px-2.5 py-1 text-xs font-medium text-emerald-200 transition-colors hover:border-emerald-300 hover:text-white whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    当たり判定なしでテスト飛行
                  </button>
                </div>
              )}
            </div>

            {/* 5-Slot High Score Table */}
            <div className="mt-3.5 border-t border-white/10 pt-3">
              <div className="mb-2 flex items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider text-amber-300">
                <Trophy className="h-3.5 w-3.5" />
                <span>最高スコア表（フルオート・通常プレイ / TAは3分 / CUSTOMはHARD合計超）</span>
                <span
                  className={`border px-1.5 py-0.5 text-[9px] font-bold tracking-wider ${
                    leaderboardSource === 'api' || leaderboardSource === 'partial'
                      ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                      : leaderboardSource === 'loading'
                      ? 'border-sky-400/45 bg-sky-500/15 text-sky-200'
                      : 'border-slate-500/55 bg-slate-800/80 text-slate-300'
                  }`}
                >
                  {leaderboardSource === 'api'
                    ? 'API'
                    : leaderboardSource === 'partial'
                    ? 'API一部'
                    : leaderboardSource === 'loading'
                    ? '読込中'
                    : 'LOCAL'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {SCORE_TABLE_SLOTS.map((slot) => {
                  const val = hud.highScores[slot.key];
                  const isCurrent = activeScoreSlotKey === slot.key;
                  return (
                    <div
                      key={slot.key}
                      className={`border px-2.5 py-1.5 text-center ${
                        isCurrent
                          ? 'border-amber-400/70 bg-amber-500/12'
                          : 'border-white/12 bg-slate-900/65'
                      }`}
                    >
                      <div className={`text-[10px] font-semibold tracking-wider whitespace-nowrap ${slot.accent}`}>
                        {slot.shortLabel}
                      </div>
                      <div className={`mt-0.5 font-mono text-sm font-bold tabular-nums ${val === null ? 'text-slate-500' : 'text-white'}`}>
                        {val === null ? '---' : val.toLocaleString()}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Control Guide */}
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-left text-[11px] text-slate-300 sm:grid-cols-4">
              <div>
                <span className="font-mono font-semibold text-white">
                  {hud.controlMode === 'gamepad' ? 'Lスティック / 十字' : '↑↓←→ / WASD'}
                </span>
                <span className="ml-2 text-slate-400">移動</span>
              </div>
              <div>
                <span className="font-mono font-semibold text-white">
                  {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.shot) : 'Z / Space'}
                </span>
                <span className="ml-2 text-slate-400">対空ショット</span>
              </div>
              <div>
                <span className="font-mono font-semibold text-white">
                  {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.blaster) : 'X / Shift'}
                </span>
                <span className="ml-2 text-slate-400">対地ブラスター</span>
              </div>
              <div>
                <span className="font-mono font-semibold text-sky-300">
                  {hud.controlMode === 'gamepad' ? formatGamepadButtonShort(gpMap.bomb) : 'C / B / Ctrl'}
                </span>
                <span className="ml-2 text-slate-400">ボム回避</span>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Dedicated Scoreboard Modal */}
      {hud.phase === 'title' && showScoreboardModal && (
        <main className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 px-4 py-5">
          <div
            data-gp-scope="scoreboard"
            className="flex max-h-[92vh] w-full max-w-2xl flex-col border border-white/20 bg-slate-950/95 text-slate-100"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/12 px-6 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-2 font-display text-2xl font-bold tracking-wider text-white">
                    <Trophy className="h-5 w-5 text-amber-300" />
                    スコアボード（各モード最高得点）
                  </h2>
                  <span
                    className={`border px-2 py-0.5 text-[10px] font-bold tracking-wider ${
                      leaderboardSource === 'api'
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                        : leaderboardSource === 'partial'
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : leaderboardSource === 'loading'
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-slate-500/60 bg-slate-800 text-slate-300'
                    }`}
                  >
                    {leaderboardSource === 'api'
                      ? 'API同期済み'
                      : leaderboardSource === 'partial'
                      ? '一部API同期'
                      : leaderboardSource === 'loading'
                      ? '読込中...'
                      : 'オフライン保存'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-300">
                  同一オリジンの <span className="font-mono text-sky-300">/api/scores</span> を優先して読み込み・保存します
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  data-gp-item="scoreboard-refresh"
                  data-gp-kind="action"
                  disabled={refreshingScores}
                  onClick={() => void refreshLeaderboard()}
                  className="flex h-8 items-center gap-1.5 border border-white/20 bg-slate-900 px-2.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400 hover:text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${refreshingScores ? 'animate-spin' : ''}`} />
                  更新
                </button>
                <button
                  type="button"
                  data-gp-item="scoreboard-x"
                  data-gp-kind="action"
                  onClick={() => setShowScoreboardModal(false)}
                  aria-label="閉じる"
                  className="flex h-8 w-8 items-center justify-center border border-white/20 bg-slate-900 text-slate-300 transition-colors hover:border-white/50 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto px-6 py-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-white/10 bg-slate-900/60 px-3.5 py-2">
                <label htmlFor="lb-player-name" className="text-xs font-medium text-slate-300">
                  記録時のプレイヤー名
                </label>
                <input
                  id="lb-player-name"
                  type="text"
                  maxLength={20}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  onBlur={() => setPlayerName(writePlayerName(playerName))}
                  placeholder="PLAYER"
                  className="w-44 border border-white/20 bg-slate-950 px-2.5 py-1 text-xs font-medium text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div className="space-y-3">
                {SCORE_TABLE_SLOTS.map((slot) => {
                  const val = hud.highScores[slot.key];
                  const entries = leaderboardEntries[slot.key] ?? [];
                  const isCurrent = activeScoreSlotKey === slot.key;
                  const pct = val !== null && val > 0 ? Math.max(4, Math.min(100, (val / maxRecordedScore) * 100)) : 0;
                  return (
                    <div
                      key={slot.key}
                      className={`border px-4 py-3 ${
                        isCurrent
                          ? 'border-amber-400/75 bg-amber-500/10'
                          : 'border-white/12 bg-slate-900/70'
                      }`}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`font-display text-base font-bold tracking-wider ${slot.accent}`}>
                            {slot.label}
                          </span>
                          {isCurrent && (
                            <span className="border border-amber-400/60 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                              現在選択中
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">{slot.condition}</span>
                        </div>
                        <div
                          className={`font-mono text-2xl font-bold tabular-nums ${
                            val === null ? 'text-slate-500' : 'text-white'
                          }`}
                        >
                          {val === null ? '未記録' : val.toLocaleString()}
                        </div>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden bg-slate-800">
                        <div
                          className={`h-full transition-[width] duration-300 ${slot.barClass}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      {entries.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 border-t border-white/10 pt-2 text-[11px] text-slate-300">
                          {entries.slice(0, 5).map((entry, idx) => (
                            <span key={entry.id ?? `${slot.key}-${idx}`} className="font-mono tabular-nums whitespace-nowrap">
                              <span className={idx === 0 ? 'font-bold text-amber-300' : 'text-slate-400'}>
                                #{idx + 1}
                              </span>{' '}
                              <span className="font-sans text-slate-200">{entry.playerName}</span>{' '}
                              <span className="font-semibold text-white">{entry.score.toLocaleString()}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 border border-white/10 bg-slate-900/55 px-4 py-2.5 text-[11px] leading-relaxed text-slate-300">
                ※通常時は <span className="font-mono font-semibold text-white">/api/scores</span> の結果を優先表示・保存します。通信エラー時やオフライン時のみ Cookie / localStorage をフォールバックとして使用します。テスト飛行中およびステージ選択（フルオート以外）のスコアは記録されません。
              </div>
            </div>

            <div className="flex justify-end border-t border-white/12 px-6 py-4">
              <button
                type="button"
                data-gp-item="scoreboard-close"
                data-gp-kind="action"
                data-gp-default="true"
                onClick={() => setShowScoreboardModal(false)}
                className="bg-amber-400 px-8 py-2 font-display text-sm font-bold tracking-wider text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap"
              >
                閉じる
              </button>
            </div>
          </div>
        </main>
      )}

      {/* Stage Selection Modal */}
      {hud.phase === 'title' && showStageModal && (
        <main className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/75 px-4 py-5">
          <div
            data-gp-scope="stage"
            className="flex max-h-[92vh] w-full max-w-2xl flex-col border border-white/20 bg-slate-950/95 text-slate-100"
          >
            <div className="flex items-start justify-between gap-4 border-b border-white/12 px-6 py-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-wider text-white">
                  ステージ選択（ランダム出現プール）
                </h2>
                <p className="mt-1 text-xs text-slate-300">
                  チェックしたステージからランダムに出現します · ステージ倍率もスコアに掛かります
                </p>
              </div>
              <button
                type="button"
                data-gp-item="stage-x"
                data-gp-kind="action"
                onClick={() => setShowStageModal(false)}
                aria-label="閉じる"
                className="flex h-8 w-8 shrink-0 items-center justify-center border border-white/20 bg-slate-900 text-slate-300 transition-colors hover:border-white/50 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto px-6 py-5">
              {/* Live Full-Auto Status Banner */}
              <div
                className={`mb-4 border px-4 py-2.5 text-xs font-medium ${
                  hud.stageFullAuto
                    ? 'border-amber-400/50 bg-amber-500/12 text-amber-200'
                    : 'border-sky-400/50 bg-sky-500/12 text-sky-200'
                }`}
              >
                {hud.stageFullAuto
                  ? '現在：フルオート設定（難易度ごとのシーズン周回で段階的に雨・夕方・夜・雪が解放。スコア記録対象）'
                  : `現在：選択ステージからランダム出現（${stageBadgeText}）※フルオート以外のためスコア履歴は記録されません`}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {STAGE_POOL_ORDER.map((key, idx) => {
                  const checked = hud.stageSelection[key];
                  const hint =
                    key === 'dusk'
                      ? '全体を夕焼けオレンジに染め視認性低下'
                      : key === 'night'
                      ? '全体を暗くした低視認性の夜戦'
                      : key === 'rain'
                      ? '霞と斜め雨＋薄い水色の敵弾'
                      : key === 'snow'
                      ? '雪化粧・凍結した川＋白い敵弾'
                      : '晴れ/雨/雪の基本ベース時間帯';
                  return (
                    <label
                      key={key}
                      data-gp-item={`stage-${key}`}
                      data-gp-kind="toggle"
                      data-gp-default={idx === 0 ? 'true' : undefined}
                      className={`flex cursor-pointer items-center justify-between gap-3 border px-4 py-3 transition-colors ${
                        checked
                          ? 'border-amber-400/70 bg-amber-500/12 text-white'
                          : 'border-white/15 bg-slate-900/65 text-slate-300 hover:border-white/35'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => engineRef.current?.toggleStageSelection(key)}
                          className="h-4 w-4 shrink-0 cursor-pointer accent-amber-400"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold">{STAGE_POOL_LABELS[key]}</div>
                          <div className="truncate text-[11px] text-slate-400">{hint}</div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 border px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${getStageMultiplierBadgeClass(key)}`}
                      >
                        {STAGE_POOL_MULTIPLIER_LABEL[key]}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="mt-4 border border-white/10 bg-slate-900/55 px-4 py-2.5 text-[11px] leading-relaxed text-slate-300">
                ステージ倍率：朝・昼・午後（晴れ/雨）<span className="font-mono font-bold text-white">×1.0</span> ／ 夕方 <span className="font-mono font-bold text-orange-300">×1.2</span> ／ 夜 <span className="font-mono font-bold text-indigo-300">×1.5</span> ／ 雪 <span className="font-mono font-bold text-sky-300">×2.0</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/12 px-6 py-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-gp-item="stage-all-on"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setAllStageSelection(true)}
                  className="border border-white/25 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-amber-400 hover:text-amber-300 whitespace-nowrap"
                >
                  全選択
                </button>
                <button
                  type="button"
                  data-gp-item="stage-all-off"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setAllStageSelection(false)}
                  className="border border-white/25 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-white/55 hover:text-white whitespace-nowrap"
                >
                  全解除
                </button>
              </div>
              <button
                type="button"
                data-gp-item="stage-close"
                data-gp-kind="action"
                onClick={() => setShowStageModal(false)}
                className="bg-amber-400 px-7 py-2 font-display text-sm font-bold tracking-wider text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap"
              >
                決定して閉じる
              </button>
            </div>
          </div>
        </main>
      )}

      {/* Custom Difficulty Settings Modal (14 tunable parameters) */}
      {hud.phase === 'title' && showSettingsModal && (
        <main className="fixed inset-0 z-40 flex items-center justify-center px-4 py-5">
          <div
            data-gp-scope="settings"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col border border-white/20 bg-slate-950/90 text-slate-100"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-white/12 px-6 py-4">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-wider text-white">
                  難易度設定モード
                </h2>
                <p className="mt-0.5 text-xs text-slate-300">
                  合計{' '}
                  <span className="font-mono font-bold text-white tabular-nums">
                    {hud.customSettingsSum.toFixed(2)}
                  </span>
                  {' '}÷ 10 ={' '}
                  <span className="font-mono font-bold text-amber-300 tabular-nums">
                    {formatScoreMultiplier(hud.scoreMultiplier)}
                  </span>
                  {' '}· ステージ倍率（朝〜雨×1.0 / 夕×1.2 / 夜×1.5 / 雪×2.0）を乗算 ·{' '}
                  <span className={customOverHard ? 'font-semibold text-emerald-300' : 'text-amber-200'}>
                    記録条件: 合計 &gt; {HARD_SETTINGS_SUM.toFixed(2)} ({customOverHard ? '対象' : '対象外'})
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                {(['easy', 'normal', 'hard'] as PresetDifficultyId[]).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    data-gp-item={`preset-${preset}`}
                    data-gp-kind="action"
                    onClick={() => engineRef.current?.applyPresetToCustom(preset)}
                    className="border border-white/20 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-400 hover:text-amber-300 whitespace-nowrap"
                  >
                    {DIFFICULTIES[preset].labelJa}ベース
                  </button>
                ))}
                <button
                  type="button"
                  data-gp-item="settings-x"
                  data-gp-kind="action"
                  onClick={() => setShowSettingsModal(false)}
                  aria-label="閉じる"
                  className="ml-1 flex h-8 w-8 items-center justify-center border border-white/20 bg-slate-900 text-slate-300 transition-colors hover:border-white/50 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Sliders Grid */}
            <div className="overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {SETTING_GROUPS.map((group, gIdx) => (
                  <section
                    key={group.title}
                    className={`border border-white/10 bg-slate-900/55 p-4 ${
                      group.items.length >= 4 ? 'md:col-span-2' : ''
                    }`}
                  >
                    <h3 className="mb-3 text-xs font-semibold tracking-wider text-sky-300">
                      {group.title}
                    </h3>
                    <div
                      className={`grid grid-cols-1 gap-x-6 gap-y-3.5 ${
                        group.items.length >= 4 ? 'sm:grid-cols-2' : ''
                      }`}
                    >
                      {group.items.map((item, iIdx) => {
                        const value = hud.customSettings[item.key];
                        return (
                          <div
                            key={item.key}
                            data-gp-item={`slider-${item.key}`}
                            data-gp-kind="range"
                            data-gp-default={gIdx === 0 && iIdx === 0 ? 'true' : undefined}
                            className="px-1.5 py-1"
                          >
                            <div className="mb-1 flex items-baseline justify-between text-xs">
                              <label htmlFor={`slider-${item.key}`} className="font-medium text-slate-200">
                                {item.label}
                              </label>
                              <span
                                className={`font-mono font-bold tabular-nums ${
                                  value === 0 ? 'text-slate-400' : 'text-amber-300'
                                }`}
                              >
                                {formatSettingValue(value, item.unit)}
                              </span>
                            </div>
                            <input
                              id={`slider-${item.key}`}
                              type="range"
                              min={item.min}
                              max={item.max}
                              step={item.step}
                              value={value}
                              onChange={(e) => {
                                const next = parseFloat(e.target.value);
                                engineRef.current?.updateCustomSettings({ [item.key]: next });
                              }}
                              className="h-2 w-full cursor-pointer appearance-none bg-slate-700 accent-amber-400"
                            />
                            <div className="mt-0.5 flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                              <span>{formatSettingValue(item.min, item.unit)}</span>
                              <span>{formatSettingValue(item.max, item.unit)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/12 px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-gp-item="settings-reset"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.applyPresetToCustom('normal')}
                  className="flex items-center gap-1.5 border border-white/20 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/45 hover:text-white whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  標準値に戻す
                </button>
                <button
                  type="button"
                  data-gp-item="settings-stage"
                  data-gp-kind="action"
                  onClick={() => {
                    setShowSettingsModal(false);
                    setShowStageModal(true);
                  }}
                  className="flex items-center gap-1.5 border border-amber-400/45 bg-amber-950/55 px-3.5 py-2 text-xs font-medium text-amber-200 transition-colors hover:border-amber-300 hover:text-white whitespace-nowrap"
                >
                  <CloudSun className="h-3.5 w-3.5" />
                  ステージ選択（{hud.stageFullAuto ? 'フルオート' : `${selectedStageCount}種`}）
                </button>
                <button
                  type="button"
                  data-gp-item="settings-scoreboard"
                  data-gp-kind="action"
                  onClick={() => {
                    setShowSettingsModal(false);
                    setShowScoreboardModal(true);
                  }}
                  className="flex items-center gap-1.5 border border-amber-300/45 bg-slate-900 px-3.5 py-2 text-xs font-medium text-amber-200 transition-colors hover:border-amber-300 hover:text-white whitespace-nowrap"
                >
                  <Trophy className="h-3.5 w-3.5" />
                  スコアボード
                </button>
                <button
                  type="button"
                  data-gp-item="settings-ta-toggle"
                  data-gp-kind="toggle"
                  onClick={() => engineRef.current?.setTimeAttackConfig(!hud.timeAttackEnabled)}
                  className={`flex items-center gap-1 border border-white/15 bg-slate-900/80 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                    hud.timeAttackEnabled ? 'text-violet-300' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  TA {hud.timeAttackEnabled ? 'ON' : 'OFF'}
                </button>
                <div
                  data-gp-item="settings-ta-minutes"
                  data-gp-kind="stepper"
                  className="flex items-center gap-1 border border-white/15 bg-slate-900/80 px-2 py-1"
                >
                  <button
                    type="button"
                    disabled={hud.timeAttackMinutes <= 1}
                    onClick={() => engineRef.current?.setTimeAttackConfig(true, hud.timeAttackMinutes - 1)}
                    className="px-1 text-slate-300 hover:text-white disabled:text-slate-600"
                    aria-label="1分減らす"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="min-w-[2.4rem] text-center font-mono text-[11px] font-bold tabular-nums text-violet-200">
                    {hud.timeAttackMinutes}分
                  </span>
                  <button
                    type="button"
                    disabled={hud.timeAttackMinutes >= 15}
                    onClick={() => engineRef.current?.setTimeAttackConfig(true, hud.timeAttackMinutes + 1)}
                    className="px-1 text-slate-300 hover:text-white disabled:text-slate-600"
                    aria-label="1分増やす"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-gp-item="settings-back"
                  data-gp-kind="action"
                  onClick={() => setShowSettingsModal(false)}
                  className="border border-white/25 bg-transparent px-5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap"
                >
                  戻る
                </button>
                <button
                  type="button"
                  data-gp-item="settings-start"
                  data-gp-kind="action"
                  onClick={() => {
                    setShowSettingsModal(false);
                    engineRef.current?.startGame('custom');
                  }}
                  className="flex items-center gap-2 bg-amber-400 px-8 py-2.5 font-display text-base font-bold tracking-wider text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap"
                >
                  <Play className="h-4 w-4 fill-current" />
                  この設定でスタート
                </button>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Gamepad Settings & Live Diagnostics Modal */}
      {showGamepadModal && (hud.phase === 'title' || hud.phase === 'paused') && (
        <main className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 px-4 py-5">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col border border-white/20 bg-slate-950/95 text-slate-100">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 border-b border-white/12 px-6 py-4">
              <div className="min-w-0">
                <h2 className="font-display text-2xl font-bold tracking-wider text-white">
                  ゲームパッド設定・動作確認
                </h2>
                <p className="mt-1 truncate text-xs text-slate-300">
                  使用中：
                  <span className={`font-medium ${hud.gamepadLive.connected ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {hud.gamepadLive.connected
                      ? `#${hud.gamepadLive.activeIndex ?? 0} ${hud.gamepadLive.name}`
                      : '未接続（コントローラーのボタンを押してください）'}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGamepadModal(false)}
                aria-label="閉じる"
                className="flex h-8 w-8 shrink-0 items-center justify-center border border-white/20 bg-slate-900 text-slate-300 transition-colors hover:border-white/50 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="overflow-y-auto px-6 py-5">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                {/* Multi-Controller Selector (Windows 11 left-hand device / multiple HID support) */}
                <section className="border border-white/12 bg-slate-900/65 p-4 md:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-semibold tracking-wider text-sky-300">
                        使用するコントローラーの選択
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        左手デバイスなど複数登録されている場合、使うコントローラーを指定または自動検出できます
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (hud.gamepadLive.detectingGamepad) {
                            engineRef.current?.cancelGamepadAutoDetect();
                          } else {
                            setRebindingAction(null);
                            rebindWaitReleaseRef.current = false;
                            engineRef.current?.startGamepadAutoDetect();
                          }
                        }}
                        className={`flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          hud.gamepadLive.detectingGamepad
                            ? 'border-amber-400 bg-amber-400 text-slate-950'
                            : 'border-sky-400/60 bg-sky-950/75 text-sky-200 hover:border-sky-300 hover:text-white'
                        }`}
                      >
                        <Radio className="h-3.5 w-3.5" />
                        {hud.gamepadLive.detectingGamepad
                          ? '使いたいパッドのボタンを押下中…（中止）'
                          : 'ボタンを押して自動検出'}
                      </button>
                      <button
                        type="button"
                        onClick={() => engineRef.current?.selectGamepadDevice(null)}
                        className={`border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          hud.gamepadConfig.preferredGamepadId === null
                            ? 'border-emerald-400/60 bg-emerald-950/60 text-emerald-200'
                            : 'border-white/20 bg-slate-900 text-slate-300 hover:border-white/45 hover:text-white'
                        }`}
                      >
                        自動判別に戻す
                      </button>
                    </div>
                  </div>

                  {hud.gamepadLive.preferredMissing && (
                    <div className="mt-2.5 border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
                      前回指定したコントローラー（{hud.gamepadConfig.preferredGamepadId}）が未検出のため、現在は自動判別で代替選択しています。
                    </div>
                  )}

                  {hud.gamepadLive.devices.length === 0 ? (
                    <div className="mt-3 border border-dashed border-white/15 bg-slate-950/60 px-4 py-3 text-center text-xs text-slate-400">
                      ブラウザで認識されているコントローラーがありません。使いたいゲームパッドのボタンを1回押してください。
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {hud.gamepadLive.devices.map((d) => {
                        const isSelected = hud.gamepadLive.activeIndex === d.index;
                        const hasInput = d.pressedButtons.length > 0 || d.axisActivity;
                        return (
                          <div
                            key={`${d.index}-${d.id}`}
                            className={`flex flex-wrap items-center justify-between gap-3 border px-3 py-2 text-xs transition-colors ${
                              isSelected
                                ? 'border-sky-400 bg-sky-500/15'
                                : hasInput
                                ? 'border-emerald-400/70 bg-emerald-500/10'
                                : 'border-white/12 bg-slate-950/75'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-bold text-slate-200">#{d.index}</span>
                                <span className="truncate font-medium text-white" title={d.id}>
                                  {d.id}
                                </span>
                                <span
                                  className={`border px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap ${
                                    d.isStandard
                                      ? 'border-sky-400/40 bg-sky-950/70 text-sky-200'
                                      : 'border-amber-400/40 bg-amber-950/60 text-amber-200'
                                  }`}
                                >
                                  {d.isStandard ? '標準規格' : d.likelyNonGamepad ? '特殊/非標準HID' : '非標準規格'}
                                </span>
                                {hasInput && (
                                  <span className="border border-emerald-400/60 bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200 whitespace-nowrap">
                                    入力検知中{d.pressedButtons.length > 0 ? ` (${d.pressedButtons.slice(0, 3).map((b) => `B${b}`).join(',')})` : ''}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                                {d.buttonsCount}ボタン / {d.axesCount}軸 · マッピング: {d.mapping}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => engineRef.current?.selectGamepadDevice({ id: d.id, index: d.index })}
                              className={`flex shrink-0 items-center gap-1 border px-3 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                isSelected
                                  ? 'border-sky-300 bg-sky-400 font-bold text-slate-950'
                                  : 'border-white/25 bg-slate-900 text-slate-200 hover:border-sky-400 hover:text-white'
                              }`}
                            >
                              {isSelected ? (
                                <>
                                  <Check className="h-3.5 w-3.5" />
                                  使用中
                                </>
                              ) : (
                                'これを使う'
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Stick & Deadzone Visualizer */}
                <section className="border border-white/10 bg-slate-900/60 p-4">
                  <h3 className="mb-3 text-xs font-semibold tracking-wider text-sky-300">
                    左スティック / 十字キー 入力モニター
                  </h3>
                  <div className="flex items-center gap-4">
                    <div className="relative h-32 w-32 shrink-0 border border-white/20 bg-slate-950">
                      {/* Crosshair lines */}
                      <div className="absolute inset-x-0 top-1/2 h-px bg-white/15" />
                      <div className="absolute inset-y-0 left-1/2 w-px bg-white/15" />
                      {/* Deadzone circle */}
                      <div
                        className="pointer-events-none absolute rounded-full border border-dashed border-amber-400/70 bg-amber-400/5"
                        style={{
                          width: `${hud.gamepadConfig.deadzone * 100}%`,
                          height: `${hud.gamepadConfig.deadzone * 100}%`,
                          left: '50%',
                          top: '50%',
                          transform: 'translate(-50%, -50%)',
                        }}
                      />
                      {/* Live Stick Dot */}
                      <div
                        className={`absolute h-3.5 w-3.5 rounded-full border border-white transition-[background-color] duration-75 ${
                          stickOutsideDz ? 'bg-sky-400' : 'bg-slate-500'
                        }`}
                        style={{
                          left: `${50 + Math.max(-1, Math.min(1, hud.gamepadLive.axisX)) * 45}%`,
                          top: `${50 + Math.max(-1, Math.min(1, hud.gamepadLive.axisY)) * 45}%`,
                          transform: 'translate(-50%, -50%)',
                        }}
                      />
                    </div>

                    <div className="flex-1 space-y-2 text-xs">
                      <div className="flex justify-between font-mono tabular-nums">
                        <span className="text-slate-400">STICK X</span>
                        <span className={Math.abs(hud.gamepadLive.axisX) > hud.gamepadConfig.deadzone ? 'font-bold text-sky-300' : 'text-slate-300'}>
                          {hud.gamepadLive.axisX >= 0 ? '+' : ''}{hud.gamepadLive.axisX.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between font-mono tabular-nums">
                        <span className="text-slate-400">STICK Y</span>
                        <span className={Math.abs(hud.gamepadLive.axisY) > hud.gamepadConfig.deadzone ? 'font-bold text-sky-300' : 'text-slate-300'}>
                          {hud.gamepadLive.axisY >= 0 ? '+' : ''}{hud.gamepadLive.axisY.toFixed(2)}
                        </span>
                      </div>
                      <div className="flex justify-between font-mono tabular-nums">
                        <span className="text-slate-400">十字キー</span>
                        <span className={hud.gamepadLive.dpadX !== 0 || hud.gamepadLive.dpadY !== 0 ? 'font-bold text-emerald-300' : 'text-slate-400'}>
                          {hud.gamepadLive.dpadX < 0 ? '←' : hud.gamepadLive.dpadX > 0 ? '→' : '・'}
                          {hud.gamepadLive.dpadY < 0 ? '↑' : hud.gamepadLive.dpadY > 0 ? '↓' : '・'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Deadzone Slider */}
                  <div className="mt-4 border-t border-white/10 pt-3">
                    <div className="mb-1 flex items-baseline justify-between text-xs">
                      <label htmlFor="gp-deadzone" className="font-medium text-slate-200">
                        スティックのデッドゾーン（遊び）
                      </label>
                      <span className="font-mono font-bold tabular-nums text-amber-300">
                        {Math.round(hud.gamepadConfig.deadzone * 100)}%
                      </span>
                    </div>
                    <input
                      id="gp-deadzone"
                      type="range"
                      min={0.05}
                      max={0.45}
                      step={0.01}
                      value={hud.gamepadConfig.deadzone}
                      onChange={(e) => {
                        engineRef.current?.updateGamepadConfig({ deadzone: parseFloat(e.target.value) });
                      }}
                      className="h-2 w-full cursor-pointer appearance-none bg-slate-700 accent-sky-400"
                    />
                    <div className="mt-0.5 flex justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                      <span>5%</span>
                      <span>45%</span>
                    </div>
                  </div>
                </section>

                {/* Button Mapping & Live Test */}
                <section className="border border-white/10 bg-slate-900/60 p-4">
                  <h3 className="mb-3 text-xs font-semibold tracking-wider text-sky-300">
                    ボタン割り当て
                  </h3>
                  <div className="space-y-2.5">
                    {GAMEPAD_ACTIONS.map(({ key, label }) => {
                      const btnIdx = hud.gamepadConfig.mapping[key];
                      const isPressed = hud.gamepadLive.pressedButtons.includes(btnIdx);
                      const isListening = rebindingAction === key;
                      return (
                        <div
                          key={key}
                          className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs transition-colors ${
                            isListening
                              ? 'border-amber-400 bg-amber-500/15'
                              : isPressed
                              ? 'border-emerald-400 bg-emerald-500/15'
                              : 'border-white/12 bg-slate-950/75'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-white">{label}</div>
                            <div className="font-mono text-[11px] text-slate-300">
                              {formatGamepadButton(btnIdx)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (isListening) {
                                setRebindingAction(null);
                                rebindWaitReleaseRef.current = false;
                              } else {
                                engineRef.current?.cancelGamepadAutoDetect();
                                rebindWaitReleaseRef.current = hud.gamepadLive.pressedButtons.length > 0;
                                setRebindingAction(key);
                              }
                            }}
                            className={`shrink-0 border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                              isListening
                                ? 'border-amber-400 bg-amber-400 text-slate-950'
                                : 'border-white/25 bg-slate-900 text-slate-200 hover:border-sky-400 hover:text-white'
                            }`}
                          >
                            {isListening ? 'ボタン押下待機中' : '変更'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Live Button Matrix */}
                <section className="border border-white/10 bg-slate-900/60 p-4 md:col-span-2">
                  <div className="mb-2.5 flex items-baseline justify-between">
                    <h3 className="text-xs font-semibold tracking-wider text-sky-300">
                      ボタン入力テスト（B0〜B15）
                    </h3>
                    <span className="font-mono text-[11px] text-slate-400">
                      押下中：{hud.gamepadLive.pressedButtons.length > 0
                        ? hud.gamepadLive.pressedButtons.map((b) => `B${b}`).join(', ')
                        : 'なし'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-8">
                    {Array.from({ length: 16 }).map((_, idx) => {
                      const active = hud.gamepadLive.pressedButtons.includes(idx);
                      return (
                        <div
                          key={idx}
                          className={`border py-1.5 text-center font-mono text-[11px] tabular-nums transition-colors ${
                            active
                              ? 'border-sky-300 bg-sky-400 font-bold text-slate-950'
                              : 'border-white/10 bg-slate-950/80 text-slate-400'
                          }`}
                        >
                          B{idx}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/12 px-6 py-4">
              <button
                type="button"
                onClick={() => engineRef.current?.resetGamepadConfig()}
                className="flex items-center gap-1.5 border border-white/20 bg-slate-900 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/45 hover:text-white whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                標準設定にリセット
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowGamepadModal(false)}
                  className="border border-white/25 bg-transparent px-5 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap"
                >
                  閉じる
                </button>
                {hud.phase === 'paused' && hud.testMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowGamepadModal(false);
                      engineRef.current?.togglePause();
                    }}
                    className="flex items-center gap-2 bg-emerald-400 px-6 py-2.5 font-display text-sm font-bold tracking-wider text-slate-950 transition-colors hover:bg-emerald-300 whitespace-nowrap"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    テスト飛行を再開
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowGamepadModal(false);
                      engineRef.current?.setControlMode('gamepad');
                      engineRef.current?.startTestMode();
                    }}
                    className="flex items-center gap-2 bg-emerald-400 px-6 py-2.5 font-display text-sm font-bold tracking-wider text-slate-950 transition-colors hover:bg-emerald-300 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    当たり判定なしでテスト飛行
                  </button>
                )}
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Pause Overlay */}
      {hud.phase === 'paused' && !showGamepadModal && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/65 px-6">
          <div
            data-gp-scope="pause"
            className="w-full max-w-sm border border-white/20 bg-slate-950/90 p-7 text-center"
          >
            <h2 className="font-display text-3xl font-bold tracking-widest text-white">PAUSED</h2>
            <p className="mt-2 text-sm text-slate-300">
              {hud.testMode ? 'テスト飛行を一時停止しています（当たり判定なし）' : 'ゲームを一時停止しています'}
            </p>
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="mb-2 text-[11px] font-medium tracking-wider text-slate-400">操作モード</div>
              <div className="inline-flex border border-white/20 bg-slate-900/80 p-0.5">
                <button
                  type="button"
                  data-gp-item="pause-ctrl-keyboard"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setControlMode('keyboard')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    hud.controlMode === 'keyboard' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Keyboard className="h-3.5 w-3.5" />
                  キーボード
                </button>
                <button
                  type="button"
                  data-gp-item="pause-ctrl-gamepad"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.setControlMode('gamepad')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    hud.controlMode === 'gamepad' ? 'bg-sky-400 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Gamepad2 className="h-3.5 w-3.5" />
                  ゲームパッド
                </button>
              </div>
              {hud.controlMode === 'gamepad' && (
                <button
                  type="button"
                  data-gp-item="pause-gp-modal"
                  data-gp-kind="action"
                  onClick={() => setShowGamepadModal(true)}
                  className="mx-auto mt-3 flex items-center justify-center gap-1.5 border border-sky-400/50 bg-sky-950/65 px-4 py-1.5 text-xs font-medium text-sky-200 transition-colors hover:border-sky-300 hover:text-white"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  パッド設定・確認
                </button>
              )}
            </div>

            <div className="mt-5 flex flex-col gap-3">
              <button
                type="button"
                data-gp-item="pause-resume"
                data-gp-kind="action"
                data-gp-default="true"
                onClick={() => engineRef.current?.togglePause()}
                className="flex items-center justify-center gap-2 bg-amber-400 px-6 py-2.5 font-display text-base font-bold text-slate-950 transition-colors hover:bg-amber-300"
              >
                <Play className="h-4 w-4 fill-current" />
                再開する
              </button>
              {!hud.testMode && hud.controlMode === 'gamepad' && (
                <button
                  type="button"
                  data-gp-item="pause-test"
                  data-gp-kind="action"
                  onClick={() => engineRef.current?.startTestMode()}
                  className="flex items-center justify-center gap-2 border border-emerald-400/50 bg-emerald-950/60 px-6 py-2.5 text-sm font-medium text-emerald-200 transition-colors hover:border-emerald-300 hover:text-white"
                >
                  <ShieldCheck className="h-4 w-4" />
                  当たり判定なしでテスト飛行
                </button>
              )}
              <button
                type="button"
                data-gp-item="pause-restart"
                data-gp-kind="action"
                onClick={() => {
                  if (hud.testMode) {
                    engineRef.current?.startTestMode();
                  } else {
                    engineRef.current?.startGame(hud.difficulty);
                  }
                }}
                className="flex items-center justify-center gap-2 border border-white/25 bg-slate-900 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:border-white/50"
              >
                <RotateCcw className="h-4 w-4" />
                {hud.testMode ? 'テスト飛行をやり直す' : '最初からやり直す'}
              </button>
              <button
                type="button"
                data-gp-item="pause-title"
                data-gp-kind="action"
                onClick={() => engineRef.current?.returnToTitle()}
                className="border border-white/15 bg-transparent px-6 py-2.5 text-sm text-slate-300 transition-colors hover:border-white/40 hover:text-white"
              >
                {hud.testMode ? 'テスト飛行を終了する' : '難易度選択へ戻る'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Game Over / Time Up Overlay */}
      {hud.phase === 'gameover' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/72 px-4">
          <div
            data-gp-scope="gameover"
            className="w-full max-w-lg border border-white/20 bg-slate-950/94 p-7 text-center"
          >
            {hud.gameOverReason === 'timeup' ? (
              <>
                <div className="text-xs font-medium tracking-[0.2em] text-violet-300">
                  TIME ATTACK ({hud.timeAttackMinutes}分) FINISHED
                </div>
                <h2 className="mt-1 font-display text-4xl font-bold tracking-wider text-amber-300">
                  TIME UP!
                </h2>
              </>
            ) : (
              <>
                <div className="text-xs font-medium tracking-[0.2em] text-rose-400">MISSION FAILED</div>
                <h2 className="mt-1 font-display text-4xl font-bold tracking-wider text-white">GAME OVER</h2>
              </>
            )}

            <div className="mt-5 grid grid-cols-2 gap-3 border-y border-white/10 py-4 text-left">
              <div>
                <div className="text-[11px] text-slate-400">SCORE</div>
                <div className="font-mono text-2xl font-bold tabular-nums text-white">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  {hud.scoreRecordEligible
                    ? 'HIGH SCORE'
                    : `記録対象外（${ineligibleReason ?? '条件外'}）`}
                </div>
                <div className="font-mono text-2xl font-bold tabular-nums text-amber-300">
                  {hud.scoreRecordEligible ? hud.highScore.toLocaleString() : '---'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">到達エリア · 難易度</div>
                <div className="font-mono text-sm font-semibold text-slate-200">
                  AREA {String(hud.area).padStart(2, '0')}
                  {hud.stageFullAuto ? ` (S${hud.seasonCycle})` : ''} · {currentDiff.labelEn}
                  {hud.timeAttackEnabled ? ` (${hud.timeAttackMinutes}分)` : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">撃破数（空中 / 地上）</div>
                <div className="font-mono text-sm font-semibold text-slate-200">
                  {hud.enemiesDestroyed} / {hud.groundDestroyed}
                </div>
              </div>
            </div>

            {/* Play Mode High Score Comparison */}
            <div className="mt-4 border border-white/15 bg-slate-900/75 px-4 py-3 text-left">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-200">
                  {activeScoreSlotKey
                    ? `${SCORE_TABLE_SLOTS.find((s) => s.key === activeScoreSlotKey)?.label ?? ''} 最高点との比較`
                    : 'スコア比較'}
                </span>
                {hud.scoreRecordEligible ? (
                  compareBase === null ? (
                    <span className="font-bold text-amber-300">初回記録！</span>
                  ) : compareDiff !== null && compareDiff > 0 ? (
                    <span className="font-mono font-bold tabular-nums text-emerald-300">
                      自己ベスト更新！ (+{compareDiff.toLocaleString()})
                    </span>
                  ) : compareDiff === 0 ? (
                    <span className="font-mono font-bold tabular-nums text-sky-300">
                      自己ベスト同点 (±0)
                    </span>
                  ) : (
                    <span className="font-mono font-bold tabular-nums text-slate-300">
                      最高点との差: {compareDiff?.toLocaleString()}
                    </span>
                  )
                ) : currentSlotBest !== null && compareDiff !== null ? (
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-300">
                    参考比較: {compareDiff >= 0 ? `+${compareDiff.toLocaleString()}` : compareDiff.toLocaleString()}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    記録条件外（{ineligibleReason ?? '条件外'}）
                  </span>
                )}
              </div>

              {(hud.scoreRecordEligible || currentSlotBest !== null) && (
                <div className="mt-2.5 space-y-2 text-[11px]">
                  <div>
                    <div className="mb-0.5 flex justify-between font-mono tabular-nums">
                      <span className="text-slate-300">今回</span>
                      <span className="font-bold text-white">{hud.score.toLocaleString()}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden bg-slate-800">
                      <div
                        className={`h-full transition-[width] duration-300 ${
                          hud.scoreRecordEligible && (compareBase === null || hud.score > compareBase)
                            ? 'bg-emerald-400'
                            : 'bg-sky-400'
                        }`}
                        style={{ width: `${Math.max(2, Math.min(100, (hud.score / compareMaxBar) * 100))}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-0.5 flex justify-between font-mono tabular-nums">
                      <span className="text-slate-400">
                        {hud.scoreRecordEligible ? 'プレイ前の最高点' : '現在の最高点（参考）'}
                      </span>
                      <span className="font-bold text-amber-300">
                        {compareBase !== null ? compareBase.toLocaleString() : '未記録'}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden bg-slate-800">
                      <div
                        className="h-full bg-amber-400 transition-[width] duration-300"
                        style={{
                          width: `${compareBase !== null && compareBase > 0 ? Math.max(2, Math.min(100, (compareBase / compareMaxBar) * 100)) : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {!hud.scoreRecordEligible && currentSlotBest !== null && (
                <div className="mt-1.5 text-[10px] text-slate-400">
                  ※記録条件外（{ineligibleReason ?? '条件外'}）のため最高点は更新されません
                </div>
              )}
            </div>

            {/* 5-Slot High Score Table */}
            <div className="mt-4">
              <div className="mb-2 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold tracking-wider text-amber-300">
                <Trophy className="h-3.5 w-3.5" />
                <span>最高スコア表（フルオート・通常 / TAは3分 / CUSTOMはHARD合計超）</span>
                {hud.scoreRecordEligible && hud.score > 0 && saveStatus !== 'idle' && (
                  <span
                    className={`border px-1.5 py-0.5 text-[9px] font-bold ${
                      saveStatus === 'saved'
                        ? 'border-emerald-400/55 bg-emerald-500/15 text-emerald-200'
                        : saveStatus === 'saving'
                        ? 'border-sky-400/50 bg-sky-500/15 text-sky-200'
                        : saveStatus === 'not_in_top_5' || saveStatus === 'not_saved'
                        ? 'border-amber-400/50 bg-amber-500/12 text-amber-200'
                        : 'border-slate-500/60 bg-slate-800 text-slate-300'
                    }`}
                  >
                    {saveStatus === 'saved'
                      ? 'ランキングに登録されました'
                      : saveStatus === 'saving'
                      ? 'API送信中'
                      : saveStatus === 'not_in_top_5'
                      ? '圏外（上位5位外）のためランキング未更新'
                      : saveStatus === 'not_saved'
                      ? 'ランキング未更新'
                      : 'オフライン保存'}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                {SCORE_TABLE_SLOTS.map((slot) => {
                  const val = hud.highScores[slot.key];
                  const isCurrent = activeScoreSlotKey === slot.key;
                  return (
                    <div
                      key={slot.key}
                      className={`border px-2 py-1.5 text-center ${
                        isCurrent
                          ? 'border-amber-400/75 bg-amber-500/12'
                          : 'border-white/12 bg-slate-900/70'
                      }`}
                    >
                      <div className={`text-[10px] font-semibold whitespace-nowrap ${slot.accent}`}>
                        {slot.shortLabel}
                      </div>
                      <div className={`mt-0.5 font-mono text-xs font-bold tabular-nums ${val === null ? 'text-slate-500' : 'text-white'}`}>
                        {val === null ? '---' : val.toLocaleString()}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                data-gp-item="gameover-retry"
                data-gp-kind="action"
                data-gp-default="true"
                onClick={() => engineRef.current?.startGame(hud.difficulty)}
                className="flex flex-1 items-center justify-center gap-2 bg-amber-400 px-6 py-3 font-display text-base font-bold text-slate-950 transition-colors hover:bg-amber-300 whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                もう一度プレイ
              </button>
              <button
                type="button"
                data-gp-item="gameover-title"
                data-gp-kind="action"
                onClick={() => engineRef.current?.returnToTitle()}
                className="flex-1 border border-white/25 bg-slate-900 px-6 py-3 text-sm font-medium text-white transition-colors hover:border-white/50 whitespace-nowrap"
              >
                タイトル・設定へ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slim Gamepad Menu Legend when a gamepad is connected on menus/modals */}
      {hud.gamepadConnected && gpMenuScope !== null && (
        <div className="pointer-events-none fixed inset-x-0 bottom-2.5 z-50 flex justify-center px-4">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border border-amber-400/45 bg-slate-950/90 px-4 py-1 text-[11px] text-amber-100">
            <span className="flex items-center gap-1 font-semibold text-amber-300">
              <Gamepad2 className="h-3.5 w-3.5" />
              パッド操作中
            </span>
            <span>Lスティック / 十字：項目選択</span>
            <span>A：ON / 増(+) / 決定</span>
            <span>B：OFF / 減(-) / 戻る</span>
          </div>
        </div>
      )}
    </div>
  );
}
