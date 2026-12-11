import type mGBA from '@thenick775/mgba-wasm';
import type { CheatEntry, GbaButton, MemoryWatch } from '../types';
import { serializeMgbaCheatsFile } from './cheats';
import { stripExtension } from './romMetadata';
import { bytesToPngDataUrl } from './stateThumbnail';

type MGBAFactory = typeof mGBA;
type MGBAInstance = Awaited<ReturnType<MGBAFactory>>;

export interface LoadRomParams {
  fileName: string;
  romBytes: Uint8Array;
  saveBytes?: Uint8Array | null;
  autoSaveStateBytes?: Uint8Array | null;
  biosBytes?: Uint8Array | null;
  cheats?: CheatEntry[];
  watches?: MemoryWatch[];
  onSaveUpdated?: () => void;
}

/**
 * Thin imperative wrapper around the bundled @thenick775/mgba-wasm runtime.
 */
export class MgbaBridge {
  private module: MGBAInstance | null = null;
  private currentBaseName = '';
  private currentSavePath = '';
  private currentCheatsPath = '';
  private currentAutoSavePath = '';
  private running = false;
  private paused = false;

  get isInitialized(): boolean {
    return this.module !== null;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  async init(canvas: HTMLCanvasElement): Promise<MGBAInstance> {
    if (this.module) return this.module;

    if (!window.crossOriginIsolated) {
      throw new Error(
        'Cross-Origin Isolation (COOP/COEP) is not active yet. Reload the page once so the Service Worker activates SharedArrayBuffer.',
      );
    }

    const baseUrl = new URL('./mgba/', window.location.href);
    const jsUrl = new URL('mgba.js', baseUrl).href;
    const loaded = (await import(/* @vite-ignore */ jsUrl)) as { default: MGBAFactory };
    const createMGBA = loaded.default;

    const instance = await createMGBA({
      canvas,
      locateFile: (file: string) => new URL(file, baseUrl).href,
    });

    await instance.FSInit();
    // Disable default SDL keyboard bindings so our configurable InputManager
    // owns keyboard + gamepad mapping without double-triggers or input hijacking.
    instance.toggleInput(false);
    instance.setCoreSettings({
      autoSaveStateEnable: false,
      restoreAutoSaveStateOnLoad: false,
      allowOpposingDirections: false,
      audioSampleRate: 48000,
      audioBufferSize: 1024,
      timestepSync: true,
    });

    this.module = instance;
    return instance;
  }

  private ensureDir(path: string): void {
    if (!this.module) return;
    try {
      this.module.FS.mkdir(path);
    } catch {
      // Directory already exists
    }
  }

  async loadRom(params: LoadRomParams): Promise<void> {
    if (!this.module) {
      throw new Error('mGBA core is not initialized');
    }

    if (this.running) {
      this.quitGame();
    }

    const safeFileName = params.fileName.replace(/[^\w.\-() ]+/g, '_') || 'game.gba';
    const baseName = stripExtension(safeFileName);
    const paths = this.module.filePaths();

    this.ensureDir(paths.root);
    this.ensureDir(paths.gamePath);
    this.ensureDir(paths.savePath);
    this.ensureDir(paths.saveStatePath);
    this.ensureDir(paths.cheatsPath);
    this.ensureDir(paths.screenshotsPath);
    this.ensureDir(paths.autosave);

    if (params.biosBytes && params.biosBytes.length > 0) {
      this.module.FS.writeFile('/gba_bios.bin', params.biosBytes);
    } else {
      try {
        if (this.module.FS.analyzePath('/gba_bios.bin').exists) {
          this.module.FS.unlink('/gba_bios.bin');
        }
      } catch {
        // Ignore if not present
      }
    }

    const romPath = `${paths.gamePath}/${safeFileName}`;
    const savePath = `${paths.savePath}/${baseName}.sav`;
    const cheatsPath = `${paths.cheatsPath}/${baseName}.cheats`;
    const autoSavePath = `${paths.autosave}/${baseName}_auto.ss`;

    this.module.FS.writeFile(romPath, params.romBytes);

    if (params.saveBytes && params.saveBytes.length > 0) {
      this.module.FS.writeFile(savePath, params.saveBytes);
    } else {
      try {
        if (this.module.FS.analyzePath(savePath).exists) {
          this.module.FS.unlink(savePath);
        }
      } catch {
        // Ignore
      }
    }

    const hasAutoState = Boolean(
      params.autoSaveStateBytes && params.autoSaveStateBytes.length > 0,
    );
    if (hasAutoState && params.autoSaveStateBytes) {
      this.module.FS.writeFile(autoSavePath, params.autoSaveStateBytes);
    } else {
      try {
        if (this.module.FS.analyzePath(autoSavePath).exists) {
          this.module.FS.unlink(autoSavePath);
        }
      } catch {
        // Ignore
      }
    }
    this.module.setCoreSettings({ restoreAutoSaveStateOnLoad: hasAutoState });

    const cheatsContent = serializeMgbaCheatsFile(params.cheats ?? [], params.watches ?? []);
    if (cheatsContent.trim().length > 0) {
      this.module.FS.writeFile(cheatsPath, new TextEncoder().encode(cheatsContent));
    } else {
      try {
        if (this.module.FS.analyzePath(cheatsPath).exists) {
          this.module.FS.unlink(cheatsPath);
        }
      } catch {
        // Ignore
      }
    }

    this.module.addCoreCallbacks({
      saveDataUpdatedCallback: params.onSaveUpdated ?? null,
    });

    const ok = this.module.loadGame(romPath, savePath);
    if (!ok) {
      throw new Error(`Failed to load ROM "${params.fileName}"`);
    }

    this.module.toggleInput(false);
    this.currentBaseName = baseName;
    this.currentSavePath = savePath;
    this.currentCheatsPath = cheatsPath;
    this.currentAutoSavePath = autoSavePath;
    this.running = true;
    this.paused = false;

    if (cheatsContent.trim().length > 0) {
      this.module.autoLoadCheats();
    }
  }

  extractSave(): Uint8Array | null {
    if (!this.module || !this.running) return null;
    try {
      const save = this.module.getSave();
      if (save && save.length > 0) {
        return save.slice();
      }
      if (this.currentSavePath && this.module.FS.analyzePath(this.currentSavePath).exists) {
        return this.module.FS.readFile(this.currentSavePath).slice();
      }
    } catch {
      // Ignore read errors while core is tearing down
    }
    return null;
  }

  private getStateFilePath(slot: number): string {
    const paths = this.module!.filePaths();
    return `${paths.saveStatePath}/${this.currentBaseName}.ss${slot}`;
  }

  saveStateToSlot(slot: number, rawOnly = false): Uint8Array | null {
    if (!this.module || !this.running) return null;
    const ok = rawOnly
      ? Boolean(this.module.saveStateSlot(slot, 0))
      : this.module.saveState(slot);
    if (!ok) return null;
    const statePath = this.getStateFilePath(slot);
    if (!this.module.FS.analyzePath(statePath).exists) return null;
    return this.module.FS.readFile(statePath).slice();
  }

  loadStateFromSlot(slot: number, bytes?: Uint8Array, rawOnly = false): boolean {
    if (!this.module || !this.running) return false;
    const statePath = this.getStateFilePath(slot);
    if (bytes) {
      this.module.FS.writeFile(statePath, bytes);
    }
    if (!this.module.FS.analyzePath(statePath).exists) return false;
    return rawOnly
      ? Boolean(this.module.loadStateSlot(slot, 0))
      : this.module.loadState(slot);
  }

  captureAutoSaveState(): Uint8Array | null {
    if (!this.module || !this.running) return null;
    try {
      const ok = this.module.forceAutoSaveState();
      if (!ok) return null;
      const auto = this.module.getAutoSaveState();
      return auto?.data ? auto.data.slice() : null;
    } catch {
      return null;
    }
  }

  loadAutoSaveStateBytes(bytes: Uint8Array): boolean {
    if (!this.module || !this.running || !this.currentAutoSavePath) return false;
    this.module.FS.writeFile(this.currentAutoSavePath, bytes);
    return this.module.loadAutoSaveState();
  }

  applyCheats(cheats: CheatEntry[], watches: MemoryWatch[]): boolean {
    if (!this.module || !this.running || !this.currentCheatsPath) return false;
    const content = serializeMgbaCheatsFile(cheats, watches);
    this.module.FS.writeFile(this.currentCheatsPath, new TextEncoder().encode(content));
    return this.module.autoLoadCheats();
  }

  setButton(button: GbaButton, pressed: boolean): void {
    if (!this.module || !this.running) return;
    const keyName = button.toLowerCase();
    if (pressed) {
      this.module.buttonPress(keyName);
    } else {
      this.module.buttonUnpress(keyName);
    }
  }

  releaseAllButtons(): void {
    if (!this.module || !this.running) return;
    const all: GbaButton[] = ['A', 'B', 'L', 'R', 'Start', 'Select', 'Up', 'Down', 'Left', 'Right'];
    for (const btn of all) {
      this.module.buttonUnpress(btn.toLowerCase());
    }
  }

  setFastForward(multiplier: number): void {
    if (!this.module) return;
    this.module.setFastForwardMultiplier(multiplier);
  }

  setVolume(volume: number): void {
    if (!this.module) return;
    const clamped = Math.max(0, Math.min(2, volume));
    this.module.setVolume(clamped);
  }

  pause(): void {
    if (!this.module || !this.running || this.paused) return;
    this.module.pauseGame();
    this.paused = true;
  }

  resume(): void {
    if (!this.module || !this.running || !this.paused) return;
    this.module.resumeGame();
    this.paused = false;
  }

  quickReload(): void {
    if (!this.module || !this.running) return;
    this.module.setCoreSettings({ restoreAutoSaveStateOnLoad: false });
    try {
      if (this.currentAutoSavePath && this.module.FS.analyzePath(this.currentAutoSavePath).exists) {
        this.module.FS.unlink(this.currentAutoSavePath);
      }
    } catch {
      // Ignore
    }
    this.module.quickReload();
  }

  quitGame(): void {
    if (!this.module || !this.running) return;
    try {
      this.releaseAllButtons();
      this.module.quitGame();
    } finally {
      this.running = false;
      this.paused = false;
    }
  }

  captureScreenshotDataUrl(): string | undefined {
    if (!this.module || !this.running) return undefined;
    const thumbFile = '__cloudgba_thumb.png';
    const fullPath = `${this.module.filePaths().screenshotsPath}/${thumbFile}`;
    try {
      const ok = this.module.screenshot(thumbFile);
      if (!ok || !this.module.FS.analyzePath(fullPath).exists) {
        return undefined;
      }
      const pngBytes = this.module.FS.readFile(fullPath).slice();
      return bytesToPngDataUrl(pngBytes);
    } catch {
      return undefined;
    } finally {
      try {
        if (this.module.FS.analyzePath(fullPath).exists) {
          this.module.FS.unlink(fullPath);
        }
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}
