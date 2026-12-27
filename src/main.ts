import './style.css';
import { createJiaobeiAssets } from './geometry/JiaobeiGeometry';
import { TempleScene } from './scene/TempleScene';
import { PhysicsWorld, type BodyTransform, type HoldMode } from './physics/PhysicsWorld';
import { evaluateThrow, type ThrowResult } from './logic/OutcomeDetector';
import { WoodAudioEngine } from './audio/WoodAudioEngine';
import { HudController } from './ui/HudController';

type AppState = 'ready' | 'charging' | 'throwing' | 'settled';

const HOLD_MODE_STORAGE_KEY = 'jiaobei_hold_mode_v1';

function loadHoldMode(): HoldMode {
  try {
    const saved = window.localStorage.getItem(HOLD_MODE_STORAGE_KEY);
    if (saved === 'clasp' || saved === 'tray') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'clasp';
}

function saveHoldMode(mode: HoldMode): void {
  try {
    window.localStorage.setItem(HOLD_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors
  }
}

interface JiaobeiDebugHook {
  getState: () => AppState;
  getHoldMode: () => HoldMode;
  getChargeLevel: () => number;
  getLastResult: () => ThrowResult | null;
  getTransforms: () => [BodyTransform, BodyTransform];
}

declare global {
  interface Window {
    __jiaobeiDebug?: JiaobeiDebugHook;
  }
}

function renderFatalError(container: HTMLElement | null, error: unknown): void {
  const message =
    error instanceof Error ? error.message : '未知錯誤（可能是瀏覽器不支援 WebGL 或 WebAssembly）';
  const target = container ?? document.body;

  const panel = document.createElement('div');
  panel.setAttribute('role', 'alert');
  panel.style.cssText = [
    'position: fixed',
    'inset: 0',
    'z-index: 100',
    'display: flex',
    'align-items: center',
    'justify-content: center',
    'padding: 24px',
    'background: radial-gradient(circle at 50% 40%, #2a1c16 0%, #16110e 100%)',
    'color: #f5efe6',
    'font-family: "Noto Serif TC", Georgia, serif',
    'text-align: center',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width: 420px',
    'padding: 28px 24px',
    'border-radius: 16px',
    'background: rgba(22, 17, 14, 0.92)',
    'border: 1px solid rgba(212, 163, 89, 0.45)',
    'box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65)',
  ].join(';');

  const title = document.createElement('h2');
  title.textContent = '無法啟動 3D 擲筊場景';
  title.style.cssText = 'margin: 0 0 10px; font-size: 20px; color: #ebd096; letter-spacing: 0.1em;';

  const desc = document.createElement('p');
  desc.textContent =
    '請確認瀏覽器已啟用 WebGL 與 WebAssembly，並嘗試重新整理頁面。';
  desc.style.cssText = 'margin: 0 0 12px; font-size: 14px; line-height: 1.7; color: rgba(245, 239, 230, 0.8);';

  const detail = document.createElement('p');
  detail.textContent = message;
  detail.style.cssText =
    'margin: 0; font-size: 12px; color: rgba(245, 239, 230, 0.55); word-break: break-word;';

  card.append(title, desc, detail);
  panel.append(card);
  target.append(panel);
}

async function bootstrap(): Promise<void> {
  const container = document.getElementById('canvas-container');
  if (!container) {
    renderFatalError(null, new Error('找不到 #canvas-container 容器元素'));
    return;
  }

  let scene: TempleScene | null = null;
  let physics: PhysicsWorld | null = null;
  let rafId: number | null = null;

  try {
    const assets = createJiaobeiAssets();
    scene = new TempleScene(container, assets);
    physics = await PhysicsWorld.create(assets.hullSegments);
    const audio = new WoodAudioEngine();

    physics.setOnImpact((impact) => {
      audio.playImpact(impact.kind, impact.intensity);
    });

    let state: AppState = 'ready';
    let holdMode: HoldMode = loadHoldMode();
    let chargeLevel = 0;
    let lastResult: ThrowResult | null = null;

    const activeScene = scene;
    const activePhysics = physics;

    const hud = new HudController({
      onChargeChange(charging, level) {
        audio.unlock();
        chargeLevel = charging ? level : 0;
        if (state !== 'throwing') {
          state = charging ? 'charging' : 'ready';
        }
      },
      onThrow(power) {
        audio.unlock();
        hud.hideResult();
        chargeLevel = 0;
        lastResult = null;
        state = 'throwing';
        hud.setState('throwing');
        activeScene.syncTray(false, activePhysics.getTrayTransform());
        activeScene.setThrowingCamera();
        activePhysics.throwBlocks(power, holdMode);
      },
      onPrepareReady() {
        hud.hideResult();
        chargeLevel = 0;
        state = 'ready';
        hud.setState('ready');
        activePhysics.setReadyPose(0, 0, holdMode);
        activeScene.syncBlocks(activePhysics.getTransforms());
        activeScene.syncTray(holdMode === 'tray', activePhysics.getTrayTransform());
        activeScene.resetCamera();
      },
      onResetCamera() {
        activeScene.resetCamera();
      },
      onToggleMute() {
        const nextMuted = !audio.isMuted();
        audio.setMuted(nextMuted);
        return nextMuted;
      },
      onToggleHoldMode() {
        holdMode = holdMode === 'clasp' ? 'tray' : 'clasp';
        saveHoldMode(holdMode);
        if (state === 'settled') {
          hud.hideResult();
          chargeLevel = 0;
          state = 'ready';
          hud.setState('ready');
          activeScene.resetCamera();
        }
        return holdMode;
      },
    });

    // Initial ready pose
    activePhysics.setReadyPose(0, 0, holdMode);
    activeScene.syncBlocks(activePhysics.getTransforms());
    activeScene.syncTray(holdMode === 'tray', activePhysics.getTrayTransform());
    hud.setMuted(audio.isMuted());
    hud.setHoldMode(holdMode);

    // Lightweight read-only debug hook for verification
    window.__jiaobeiDebug = {
      getState: () => state,
      getHoldMode: () => holdMode,
      getChargeLevel: () => chargeLevel,
      getLastResult: () => lastResult,
      getTransforms: () => activePhysics.getTransforms(),
    };

    const startTime = performance.now();
    let lastFrameTime = startTime;

    const frame = (now: number) => {
      const dt = Math.min(Math.max((now - lastFrameTime) / 1000, 0), 0.05);
      lastFrameTime = now;
      const elapsedSec = (now - startTime) / 1000;

      if (state === 'ready' || state === 'charging') {
        activePhysics.setReadyPose(elapsedSec, state === 'charging' ? chargeLevel : 0, holdMode);
        activeScene.syncBlocks(activePhysics.getTransforms());
        activeScene.syncTray(holdMode === 'tray', activePhysics.getTrayTransform());
        activeScene.update(dt, elapsedSec);
      } else if (state === 'throwing') {
        activePhysics.step(dt);
        const transforms = activePhysics.getTransforms();
        activeScene.syncBlocks(transforms);
        activeScene.syncTray(false, activePhysics.getTrayTransform());
        activeScene.update(dt, elapsedSec);

        if (activePhysics.isSettled()) {
          state = 'settled';
          const result = evaluateThrow(transforms[0].quaternion, transforms[1].quaternion);
          lastResult = result;
          hud.setState('settled');
          hud.showResult(result);
          activeScene.focusOnBlocks(transforms);
        }
      } else {
        activeScene.syncTray(false, activePhysics.getTrayTransform());
        activeScene.update(dt, elapsedSec);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    window.addEventListener('beforeunload', () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      activePhysics.dispose();
      activeScene.dispose();
    });
  } catch (err) {
    console.error('Failed to initialize Jiaobei simulator:', err);
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
    }
    physics?.dispose();
    scene?.dispose();
    renderFatalError(container, err);
  }
}

void bootstrap();
