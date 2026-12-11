import { DEFAULT_KEY_BINDINGS, type AppSettings, type BackupRecord, type GameCheatsRecord, type RomRecord, type SaveRecord, type SaveStateRecord } from '../types';

const DB_NAME = 'cloudgba-db';
const DB_VERSION = 1;

const SETTINGS_KEY = 'cloudgba-settings-v1';

export function getDefaultSettings(): AppSettings {
  const isTouch =
    typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  const defaultDevice = isTouch ? 'Android / Mobile' : 'Windows PC';
  return {
    aspectMode: 'fit',
    lcdFilter: true,
    showStatusHud: true,
    volume: 1,
    fastForwardMultiplier: 2,
    touchVisibility: 'auto',
    showTouchFastForward: true,
    touchOpacity: 0.72,
    touchScale: 1,
    touchBottomOffset: 0,
    deviceName: defaultDevice,
    librarySort: 'lastSaved',
    keyBindings: { ...DEFAULT_KEY_BINDINGS },
  };
}

export function loadAppSettings(): AppSettings {
  const defaults = getDefaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...defaults,
      ...parsed,
      keyBindings: {
        ...defaults.keyBindings,
        ...(parsed.keyBindings ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('roms')) {
        db.createObjectStore('roms', { keyPath: 'gameId' });
      }
      if (!db.objectStoreNames.contains('saves')) {
        db.createObjectStore('saves', { keyPath: 'gameId' });
      }
      if (!db.objectStoreNames.contains('states')) {
        const states = db.createObjectStore('states', { keyPath: 'id' });
        states.createIndex('byGameId', 'gameId', { unique: false });
      }
      if (!db.objectStoreNames.contains('cheats')) {
        db.createObjectStore('cheats', { keyPath: 'gameId' });
      }
      if (!db.objectStoreNames.contains('backups')) {
        const backups = db.createObjectStore('backups', { keyPath: 'id' });
        backups.createIndex('byGameId', 'gameId', { unique: false });
      }
      if (!db.objectStoreNames.contains('blobs')) {
        db.createObjectStore('blobs', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error(`IndexedDB error in ${storeName}`));
  });
}

async function getAllByIndex<T>(
  storeName: string,
  indexName: string,
  key: IDBValidKey,
): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const index = tx.objectStore(storeName).index(indexName);
    const req = index.getAll(key);
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error ?? new Error(`IndexedDB index error in ${storeName}`));
  });
}

export const localDb = {
  async listRoms(): Promise<RomRecord[]> {
    const rows = await withStore<RomRecord[]>('roms', 'readonly', (s) => s.getAll());
    return rows.sort((a, b) => (b.lastPlayedAt || b.addedAt) - (a.lastPlayedAt || a.addedAt));
  },

  async getRom(gameId: string): Promise<RomRecord | undefined> {
    return withStore<RomRecord | undefined>('roms', 'readonly', (s) => s.get(gameId));
  },

  async putRom(record: RomRecord): Promise<void> {
    await withStore('roms', 'readwrite', (s) => s.put(record));
  },

  async deleteGame(gameId: string): Promise<void> {
    await withStore('roms', 'readwrite', (s) => s.delete(gameId));
    await withStore('saves', 'readwrite', (s) => s.delete(gameId));
    await withStore('cheats', 'readwrite', (s) => s.delete(gameId));
    const states = await this.listSaveStates(gameId);
    for (const st of states) {
      await withStore('states', 'readwrite', (s) => s.delete(st.id));
    }
  },

  async getSave(gameId: string): Promise<SaveRecord | undefined> {
    return withStore<SaveRecord | undefined>('saves', 'readonly', (s) => s.get(gameId));
  },

  async putSave(record: SaveRecord): Promise<void> {
    await withStore('saves', 'readwrite', (s) => s.put(record));
  },

  async listSaveStates(gameId: string): Promise<SaveStateRecord[]> {
    const rows = await getAllByIndex<SaveStateRecord>('states', 'byGameId', gameId);
    return rows.sort((a, b) => a.slot - b.slot);
  },

  async getSaveState(gameId: string, slot: number): Promise<SaveStateRecord | undefined> {
    return withStore<SaveStateRecord | undefined>('states', 'readonly', (s) =>
      s.get(`${gameId}:slot${slot}`),
    );
  },

  async putSaveState(record: SaveStateRecord): Promise<void> {
    await withStore('states', 'readwrite', (s) => s.put(record));
  },

  async deleteSaveState(gameId: string, slot: number): Promise<void> {
    await withStore('states', 'readwrite', (s) => s.delete(`${gameId}:slot${slot}`));
  },

  async getCheats(gameId: string): Promise<GameCheatsRecord | undefined> {
    return withStore<GameCheatsRecord | undefined>('cheats', 'readonly', (s) => s.get(gameId));
  },

  async putCheats(record: GameCheatsRecord): Promise<void> {
    await withStore('cheats', 'readwrite', (s) => s.put(record));
  },

  async addBackup(record: BackupRecord): Promise<void> {
    await withStore('backups', 'readwrite', (s) => s.put(record));
  },

  async listBackups(gameId: string): Promise<BackupRecord[]> {
    const rows = await getAllByIndex<BackupRecord>('backups', 'byGameId', gameId);
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },

  async getCustomBios(): Promise<Uint8Array | null> {
    const row = await withStore<{ key: string; data: Uint8Array } | undefined>(
      'blobs',
      'readonly',
      (s) => s.get('gba_bios'),
    );
    return row?.data ?? null;
  },

  async setCustomBios(data: Uint8Array | null): Promise<void> {
    if (!data) {
      await withStore('blobs', 'readwrite', (s) => s.delete('gba_bios'));
      return;
    }
    await withStore('blobs', 'readwrite', (s) =>
      s.put({ key: 'gba_bios', data }),
    );
  },
};
