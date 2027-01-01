import { useEffect, useRef } from 'react';

export type GamepadMenuScope = 'title' | 'stage' | 'settings' | 'scoreboard' | 'pause' | 'gameover' | null;

type Dir = 'up' | 'down' | 'left' | 'right';

export interface UseGamepadMenuOptions {
  activeScope: GamepadMenuScope;
  gamepadConnected: boolean;
  activeGamepadIndex: number | null;
  deadzone: number;
  onNavigate?: () => void;
  onItemButton: (itemId: string, kind: string, btn: 'a' | 'b', el: HTMLElement) => void;
  onBack: () => void;
}

const STICK_INITIAL_DELAY_MS = 300;
const STICK_REPEAT_MS = 140;
const BTN_INITIAL_DELAY_MS = 300;
const BTN_REPEAT_MS = 70;

function getScopeItems(scope: string): HTMLElement[] {
  const container = document.querySelector<HTMLElement>(`[data-gp-scope="${scope}"]`);
  if (!container) return [];
  const raw = Array.from(container.querySelectorAll<HTMLElement>('[data-gp-item]'));
  return raw.filter((el) => {
    if ((el as HTMLButtonElement).disabled) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function clearAllFocus(): void {
  document.querySelectorAll<HTMLElement>('[data-gp-focused="true"]').forEach((el) => {
    el.removeAttribute('data-gp-focused');
  });
}

function pickNextElement(items: HTMLElement[], current: HTMLElement, dir: Dir): HTMLElement | null {
  if (items.length <= 1) return null;
  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of items) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let cross = 0;
    if (dir === 'right') {
      if (dx <= 6) continue;
      primary = dx;
      cross = Math.abs(dy);
    } else if (dir === 'left') {
      if (dx >= -6) continue;
      primary = -dx;
      cross = Math.abs(dy);
    } else if (dir === 'down') {
      if (dy <= 6) continue;
      primary = dy;
      cross = Math.abs(dx);
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      cross = Math.abs(dx);
    }

    // Strongly prefer items aligned on the same row/column
    const score = primary + cross * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

function readActiveGamepad(preferredIndex: number | null): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  if (preferredIndex !== null) {
    const p = pads[preferredIndex];
    if (p && p.connected) return p;
  }
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (p && p.connected) return p;
  }
  return null;
}

export function useGamepadMenu(options: UseGamepadMenuOptions): void {
  const optsRef = useRef(options);
  optsRef.current = options;

  const focusedIdByScopeRef = useRef<Record<string, string>>({});
  const lastScopeRef = useRef<GamepadMenuScope>(null);
  const waitReleaseRef = useRef<{ a: boolean; b: boolean; dir: boolean }>({
    a: false,
    b: false,
    dir: false,
  });

  useEffect(() => {
    const { activeScope, gamepadConnected } = options;

    if (!activeScope || !gamepadConnected) {
      clearAllFocus();
      lastScopeRef.current = activeScope;
      return;
    }

    const applyFocusById = (scope: string, targetId?: string): HTMLElement | null => {
      const items = getScopeItems(scope);
      if (items.length === 0) return null;

      let chosen: HTMLElement | undefined;
      if (targetId) {
        chosen = items.find((el) => el.dataset.gpItem === targetId);
      }
      if (!chosen) {
        const saved = focusedIdByScopeRef.current[scope];
        if (saved) chosen = items.find((el) => el.dataset.gpItem === saved);
      }
      if (!chosen) {
        chosen = items.find((el) => el.dataset.gpDefault === 'true') ?? items[0];
      }

      clearAllFocus();
      chosen.setAttribute('data-gp-focused', 'true');
      const id = chosen.dataset.gpItem ?? '';
      if (id) focusedIdByScopeRef.current[scope] = id;
      chosen.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return chosen;
    };

    // Guard held buttons when switching scopes (e.g., dying with A held or opening a modal with A)
    const scopeChanged = lastScopeRef.current !== activeScope;
    lastScopeRef.current = activeScope;

    const initialGp = readActiveGamepad(optsRef.current.activeGamepadIndex);
    if (scopeChanged && initialGp) {
      waitReleaseRef.current = {
        a: Boolean(initialGp.buttons[0]?.pressed),
        b: Boolean(initialGp.buttons[1]?.pressed),
        dir: false,
      };
    }

    // Apply initial focus after DOM settles
    const initTimer = window.setTimeout(() => {
      if (optsRef.current.activeScope === activeScope && optsRef.current.gamepadConnected) {
        applyFocusById(activeScope);
      }
    }, 0);

    let rafId = 0;
    let lastDir: Dir | null = null;
    let nextDirAt = 0;
    let prevA = waitReleaseRef.current.a;
    let prevB = waitReleaseRef.current.b;
    let nextAAt = 0;
    let nextBAt = 0;

    const loop = (now: number) => {
      const opts = optsRef.current;
      if (!opts.activeScope || !opts.gamepadConnected) {
        clearAllFocus();
        return;
      }

      const gp = readActiveGamepad(opts.activeGamepadIndex);
      if (gp) {
        // Ensure a valid focused element exists inside current scope
        const items = getScopeItems(opts.activeScope);
        let current = items.find((el) => el.getAttribute('data-gp-focused') === 'true') ?? null;
        if (!current && items.length > 0) {
          current = applyFocusById(opts.activeScope);
        }

        // Read Left Stick + D-pad direction
        const dz = Math.max(0.32, opts.deadzone);
        const ax = gp.axes[0] ?? 0;
        const ay = gp.axes[1] ?? 0;
        const dUp = Boolean(gp.buttons[12]?.pressed);
        const dDown = Boolean(gp.buttons[13]?.pressed);
        const dLeft = Boolean(gp.buttons[14]?.pressed);
        const dRight = Boolean(gp.buttons[15]?.pressed);

        let dir: Dir | null = null;
        if (dUp) dir = 'up';
        else if (dDown) dir = 'down';
        else if (dLeft) dir = 'left';
        else if (dRight) dir = 'right';
        else if (Math.abs(ax) > dz || Math.abs(ay) > dz) {
          if (Math.abs(ax) >= Math.abs(ay)) {
            dir = ax > 0 ? 'right' : 'left';
          } else {
            dir = ay > 0 ? 'down' : 'up';
          }
        }

        if (dir) {
          const shouldMove = dir !== lastDir || now >= nextDirAt;
          if (shouldMove && current) {
            const next = pickNextElement(items, current, dir);
            if (next) {
              clearAllFocus();
              next.setAttribute('data-gp-focused', 'true');
              const id = next.dataset.gpItem ?? '';
              if (id) focusedIdByScopeRef.current[opts.activeScope] = id;
              next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
              opts.onNavigate?.();
            }
            nextDirAt = now + (dir !== lastDir ? STICK_INITIAL_DELAY_MS : STICK_REPEAT_MS);
            lastDir = dir;
          }
        } else {
          lastDir = null;
        }

        // Read A (buttons[0]) & B (buttons[1])
        const aPressed = Boolean(gp.buttons[0]?.pressed);
        const bPressed = Boolean(gp.buttons[1]?.pressed);

        if (!aPressed) waitReleaseRef.current.a = false;
        if (!bPressed) waitReleaseRef.current.b = false;

        const activeEl = items.find((el) => el.getAttribute('data-gp-focused') === 'true') ?? current;
        const activeId = activeEl?.dataset.gpItem ?? '';
        const activeKind = activeEl?.dataset.gpKind ?? 'action';
        const isRepeatable = activeKind === 'range' || activeKind === 'stepper';

        if (!waitReleaseRef.current.a && aPressed && activeEl && activeId) {
          const edge = !prevA;
          const repeat = isRepeatable && now >= nextAAt;
          if (edge || repeat) {
            opts.onItemButton(activeId, activeKind, 'a', activeEl);
            nextAAt = now + (edge ? BTN_INITIAL_DELAY_MS : BTN_REPEAT_MS);
          }
        }

        if (!waitReleaseRef.current.b && bPressed) {
          const edge = !prevB;
          const repeat = isRepeatable && now >= nextBAt;
          if (edge || repeat) {
            if (activeKind === 'action') {
              if (edge) opts.onBack();
            } else if (activeEl && activeId) {
              opts.onItemButton(activeId, activeKind, 'b', activeEl);
            }
            nextBAt = now + (edge ? BTN_INITIAL_DELAY_MS : BTN_REPEAT_MS);
          }
        }

        prevA = aPressed;
        prevB = bPressed;
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => {
      window.clearTimeout(initTimer);
      cancelAnimationFrame(rafId);
      clearAllFocus();
    };
  }, [options.activeScope, options.gamepadConnected]);
}
