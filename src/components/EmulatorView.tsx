import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Cpu,
  FastForward,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { computeMgbaCanvasCrop, computeStageFrameSize } from '../core/canvasLayout';
import { InputManager } from '../core/inputManager';
import { getRomDisplayName } from '../core/librarySort';
import { MgbaBridge } from '../core/mgbaBridge';
import { computeSha256 } from '../core/romMetadata';
import { resolveStateThumbnail } from '../core/stateThumbnail';
import { localDb } from '../sync/localDb';
import { serializeCheatsPayload } from '../sync/syncEngine';
import type {
  AppSettings,
  CheatEntry,
  GbaButton,
  MemoryWatch,
  RomRecord,
  SaveStateRecord,
  SyncBadgeState,
} from '../types';
import { CheatsPanel } from './Panels/CheatsPanel';
import { MemoryEditorPanel } from './Panels/MemoryEditorPanel';
import { SaveStatesPanel } from './Panels/SaveStatesPanel';
import { SettingsPanel } from './Panels/SettingsPanel';
import { StatusHud } from './StatusHud';
import { TouchControls } from './TouchControls';

type ActivePanel = 'states' | 'cheats' | 'memory' | 'settings' | null;

interface EmulatorViewProps {
  rom: RomRecord;
  settings: AppSettings;
  syncState: SyncBadgeState;
  isGoogleSignedIn: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onPersistSave: (gameId: string, saveBytes: Uint8Array) => Promise<void>;
  onPersistState: (record: SaveStateRecord) => Promise<void>;
  onPersistCheats: (
    gameId: string,
    cheats: CheatEntry[],
    watches: MemoryWatch[],
  ) => Promise<void>;
  onSyncNow: (gameId: string) => Promise<void>;
  onNotify?: (message: string) => void;
  onExit: () => Promise<void>;
}

