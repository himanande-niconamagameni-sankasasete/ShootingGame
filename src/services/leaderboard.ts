import { EMPTY_HIGH_SCORE_TABLE, HighScoreTable } from '../game/types';

export type LeaderboardMode = keyof HighScoreTable;

export interface LeaderboardEntry {
  id?: string;
  mode: LeaderboardMode;
  score: number;
  playerName: string;
  createdAt?: string;
}

export type LeaderboardSource = 'api' | 'local';

export interface LeaderboardFetchResult {
  entries: LeaderboardEntry[];
  source: LeaderboardSource;
}

export interface SaveScoreParams {
  mode: LeaderboardMode;
  score: number;
  playerName?: string;
}

export interface SubmitScoreResult {
  ok: boolean;
  saved: boolean;
  reason?: 'not_in_top_5' | string;
  id?: string;
  source?: LeaderboardSource;
}

export type SaveScoreResult = SubmitScoreResult;

export interface AllModeScoresResult {
  highScores: HighScoreTable;
  entriesByMode: Record<LeaderboardMode, LeaderboardEntry[]>;
  source: 'api' | 'partial' | 'local';
}

export const GAME_ID = 'shooting';
export const LEADERBOARD_MODES: LeaderboardMode[] = [
  'easy',
  'normal',
  'hard',
  'custom',
  'timeattack3m',
];

const SCORES_API_PATH = '/api/scores';
const HIGH_SCORE_TABLE_KEY = 'aethelios_high_scores_v3';
const HIGH_SCORE_COOKIE_NAME = 'aethelios_high_scores_v3';
const PLAYER_NAME_KEY = 'aethelios_player_name_v1';
const REQUEST_TIMEOUT_MS = 5000;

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

function cleanScore(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.round(parsed);
    }
  }
  return null;
}

export function sanitizePlayerName(name?: string): string {
  const trimmed = (name ?? '').trim().slice(0, 20);
  return trimmed.length > 0 ? trimmed : 'PLAYER';
}

export function readPlayerName(): string {
  try {
    const saved = window.localStorage.getItem(PLAYER_NAME_KEY);
    if (saved) return sanitizePlayerName(saved);
  } catch {
    // ignore storage restrictions
  }
  return 'PLAYER';
}

export function writePlayerName(name: string): string {
  const clean = sanitizePlayerName(name);
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch {
    // ignore storage restrictions
  }
  return clean;
}

export function readLocalHighScoreTable(): HighScoreTable {
  const result: HighScoreTable = { ...EMPTY_HIGH_SCORE_TABLE };
  try {
    const cookieTable = readCookie(HIGH_SCORE_COOKIE_NAME);
    const savedTable = cookieTable ?? window.localStorage.getItem(HIGH_SCORE_TABLE_KEY);
    if (savedTable) {
      const parsed = JSON.parse(savedTable) as Partial<HighScoreTable>;
      result.easy = cleanScore(parsed.easy);
      result.normal = cleanScore(parsed.normal);
      result.hard = cleanScore(parsed.hard);
      result.custom = cleanScore(parsed.custom);
      result.timeattack3m = cleanScore(parsed.timeattack3m);
      if (!cookieTable) {
        writeCookie(HIGH_SCORE_COOKIE_NAME, JSON.stringify(result), 365);
      }
    }
  } catch {
    // ignore storage/cookie parse errors
  }
  return result;
}

export function writeLocalHighScoreTable(table: HighScoreTable): void {
  const serialized = JSON.stringify(table);
  writeCookie(HIGH_SCORE_COOKIE_NAME, serialized, 365);
  try {
    window.localStorage.setItem(HIGH_SCORE_TABLE_KEY, serialized);
  } catch {
    // ignore storage errors
  }
}

function updateLocalFallbackScore(mode: LeaderboardMode, score: number): void {
  const current = readLocalHighScoreTable();
  const prev = current[mode];
  if (prev === null || score > prev) {
    current[mode] = score;
    writeLocalHighScoreTable(current);
  }
}

