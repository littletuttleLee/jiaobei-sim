import type { BlockFace, ThrowOutcomeType, ThrowResult } from '../logic/OutcomeDetector';
import type { HoldMode } from '../physics/PhysicsWorld';

export interface HistoryEntry {
  id: string;
  timestamp: number;
  wish: string;
  result: ThrowResult;
}

export interface HudCallbacks {
  onThrow: (power: number) => void;
  onChargeChange: (charging: boolean, chargeLevel: number) => void;
  onResetCamera: () => void;
  onToggleMute: () => boolean;
  onToggleHoldMode: () => HoldMode;
  onPrepareReady: () => void;
}

type HudState = 'ready' | 'charging' | 'throwing' | 'settled';

const HISTORY_STORAGE_KEY = 'jiaobei_history_v1';
const MAX_HISTORY_ENTRIES = 200;
const CHARGE_HOLD_THRESHOLD_MS = 160;
const CHARGE_CYCLE_MS = 1100;
const MIN_CHARGE_LEVEL = 0.15;
const MAX_CHARGE_LEVEL = 1.0;

const FACE_LABELS: Record<BlockFace, string> = {
  yang: '陽面（平）',
  yin: '陰面（凸）',
  standing: '側立',
};

const HOLD_MODE_LABELS: Record<HoldMode, string> = {
  clasp: '對拿',
  tray: '盤捧',
};

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`HudController: missing required DOM element #${id}`);
  }
  return el as T;
}