export const EmulatorView: React.FC<EmulatorViewProps> = ({
  rom,
  settings,
  syncState,
  isGoogleSignedIn,
  onUpdateSettings,
  onPersistSave,
  onPersistState,
  onPersistCheats,
  onSyncNow,
  onNotify,
  onExit,
}) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bridgeRef = useRef<MgbaBridge | null>(null);
  const inputRef = useRef<InputManager | null>(null);
  const lastSavedShaRef = useRef<string>('');
  const pausedRef = useRef(false);
  const romRef = useRef(rom);
  romRef.current = rom;

  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [ffToggle, setFfToggle] = useState(false);
  const [ffHeld, setFfHeld] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toolbarHidden, setToolbarHidden] = useState(false);
  const [panel, setPanel] = useState<ActivePanel>(null);
  const [states, setStates] = useState<SaveStateRecord[]>([]);
  const [cheats, setCheats] = useState<CheatEntry[]>([]);
  const [watches, setWatches] = useState<MemoryWatch[]>([]);
  const [hasCustomBios, setHasCustomBios] = useState(false);
  const [connectedGamepads, setConnectedGamepads] = useState<string[]>([]);
  const [frameSize, setFrameSize] = useState<{ w: number; h: number } | null>(null);
  const [canvasCrop, setCanvasCrop] = useState<{ scaleX: number; scaleY: number }>({
    scaleX: 1,
    scaleY: 1,
  });
  const [isPortraitTouch, setIsPortraitTouch] = useState(false);
  const [isPortraitFullWidth, setIsPortraitFullWidth] = useState(false);

  const isTouchDevice =
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches);

  const showTouchControls =
    settings.touchVisibility === 'always' ||
    (settings.touchVisibility === 'auto' && isTouchDevice);

  const flushSaveToLocal = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isRunning) return;
    const saveBytes = bridge.extractSave();
    if (!saveBytes || saveBytes.length === 0) return;
    const sha = await computeSha256(saveBytes);
    if (sha === lastSavedShaRef.current) return;
    lastSavedShaRef.current = sha;
    await onPersistSave(romRef.current.gameId, saveBytes);
  }, [onPersistSave]);

  const capturePauseSnapshot = useCallback(async () => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isRunning) return;
    const data = bridge.captureAutoSaveState();
    if (data && data.length > 0) {
      const sha256 = await computeSha256(data);
      const thumbnail =
        resolveStateThumbnail({ data, sha256 }) ?? bridge.captureScreenshotDataUrl();
      const record: SaveStateRecord = {
        id: `${romRef.current.gameId}:slot0`,
        gameId: romRef.current.gameId,
        slot: 0,
        data,
        thumbnail,
        sha256,
        updatedAt: Date.now(),
      };
      await onPersistState(record);
      setStates((prev) => {
        const filtered = prev.filter((s) => s.slot !== 0);
        return [record, ...filtered].sort((a, b) => a.slot - b.slot);
      });
    }
    await flushSaveToLocal();
  }, [flushSaveToLocal, onPersistState]);

  const pauseGameWithAutoSave = useCallback(
    async (notify: boolean) => {
      const bridge = bridgeRef.current;
      if (!bridge || !bridge.isRunning || pausedRef.current) return;
      pausedRef.current = true;
      setPaused(true);
      await capturePauseSnapshot();
      bridge.pause();
      if (notify) {
        onNotify?.('Paused — game & snapshot auto-saved');
      }
    },
    [capturePauseSnapshot, onNotify],
  );

  // Keep fast-forward synced with toggle + Spacebar hold + multiplier setting
  useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isInitialized) return;
    const active = ffToggle || ffHeld;
    bridge.setFastForward(active ? settings.fastForwardMultiplier : 1);
  }, [ffToggle, ffHeld, settings.fastForwardMultiplier]);

  // Keep volume synced
  useEffect(() => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isInitialized) return;
    bridge.setVolume(muted ? 0 : settings.volume);
  }, [muted, settings.volume]);

  // Keep key bindings synced
  useEffect(() => {
    inputRef.current?.setBindings(settings.keyBindings);
  }, [settings.keyBindings]);

  // Dynamic responsive sizing for all aspect modes (expands when menu bar hides, shrinks when shown)
  useEffect(() => {
    const computeSize = () => {
      const stage = stageRef.current;
      if (!stage) return;

      const rect = stage.getBoundingClientRect();
      const style = window.getComputedStyle(stage);
      const padX =
        (Number.parseFloat(style.paddingLeft) || 0) +
        (Number.parseFloat(style.paddingRight) || 0);
      const padY =
        (Number.parseFloat(style.paddingTop) || 0) +
        (Number.parseFloat(style.paddingBottom) || 0);

      const availW = Math.max(1, rect.width - padX);
      const availH = Math.max(1, rect.height - padY);

      const portrait = showTouchControls && availH > availW * 1.05;
      const portraitFitsWidth = portrait && availH >= (availW * 160) / 240;
      setIsPortraitTouch(portrait);
      setIsPortraitFullWidth(portraitFitsWidth && settings.aspectMode !== 'fill');
      setFrameSize(
        computeStageFrameSize(
          availW,
          availH,
          settings.aspectMode,
          window.devicePixelRatio || 1,
          portrait,
        ),
      );

      const canvas = canvasRef.current;
      if (canvas) {
        setCanvasCrop(computeMgbaCanvasCrop(canvas.width, canvas.height));
      }
    };

    computeSize();
    const rafId = window.requestAnimationFrame(computeSize);
    const t1 = window.setTimeout(computeSize, 150);
    const t2 = window.setTimeout(computeSize, 400);
    const t3 = window.setTimeout(computeSize, 1000);
    window.addEventListener('resize', computeSize);
    window.addEventListener('orientationchange', computeSize);
    window.visualViewport?.addEventListener('resize', computeSize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && stageRef.current) {
      observer = new ResizeObserver(computeSize);
      observer.observe(stageRef.current);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('resize', computeSize);
      window.removeEventListener('orientationchange', computeSize);
      window.visualViewport?.removeEventListener('resize', computeSize);
      observer?.disconnect();
    };
  }, [settings.aspectMode, settings.showStatusHud, showTouchControls, panel, toolbarHidden, isFullscreen, booting]);

  // Track fullscreen changes
  useEffect(() => {
    const onFs = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (fs) {
        setPanel(null);
        setToolbarHidden(true);
      } else {
        setToolbarHidden(false);
      }
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Boot mGBA + load ROM, save, cheats, BIOS, and start input polling
  useEffect(() => {
    let cancelled = false;
    const bridge = new MgbaBridge();
    bridgeRef.current = bridge;

    const input = new InputManager(settings.keyBindings, {
      onButtonChange: (btn, pressed) => bridge.setButton(btn, pressed),
      onFastForwardHold: (active) => setFfHeld(active),
      onGamepadChange: (names) => setConnectedGamepads(names),
    });
    inputRef.current = input;

    const boot = async () => {
      setBooting(true);
      setBootError(null);
      try {
        const canvas = canvasRef.current;
        if (!canvas) throw new Error('Emulator canvas missing');

        const [saveRec, stateList, cheatsRec, biosBytes] = await Promise.all([
          localDb.getSave(rom.gameId),
          localDb.listSaveStates(rom.gameId),
          localDb.getCheats(rom.gameId),
          localDb.getCustomBios(),
        ]);

        if (cancelled) return;
        setStates(stateList);
        setCheats(cheatsRec?.cheats ?? []);
        setWatches(cheatsRec?.watches ?? []);
        setHasCustomBios(Boolean(biosBytes));
        lastSavedShaRef.current = saveRec?.sha256 ?? '';

        await bridge.init(canvas);
        if (cancelled) {
          bridge.quitGame();
          return;
        }

        const autoState = stateList.find((s) => s.slot === 0);

        await bridge.loadRom({
          fileName: rom.fileName,
          romBytes: rom.romBytes,
          saveBytes: saveRec?.data ?? null,
          autoSaveStateBytes: autoState?.data ?? null,
          biosBytes,
          cheats: cheatsRec?.cheats ?? [],
          watches: cheatsRec?.watches ?? [],
          onSaveUpdated: () => {
            void flushSaveToLocal();
          },
        });

        if (cancelled) {
          bridge.quitGame();
          return;
        }

        bridge.setVolume(muted ? 0 : settings.volume);
        setCanvasCrop(computeMgbaCanvasCrop(canvas.width, canvas.height));
        input.start();
        setBooting(false);
      } catch (err) {
        if (!cancelled) {
          setBootError(err instanceof Error ? err.message : 'Failed to initialize GBA core');
          setBooting(false);
        }
      }
    };

    void boot();

    const savePollId = window.setInterval(() => {
      void flushSaveToLocal();
    }, 2500);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        input.clearAll();
        const prep = pausedRef.current
          ? flushSaveToLocal()
          : pauseGameWithAutoSave(false);
        void prep.then(() => onSyncNow(rom.gameId));
      }
    };
    const onBlur = () => {
      input.clearAll();
      void pauseGameWithAutoSave(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);

    return () => {
      cancelled = true;
      window.clearInterval(savePollId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      input.stop();
      if (bridge.isRunning) {
        const finalSave = bridge.extractSave();
        if (finalSave && finalSave.length > 0) {
          void computeSha256(finalSave).then((sha) => {
            if (sha !== lastSavedShaRef.current) {
              lastSavedShaRef.current = sha;
              return onPersistSave(rom.gameId, finalSave);
            }
            return undefined;
          });
        }
        bridge.quitGame();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rom.gameId]);

  const handleExit = async () => {
    if (!pausedRef.current) {
      await capturePauseSnapshot();
    } else {
      await flushSaveToLocal();
    }
    if (bridgeRef.current?.isRunning) {
      bridgeRef.current.quitGame();
    }
    await onExit();
  };

  const handleTogglePause = async () => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isRunning) return;
    if (paused) {
      bridge.resume();
      pausedRef.current = false;
      setPaused(false);
    } else {
      await pauseGameWithAutoSave(true);
    }
  };

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked on some mobile browsers
    }
  };

  const handleSaveSlot = async (slot: number) => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isRunning) return;
    const data = bridge.saveStateToSlot(slot, false);
    if (!data) return;
    const sha256 = await computeSha256(data);
    const thumbnail =
      resolveStateThumbnail({ data, sha256 }) ?? bridge.captureScreenshotDataUrl();
    const record: SaveStateRecord = {
      id: `${rom.gameId}:slot${slot}`,
      gameId: rom.gameId,
      slot,
      data,
      thumbnail,
      sha256,
      updatedAt: Date.now(),
    };
    await onPersistState(record);
    setStates((prev) => {
      const filtered = prev.filter((s) => s.slot !== slot);
      return [...filtered, record].sort((a, b) => a.slot - b.slot);
    });
  };

  const handleLoadSlot = (slot: number) => {
    const bridge = bridgeRef.current;
    if (!bridge || !bridge.isRunning) return;
    const rec = states.find((s) => s.slot === slot);
    if (!rec) return;
    if (slot === 0) {
      bridge.loadAutoSaveStateBytes(rec.data);
    } else {
      bridge.loadStateFromSlot(slot, rec.data, false);
    }
    if (paused) {
      bridge.resume();
      pausedRef.current = false;
      setPaused(false);
    }
  };

  const handleDeleteSlot = async (slot: number) => {
    await localDb.deleteSaveState(rom.gameId, slot);
    setStates((prev) => prev.filter((s) => s.slot !== slot));
  };

  const displayTitle = getRomDisplayName(rom);

  const handleExportSlot = (state: SaveStateRecord) => {
    const copy = new Uint8Array(state.data.byteLength);
    copy.set(state.data);
    const blob = new Blob([copy], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${displayTitle.replace(/[^\w-]+/g, '_')}.ss${state.slot}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const applyAndSaveCheats = async (
    nextCheats: CheatEntry[],
    nextWatches: MemoryWatch[],
  ) => {
    setCheats(nextCheats);
    setWatches(nextWatches);
    bridgeRef.current?.applyCheats(nextCheats, nextWatches);
    await onPersistCheats(rom.gameId, nextCheats, nextWatches);
    // Re-sync payload hash silently
    const bytes = serializeCheatsPayload({ cheats: nextCheats, watches: nextWatches });
    await computeSha256(bytes);
  };

  const handleUploadBios = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    await localDb.setCustomBios(bytes);
    setHasCustomBios(true);
  };

  const handleClearBios = async () => {
    await localDb.setCustomBios(null);
    setHasCustomBios(false);
  };

  const canvasClass = [
    'gba-canvas',
    settings.aspectMode === 'fill' ? 'canvas-fill' : 'canvas-fit',
  ].join(' ');

  return (
    <div className="emu-shell">
      {!toolbarHidden ? (
        <header className="emu-toolbar">
        <div className="row-gap">
          <button className="btn btn-secondary btn-sm" onClick={() => void handleExit()}>
            <ArrowLeft size={16} />
            <span className="hide-sm">Library</span>
          </button>
          <div className="emu-title-group">
            <strong>{displayTitle}</strong>
            <StatusHud visible={settings.showStatusHud} />
            {isGoogleSignedIn && (
              <span className="emu-sync-label">
                {syncState === 'syncing'
                  ? 'Syncing...'
                  : syncState === 'synced'
                    ? 'Drive Synced'
                    : syncState === 'conflict'
                      ? 'Conflict'
                      : 'Local'}
              </span>
            )}
          </div>
        </div>

        <div className="emu-controls">
          <button
            className={`btn btn-icon btn-sm ${ffToggle || ffHeld ? 'btn-accent-active' : ''}`}
            title={`Fast-Forward (${settings.fastForwardMultiplier}x)`}
            onClick={() => setFfToggle((v) => !v)}
          >
            <FastForward size={16} />
          </button>

          <button
            className="btn btn-icon btn-sm"
            title={paused ? 'Resume' : 'Pause'}
            onClick={() => void handleTogglePause()}
          >
            {paused ? <Play size={16} /> : <Pause size={16} />}
          </button>

          <button
            className="btn btn-icon btn-sm"
            title="Reset Game"
            onClick={() => bridgeRef.current?.quickReload()}
          >
            <RotateCcw size={16} />
          </button>

          <button
            className="btn btn-icon btn-sm"
            title={muted ? 'Unmute' : 'Mute'}
            onClick={() => setMuted((v) => !v)}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          <button
            className={`btn btn-secondary btn-sm ${panel === 'states' ? 'btn-accent-active' : ''}`}
            onClick={() => setPanel((p) => (p === 'states' ? null : 'states'))}
          >
            <Save size={15} />
            <span className="hide-md">States</span>
          </button>

          <button
            className={`btn btn-secondary btn-sm ${panel === 'cheats' ? 'btn-accent-active' : ''}`}
            onClick={() => setPanel((p) => (p === 'cheats' ? null : 'cheats'))}
          >
            <Sparkles size={15} />
            <span className="hide-md">Cheats</span>
          </button>

          <button
            className={`btn btn-secondary btn-sm ${panel === 'memory' ? 'btn-accent-active' : ''}`}
            onClick={() => setPanel((p) => (p === 'memory' ? null : 'memory'))}
          >
            <Cpu size={15} />
            <span className="hide-md">Memory</span>
          </button>

          <button
            className={`btn btn-icon btn-sm ${panel === 'settings' ? 'btn-accent-active' : ''}`}
            title="Settings"
            onClick={() => setPanel((p) => (p === 'settings' ? null : 'settings'))}
          >
            <Settings size={16} />
          </button>

          <button
            className="btn btn-icon btn-sm"
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
            onClick={() => void handleToggleFullscreen()}
          >
            {isFullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>

          <button
            className="btn btn-icon btn-sm"
            title="Hide menu bar"
            aria-label="Hide menu bar"
            onClick={() => {
              setPanel(null);
              setToolbarHidden(true);
            }}
          >
            <ChevronUp size={16} />
          </button>
        </div>
      </header>
      ) : settings.showStatusHud ? (
        <div className="status-strip">
          <StatusHud visible={true} />
          <button
            type="button"
            className="status-strip-toggle"
            title="Show menu bar"
            aria-label="Show menu bar"
            onClick={() => setToolbarHidden(false)}
          >
            <ChevronDown size={16} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="floating-menu-toggle"
          title="Show menu bar"
          aria-label="Show menu bar"
          onClick={() => setToolbarHidden(false)}
        >
          <ChevronDown size={18} />
        </button>
      )}

      <div className="emu-workspace">
        <div
          ref={stageRef}
          className={`emu-stage ${toolbarHidden ? 'emu-stage-expanded' : ''} ${
            isPortraitTouch ? 'emu-stage-portrait-touch' : ''
          } ${
            isPortraitTouch && toolbarHidden && !settings.showStatusHud
              ? 'emu-stage-notch-pad'
              : ''
          }`}
        >
          <div
            className={`canvas-frame ${settings.lcdFilter ? 'lcd-filter' : ''}`}
            style={
              frameSize
                ? {
                    width: isPortraitFullWidth ? '100%' : `${frameSize.w}px`,
                    height: `${frameSize.h}px`,
                  }
                : undefined
            }
          >
            <canvas
              ref={canvasRef}
              width={240}
              height={160}
              className={canvasClass}
              style={
                canvasCrop.scaleX !== 1 || canvasCrop.scaleY !== 1
                  ? {
                      transform: `scale(${canvasCrop.scaleX}, ${canvasCrop.scaleY})`,
                    }
                  : undefined
              }
            />
          </div>

          {paused && !panel && !booting && !bootError && (
            <div className="paused-overlay">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => void handleTogglePause()}
              >
                <Play size={18} />
                Resume Game
              </button>
            </div>
          )}

          {booting && (
            <div className="stage-overlay">
              <div className="spinner" />
              <p>Starting mGBA core...</p>
            </div>
          )}

          {bootError && (
            <div className="stage-overlay">
              <div className="banner banner-danger">
                <strong>Unable to start game:</strong> {bootError}
              </div>
              <button className="btn btn-primary" onClick={() => void handleExit()}>
                Back to Library
              </button>
            </div>
          )}
        </div>

        {panel && (
          <aside className="side-drawer">
            <div className="drawer-header">
              <h2>
                {panel === 'states' && 'Save States'}
                {panel === 'cheats' && 'Cheat Codes'}
                {panel === 'memory' && 'Memory Search & Value Editor'}
                {panel === 'settings' && 'Emulator Settings'}
              </h2>
              <button className="btn btn-icon btn-sm" onClick={() => setPanel(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="drawer-body">
              {panel === 'states' && (
                <SaveStatesPanel
                  states={states}
                  onSaveSlot={(slot) => void handleSaveSlot(slot)}
                  onLoadSlot={handleLoadSlot}
                  onDeleteSlot={(slot) => void handleDeleteSlot(slot)}
                  onExportSlot={handleExportSlot}
                />
              )}

              {panel === 'cheats' && (
                <CheatsPanel
                  gameTitle={displayTitle}
                  cheats={cheats}
                  onChange={(nextCheats) => void applyAndSaveCheats(nextCheats, watches)}
                />
              )}

              {panel === 'memory' && (
                <MemoryEditorPanel
                  watches={watches}
                  onCaptureState={() => bridgeRef.current?.saveStateToSlot(9, true) ?? null}
                  onRestoreState={(bytes) =>
                    bridgeRef.current?.loadStateFromSlot(9, bytes, true) ?? false
                  }
                  onUpdateWatches={(nextWatches) => void applyAndSaveCheats(cheats, nextWatches)}
                />
              )}

              {panel === 'settings' && (
                <SettingsPanel
                  settings={settings}
                  connectedGamepads={connectedGamepads}
                  hasCustomBios={hasCustomBios}
                  onUpdateSettings={onUpdateSettings}
                  onUploadBios={(file) => void handleUploadBios(file)}
                  onClearBios={() => void handleClearBios()}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      <TouchControls
        visible={showTouchControls && !bootError}
        opacity={settings.touchOpacity}
        scale={settings.touchScale}
        bottomOffset={settings.touchBottomOffset}
        showFastForward={settings.showTouchFastForward}
        fastForwardActive={ffToggle}
        onButtonChange={(btn: GbaButton, pressed: boolean) =>
          inputRef.current?.setTouchButton(btn, pressed)
        }
        onDpadChange={(dirs: GbaButton[]) => inputRef.current?.setTouchDpad(dirs)}
        onToggleFastForward={() => setFfToggle((v) => !v)}
      />
    </div>
  );
};