function parseEntriesPayload(payload: unknown, fallbackMode: LeaderboardMode, limit: number): LeaderboardEntry[] | null {
  let rawList: unknown[] | null = null;
  if (Array.isArray(payload)) {
    rawList = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.scores)) rawList = obj.scores;
    else if (Array.isArray(obj.data)) rawList = obj.data;
    else if (Array.isArray(obj.items)) rawList = obj.items;
    else if (Array.isArray(obj.results)) rawList = obj.results;
  }
  if (!rawList) return null;

  const entries: LeaderboardEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const score = cleanScore(rec.score);
    if (score === null) continue;
    const rawName = rec.playerName ?? rec.player_name ?? rec.name;
    const rawCreated = rec.createdAt ?? rec.created_at ?? rec.timestamp;
    const rawMode = rec.mode;
    const mode: LeaderboardMode =
      typeof rawMode === 'string' && (LEADERBOARD_MODES as string[]).includes(rawMode)
        ? (rawMode as LeaderboardMode)
        : fallbackMode;

    entries.push({
      id: rec.id !== undefined ? String(rec.id) : undefined,
      mode,
      score,
      playerName: sanitizePlayerName(typeof rawName === 'string' ? rawName : undefined),
      createdAt: typeof rawCreated === 'string' ? rawCreated : undefined,
    });
  }

  entries.sort((a, b) => b.score - a.score);
  return entries.slice(0, Math.max(1, limit));
}

function createTimeoutController(): { controller: AbortController; clear: () => void } {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return {
    controller,
    clear: () => window.clearTimeout(timer),
  };
}

export async function fetchScores(mode: LeaderboardMode, limit = 10): Promise<LeaderboardFetchResult> {
  const url = `${SCORES_API_PATH}?gameId=${encodeURIComponent(GAME_ID)}&mode=${encodeURIComponent(mode)}&limit=${encodeURIComponent(String(limit))}`;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const { controller, clear } = createTimeoutController();
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: controller.signal,
      });
      const contentType = res.headers.get('content-type') ?? '';
      if (res.ok && contentType.includes('application/json')) {
        const json = await res.json();
        const entries = parseEntriesPayload(json, mode, limit);
        if (entries !== null) {
          if (entries.length > 0) {
            updateLocalFallbackScore(mode, entries[0].score);
          }
          return { entries, source: 'api' };
        }
      }
    } catch {
      // Fall back to Cookie / localStorage below
    } finally {
      clear();
    }
  }

  const local = readLocalHighScoreTable();
  const val = local[mode];
  return {
    entries:
      val !== null
        ? [
            {
              mode,
              score: val,
              playerName: readPlayerName(),
            },
          ]
        : [],
    source: 'local',
  };
}

export async function fetchAllModeScores(limit = 10): Promise<AllModeScoresResult> {
  const results = await Promise.all(
    LEADERBOARD_MODES.map(async (mode) => ({
      mode,
      result: await fetchScores(mode, limit),
    }))
  );

  const highScores: HighScoreTable = { ...EMPTY_HIGH_SCORE_TABLE };
  const entriesByMode: Record<LeaderboardMode, LeaderboardEntry[]> = {
    easy: [],
    normal: [],
    hard: [],
    custom: [],
    timeattack3m: [],
  };

  let apiCount = 0;
  for (const { mode, result } of results) {
    entriesByMode[mode] = result.entries;
    highScores[mode] = result.entries.length > 0 ? result.entries[0].score : null;
    if (result.source === 'api') apiCount += 1;
  }

  const source =
    apiCount === LEADERBOARD_MODES.length
      ? 'api'
      : apiCount > 0
      ? 'partial'
      : 'local';

  return { highScores, entriesByMode, source };
}

export async function saveScore({ mode, score, playerName }: SaveScoreParams): Promise<SubmitScoreResult> {
  const normalizedScore = Math.max(0, Math.round(score));
  const cleanName = sanitizePlayerName(playerName);

  if (normalizedScore <= 0) {
    return { ok: false, saved: false, reason: 'invalid_score', source: 'local' };
  }

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    const { controller, clear } = createTimeoutController();
    try {
      const res = await fetch(SCORES_API_PATH, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          gameId: GAME_ID,
          mode,
          score: normalizedScore,
          playerName: cleanName,
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        throw new Error('Unexpected non-JSON response from /api/scores');
      }

      const data = (await res.json()) as {
        ok?: boolean;
        saved?: boolean;
        reason?: 'not_in_top_5' | string;
        id?: string;
        error?: string;
      };

      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'Failed to submit score');
      }

      const saved = typeof data.saved === 'boolean' ? data.saved : Boolean(data.id);
      if (saved) {
        updateLocalFallbackScore(mode, normalizedScore);
      }

      return {
        ok: true,
        saved,
        reason: data.reason,
        id: data.id,
        source: 'api',
      };
    } catch {
      // Network error / offline / server error -> fall back to Cookie / localStorage below
    } finally {
      clear();
    }
  }

  updateLocalFallbackScore(mode, normalizedScore);
  return {
    ok: false,
    saved: false,
    reason: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'network_error',
    source: 'local',
  };
}

export const submitScore = saveScore;