function formatTimestamp(ts: number): string {
  try {
    return new Intl.DateTimeFormat('zh-Hant-TW', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(ts));
  } catch {
    const d = new Date(ts);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}

function formatFaces(faces: [BlockFace, BlockFace]): string {
  return `${FACE_LABELS[faces[0]]} · ${FACE_LABELS[faces[1]]}`;
}

export class HudController {
  private readonly callbacks: HudCallbacks;
  private state: HudState = 'ready';
  private history: HistoryEntry[] = [];
  private drawerOpen = false;

  // Press & charge tracking
  private activeInputSource: 'pointer' | 'keyboard' | null = null;
  private pressStartTime = 0;
  private isCharging = false;
  private currentChargeLevel = MIN_CHARGE_LEVEL;
  private chargeRafId: number | null = null;

  // DOM references
  private readonly hudRoot: HTMLElement;
  private readonly btnHoldMode: HTMLButtonElement;
  private readonly holdModePill: HTMLElement;
  private readonly btnMute: HTMLButtonElement;
  private readonly muteLabel: HTMLElement;
  private readonly btnResetCam: HTMLButtonElement;
  private readonly btnHistory: HTMLButtonElement;
  private readonly historyCountBadge: HTMLElement;

  private readonly resultOverlay: HTMLElement;
  private readonly resultCard: HTMLElement;
  private readonly resultSealText: HTMLElement;
  private readonly resultFaces: HTMLElement;
  private readonly resultSubtitle: HTMLElement;
  private readonly resultDescription: HTMLElement;
  private readonly resultWish: HTMLElement;
  private readonly btnThrowAgain: HTMLButtonElement;
  private readonly btnCloseResult: HTMLButtonElement;

  private readonly wishInput: HTMLInputElement;
  private readonly btnClearWish: HTMLButtonElement;
  private readonly btnThrow: HTMLButtonElement;
  private readonly throwBtnText: HTMLElement;
  private readonly chargeFill: HTMLElement;
  private readonly chargeLabel: HTMLElement;

  private readonly historyBackdrop: HTMLElement;
  private readonly historyDrawer: HTMLElement;
  private readonly btnCloseHistory: HTMLButtonElement;
  private readonly btnClearHistory: HTMLButtonElement;
  private readonly historyEmpty: HTMLElement;
  private readonly historyList: HTMLUListElement;

  private readonly statTotal: HTMLElement;
  private readonly statCurrentStreak: HTMLElement;
  private readonly statBestStreak: HTMLElement;
  private readonly distNums: Record<ThrowOutcomeType, HTMLElement>;
  private readonly distBars: Record<ThrowOutcomeType, HTMLElement>;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;

    this.hudRoot = getRequiredElement<HTMLElement>('hud-root');
    this.btnHoldMode = getRequiredElement<HTMLButtonElement>('btn-hold-mode');
    this.holdModePill = getRequiredElement<HTMLElement>('hold-mode-pill');
    this.btnMute = getRequiredElement<HTMLButtonElement>('btn-mute');
    this.muteLabel = getRequiredElement<HTMLElement>('mute-label');
    this.btnResetCam = getRequiredElement<HTMLButtonElement>('btn-reset-cam');
    this.btnHistory = getRequiredElement<HTMLButtonElement>('btn-history');
    this.historyCountBadge = getRequiredElement<HTMLElement>('history-count-badge');

    this.resultOverlay = getRequiredElement<HTMLElement>('result-overlay');
    this.resultCard = getRequiredElement<HTMLElement>('result-card');
    this.resultSealText = getRequiredElement<HTMLElement>('result-seal-text');
    this.resultFaces = getRequiredElement<HTMLElement>('result-faces');
    this.resultSubtitle = getRequiredElement<HTMLElement>('result-subtitle');
    this.resultDescription = getRequiredElement<HTMLElement>('result-description');
    this.resultWish = getRequiredElement<HTMLElement>('result-wish');
    this.btnThrowAgain = getRequiredElement<HTMLButtonElement>('btn-throw-again');
    this.btnCloseResult = getRequiredElement<HTMLButtonElement>('btn-close-result');

    this.wishInput = getRequiredElement<HTMLInputElement>('wish-input');
    this.btnClearWish = getRequiredElement<HTMLButtonElement>('btn-clear-wish');
    this.btnThrow = getRequiredElement<HTMLButtonElement>('btn-throw');
    this.throwBtnText = getRequiredElement<HTMLElement>('throw-btn-text');
    this.chargeFill = getRequiredElement<HTMLElement>('charge-fill');
    this.chargeLabel = getRequiredElement<HTMLElement>('charge-label');

    this.historyBackdrop = getRequiredElement<HTMLElement>('history-backdrop');
    this.historyDrawer = getRequiredElement<HTMLElement>('history-drawer');
    this.btnCloseHistory = getRequiredElement<HTMLButtonElement>('btn-close-history');
    this.btnClearHistory = getRequiredElement<HTMLButtonElement>('btn-clear-history');
    this.historyEmpty = getRequiredElement<HTMLElement>('history-empty');
    this.historyList = getRequiredElement<HTMLUListElement>('history-list');

    this.statTotal = getRequiredElement<HTMLElement>('stat-total');
    this.statCurrentStreak = getRequiredElement<HTMLElement>('stat-current-streak');
    this.statBestStreak = getRequiredElement<HTMLElement>('stat-best-streak');

    this.distNums = {
      sheng: getRequiredElement<HTMLElement>('dist-num-sheng'),
      xiao: getRequiredElement<HTMLElement>('dist-num-xiao'),
      yin: getRequiredElement<HTMLElement>('dist-num-yin'),
      li: getRequiredElement<HTMLElement>('dist-num-li'),
    };
    this.distBars = {
      sheng: getRequiredElement<HTMLElement>('dist-bar-sheng'),
      xiao: getRequiredElement<HTMLElement>('dist-bar-xiao'),
      yin: getRequiredElement<HTMLElement>('dist-bar-yin'),
      li: getRequiredElement<HTMLElement>('dist-bar-li'),
    };

    this.history = this.loadHistory();
    this.renderHistoryAndStats();
    this.bindEvents();
    this.setState('ready');
  }

  public setState(state: HudState): void {
    this.state = state;
    this.hudRoot.dataset.state = state;

    if (state === 'throwing') {
      this.btnThrow.disabled = true;
      this.throwBtnText.textContent = '擲 筊 中…';
      this.resetChargeVisuals();
    } else if (state === 'charging') {
      this.btnThrow.disabled = false;
      this.throwBtnText.textContent = '蓄 力 中';
    } else {
      this.btnThrow.disabled = false;
      this.throwBtnText.textContent = '擲 筊';
      this.resetChargeVisuals();
    }
  }

  public showResult(result: ThrowResult): void {
    const wish = this.getWish();

    this.resultCard.dataset.outcome = result.type;
    this.resultSealText.textContent = result.title;
    this.resultFaces.textContent = formatFaces(result.faces);
    this.resultSubtitle.textContent = result.subtitle;
    this.resultDescription.textContent = result.description;

    if (wish.length > 0) {
      this.resultWish.textContent = `所求：${wish}`;
      this.resultWish.hidden = false;
    } else {
      this.resultWish.textContent = '';
      this.resultWish.hidden = true;
    }

    this.resultOverlay.classList.add('is-visible');
    this.resultOverlay.setAttribute('aria-hidden', 'false');

    const entry: HistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      wish,
      result,
    };
    this.history.unshift(entry);
    if (this.history.length > MAX_HISTORY_ENTRIES) {
      this.history.length = MAX_HISTORY_ENTRIES;
    }
    this.saveHistory();
    this.renderHistoryAndStats();
  }

  public hideResult(): void {
    this.resultOverlay.classList.remove('is-visible');
    this.resultOverlay.setAttribute('aria-hidden', 'true');
  }

  public getWish(): string {
    return this.wishInput.value.trim();
  }

  public setMuted(muted: boolean): void {
    this.btnMute.setAttribute('aria-pressed', muted ? 'true' : 'false');
    this.muteLabel.textContent = muted ? '靜音' : '音效';
  }

  public setHoldMode(mode: HoldMode): void {
    this.btnHoldMode.dataset.holdMode = mode;
    this.holdModePill.textContent = HOLD_MODE_LABELS[mode];
    this.btnHoldMode.title =
      mode === 'clasp'
        ? '目前：筊對著拿（點擊切換為盤上捧筊）'
        : '目前：盤上捧筊（點擊切換為筊對著拿）';
  }

  private bindEvents(): void {
    // Top bar controls
    this.btnHoldMode.addEventListener('click', () => {
      const nextMode = this.callbacks.onToggleHoldMode();
      this.setHoldMode(nextMode);
    });

    this.btnMute.addEventListener('click', () => {
      const muted = this.callbacks.onToggleMute();
      this.setMuted(muted);
    });

    this.btnResetCam.addEventListener('click', () => {
      this.callbacks.onResetCamera();
    });

    this.btnHistory.addEventListener('click', () => {
      this.setDrawerOpen(!this.drawerOpen);
    });

    this.btnCloseHistory.addEventListener('click', () => {
      this.setDrawerOpen(false);
    });

    this.historyBackdrop.addEventListener('click', () => {
      this.setDrawerOpen(false);
    });

    this.btnClearHistory.addEventListener('click', () => {
      this.history = [];
      this.saveHistory();
      this.renderHistoryAndStats();
    });

    // Result card actions
    const prepareAgain = () => {
      this.hideResult();
      this.callbacks.onPrepareReady();
    };
    this.btnThrowAgain.addEventListener('click', prepareAgain);
    this.btnCloseResult.addEventListener('click', prepareAgain);

    // Wish input clear button
    this.wishInput.addEventListener('input', () => {
      this.btnClearWish.hidden = this.wishInput.value.length === 0;
    });

    this.btnClearWish.addEventListener('click', () => {
      this.wishInput.value = '';
      this.btnClearWish.hidden = true;
      this.wishInput.focus();
    });

    // Throw button pointer interaction
    this.btnThrow.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      this.beginPress('pointer');
    });

    window.addEventListener('pointerup', () => {
      if (this.activeInputSource === 'pointer') {
        this.endPress();
      }
    });

    window.addEventListener('pointercancel', () => {
      if (this.activeInputSource === 'pointer') {
        this.cancelPress();
      }
    });

    // Keyboard interaction (Space to throw/charge, Escape to close drawer/result)
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.drawerOpen) {
          this.setDrawerOpen(false);
        } else if (this.resultOverlay.classList.contains('is-visible')) {
          this.hideResult();
          this.callbacks.onPrepareReady();
        }
        return;
      }

      if (e.code !== 'Space' || e.repeat) return;
      if (this.drawerOpen || this.isTypingInField(e.target)) return;

      e.preventDefault();
      this.beginPress('keyboard');
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && this.activeInputSource === 'keyboard') {
        e.preventDefault();
        this.endPress();
      }
    });

    window.addEventListener('blur', () => {
      if (this.activeInputSource !== null) {
        this.cancelPress();
      }
    });
  }

  private isTypingInField(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
  }

  private beginPress(source: 'pointer' | 'keyboard'): void {
    if (this.state === 'throwing' || this.activeInputSource !== null) return;

    if (this.state === 'settled') {
      this.hideResult();
      this.callbacks.onPrepareReady();
    }

    this.activeInputSource = source;
    this.pressStartTime = performance.now();
    this.isCharging = false;
    this.currentChargeLevel = MIN_CHARGE_LEVEL;

    const tick = (now: number) => {
      if (this.activeInputSource === null) return;

      const elapsed = now - this.pressStartTime;
      if (elapsed >= CHARGE_HOLD_THRESHOLD_MS) {
        if (!this.isCharging) {
          this.isCharging = true;
          this.setState('charging');
        }
        const phase = (elapsed - CHARGE_HOLD_THRESHOLD_MS) / CHARGE_CYCLE_MS;
        const wave = 0.5 - 0.5 * Math.cos(phase * Math.PI);
        const level = MIN_CHARGE_LEVEL + wave * (MAX_CHARGE_LEVEL - MIN_CHARGE_LEVEL);
        this.currentChargeLevel = level;
        this.updateChargeVisuals(level);
        this.callbacks.onChargeChange(true, level);
      }

      this.chargeRafId = requestAnimationFrame(tick);
    };

    this.chargeRafId = requestAnimationFrame(tick);
  }

  private endPress(): void {
    if (this.activeInputSource === null) return;

    const heldMs = performance.now() - this.pressStartTime;
    const wasCharging = this.isCharging;
    const chargedLevel = this.currentChargeLevel;

    this.stopChargeLoop();
    this.activeInputSource = null;
    this.isCharging = false;
    this.resetChargeVisuals();
    this.callbacks.onChargeChange(false, 0);

    const power =
      heldMs < CHARGE_HOLD_THRESHOLD_MS || !wasCharging
        ? 0.45 + Math.random() * 0.2
        : chargedLevel;

    this.callbacks.onThrow(power);
  }

  private cancelPress(): void {
    if (this.activeInputSource === null) return;

    this.stopChargeLoop();
    this.activeInputSource = null;
    this.isCharging = false;
    this.resetChargeVisuals();
    this.callbacks.onChargeChange(false, 0);
    if (this.state === 'charging') {
      this.setState('ready');
    }
  }

  private stopChargeLoop(): void {
    if (this.chargeRafId !== null) {
      cancelAnimationFrame(this.chargeRafId);
      this.chargeRafId = null;
    }
  }

  private updateChargeVisuals(level: number): void {
    const pct = Math.round(level * 100);
    this.chargeFill.style.width = `${pct}%`;
    this.chargeLabel.textContent = `蓄力 ${pct}%`;
    this.chargeLabel.hidden = false;
  }

  private resetChargeVisuals(): void {
    this.chargeFill.style.width = '0%';
    this.chargeLabel.hidden = true;
  }

  private setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    this.historyDrawer.classList.toggle('is-open', open);
    this.historyBackdrop.classList.toggle('is-open', open);
    this.historyDrawer.setAttribute('aria-hidden', open ? 'false' : 'true');
    this.historyBackdrop.setAttribute('aria-hidden', open ? 'false' : 'true');
    this.btnHistory.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  private loadHistory(): HistoryEntry[] {
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is HistoryEntry =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as HistoryEntry).id === 'string' &&
          typeof (item as HistoryEntry).timestamp === 'number' &&
          typeof (item as HistoryEntry).wish === 'string' &&
          typeof (item as HistoryEntry).result === 'object' &&
          (item as HistoryEntry).result !== null &&
          typeof (item as HistoryEntry).result.type === 'string'
      );
    } catch {
      return [];
    }
  }

  private saveHistory(): void {
    try {
      window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.history));
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }

  private renderHistoryAndStats(): void {
    const total = this.history.length;

    // Badge
    this.historyCountBadge.textContent = String(total);
    this.historyCountBadge.hidden = total === 0;
    this.btnClearHistory.disabled = total === 0;

    // Counts & streaks
    const counts: Record<ThrowOutcomeType, number> = {
      sheng: 0,
      xiao: 0,
      yin: 0,
      li: 0,
    };

    let currentStreak = 0;
    let streakBroken = false;
    let bestStreak = 0;
    let runningStreak = 0;

    for (const entry of this.history) {
      const t = entry.result.type;
      if (t in counts) {
        counts[t] += 1;
      }

      if (!streakBroken) {
        if (t === 'sheng') {
          currentStreak += 1;
        } else {
          streakBroken = true;
        }
      }

      if (t === 'sheng') {
        runningStreak += 1;
        if (runningStreak > bestStreak) {
          bestStreak = runningStreak;
        }
      } else {
        runningStreak = 0;
      }
    }

    this.statTotal.textContent = String(total);
    this.statCurrentStreak.textContent = String(currentStreak);
    this.statBestStreak.textContent = String(bestStreak);

    const outcomes: ThrowOutcomeType[] = ['sheng', 'xiao', 'yin', 'li'];
    for (const key of outcomes) {
      const count = counts[key];
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      this.distNums[key].textContent = `${count} 次 (${pct}%)`;
      this.distBars[key].style.width = `${pct}%`;
    }

    // List
    this.historyEmpty.hidden = total > 0;
    this.historyList.innerHTML = '';

    const fragment = document.createDocumentFragment();
    for (const entry of this.history) {
      const li = document.createElement('li');
      li.className = 'history-item';

      const seal = document.createElement('div');
      seal.className = 'history-seal';
      seal.dataset.outcome = entry.result.type;
      seal.textContent = entry.result.title;

      const body = document.createElement('div');
      body.className = 'history-item-body';

      const top = document.createElement('div');
      top.className = 'history-item-top';

      const subtitle = document.createElement('span');
      subtitle.className = 'history-item-subtitle';
      subtitle.textContent = entry.result.subtitle;

      const time = document.createElement('time');
      time.className = 'history-item-time';
      time.textContent = formatTimestamp(entry.timestamp);

      top.append(subtitle, time);

      const wishEl = document.createElement('div');
      wishEl.className = 'history-item-wish';
      if (entry.wish.length > 0) {
        wishEl.textContent = entry.wish;
      } else {
        wishEl.classList.add('is-empty');
        wishEl.textContent = '（心中默念）';
      }

      body.append(top, wishEl);
      li.append(seal, body);
      fragment.append(li);
    }

    this.historyList.append(fragment);
  }
}
