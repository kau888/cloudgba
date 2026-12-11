import { describe, expect, it } from 'vitest';
import { computeSha256 } from '../../core/romMetadata';
import type {
  BackupRecord,
  GameCheatsRecord,
  SaveRecord,
  SaveStateRecord,
} from '../../types';
import type { CloudDriveClient, DriveFileMeta } from '../googleDriveClient';
import { SyncEngine, type SyncStore } from '../syncEngine';

class MemorySyncStore implements SyncStore {
  saves = new Map<string, SaveRecord>();
  states = new Map<string, SaveStateRecord>();
  cheats = new Map<string, GameCheatsRecord>();
  backups: BackupRecord[] = [];

  async getSave(gameId: string) {
    return this.saves.get(gameId);
  }
  async putSave(record: SaveRecord) {
    this.saves.set(record.gameId, record);
  }
  async listSaveStates(gameId: string) {
    return [...this.states.values()].filter((s) => s.gameId === gameId);
  }
  async putSaveState(record: SaveStateRecord) {
    this.states.set(record.id, record);
  }
  async getCheats(gameId: string) {
    return this.cheats.get(gameId);
  }
  async putCheats(record: GameCheatsRecord) {
    this.cheats.set(record.gameId, record);
  }
  async addBackup(record: BackupRecord) {
    this.backups.push(record);
  }
}

class MockDriveClient implements CloudDriveClient {
  folders = new Map<string, { gameFolderId: string; backupsFolderId: string }>();
  filesByFolder = new Map<string, Map<string, { meta: DriveFileMeta; bytes: Uint8Array }>>();
  private seq = 1;

  async ensureRootFolder() {
    return 'root-folder';
  }

  async ensureGameFolder(gameId: string) {
    let entry = this.folders.get(gameId);
    if (!entry) {
      entry = {
        gameFolderId: `game-${gameId}`,
        backupsFolderId: `backups-${gameId}`,
      };
      this.folders.set(gameId, entry);
      this.filesByFolder.set(entry.gameFolderId, new Map());
      this.filesByFolder.set(entry.backupsFolderId, new Map());
    }
    return entry;
  }

  async listFiles(folderId: string) {
    const map = this.filesByFolder.get(folderId) ?? new Map();
    return [...map.values()].map((v) => v.meta);
  }

  async uploadFile(params: {
    folderId: string;
    name: string;
    bytes: Uint8Array;
    mimeType: string;
    existingFileId?: string;
    appProperties?: Record<string, string>;
  }): Promise<DriveFileMeta> {
    const folder = this.filesByFolder.get(params.folderId) ?? new Map();
    this.filesByFolder.set(params.folderId, folder);
    const id = params.existingFileId ?? `file-${this.seq++}`;
    const meta: DriveFileMeta = {
      id,
      name: params.name,
      modifiedTime: new Date().toISOString(),
      size: String(params.bytes.length),
      appProperties: params.appProperties,
    };
    folder.set(params.name, { meta, bytes: params.bytes.slice() });
    return meta;
  }

  async downloadFile(fileId: string): Promise<Uint8Array> {
    for (const folder of this.filesByFolder.values()) {
      for (const entry of folder.values()) {
        if (entry.meta.id === fileId) {
          return entry.bytes.slice();
        }
      }
    }
    throw new Error(`Missing mock file ${fileId}`);
  }
}

describe('SyncEngine', () => {
  it('uploads new local save to Drive and downloads it on a second device', async () => {
    const drive = new MockDriveClient();
    const windowsStore = new MemorySyncStore();
    const androidStore = new MemorySyncStore();

    const saveBytes = new Uint8Array([10, 20, 30, 40]);
    const saveSha = await computeSha256(saveBytes);
    await windowsStore.putSave({
      gameId: 'EMERALD_1234',
      data: saveBytes,
      sha256: saveSha,
      updatedAt: 1000,
    });

    const winSync = new SyncEngine(windowsStore, drive, 'Windows PC');
    const res1 = await winSync.syncGame('EMERALD_1234', 'POKEMON EMER');
    expect(res1.uploaded).toBe(1);
    expect(res1.conflicts).toHaveLength(0);

    const droidSync = new SyncEngine(androidStore, drive, 'Android Phone');
    const res2 = await droidSync.syncGame('EMERALD_1234', 'POKEMON EMER');
    expect(res2.downloaded).toBe(1);
    const downloadedSave = await androidStore.getSave('EMERALD_1234');
    expect(Array.from(downloadedSave!.data)).toEqual([10, 20, 30, 40]);
    expect(downloadedSave!.lastSyncedSha256).toBe(saveSha);
  });

  it('detects offline conflict when both devices change save independently and creates backups on resolution', async () => {
    const drive = new MockDriveClient();
    const winStore = new MemorySyncStore();
    const droidStore = new MemorySyncStore();

    // Baseline sync
    const baseBytes = new Uint8Array([1, 1, 1, 1]);
    const baseSha = await computeSha256(baseBytes);
    await winStore.putSave({
      gameId: 'GAME_ABCD',
      data: baseBytes,
      sha256: baseSha,
      updatedAt: 1000,
    });
    const winSync = new SyncEngine(winStore, drive, 'Windows PC');
    await winSync.syncGame('GAME_ABCD', 'TEST');

    const droidSync = new SyncEngine(droidStore, drive, 'Android Phone');
    await droidSync.syncGame('GAME_ABCD', 'TEST');

    // Both edit offline
    const winEdit = new Uint8Array([2, 2, 2, 2]);
    await winStore.putSave({
      gameId: 'GAME_ABCD',
      data: winEdit,
      sha256: await computeSha256(winEdit),
      updatedAt: 2000,
      lastSyncedSha256: baseSha,
    });
    await winSync.syncGame('GAME_ABCD', 'TEST'); // Windows uploads first

    const droidEdit = new Uint8Array([3, 3, 3, 3]);
    await droidStore.putSave({
      gameId: 'GAME_ABCD',
      data: droidEdit,
      sha256: await computeSha256(droidEdit),
      updatedAt: 3000,
      lastSyncedSha256: baseSha,
    });

    const conflictResult = await droidSync.syncGame('GAME_ABCD', 'TEST');
    expect(conflictResult.conflicts).toHaveLength(1);
    const conflict = conflictResult.conflicts[0];
    expect(conflict.remoteDevice).toBe('Windows PC');

    // Resolve choosing Android ('local') -> Windows ('cloud') version backed up locally & in Drive backups/
    await droidSync.resolveConflict(conflict, 'local');
    expect(droidStore.backups).toHaveLength(1);
    expect(droidStore.backups[0].source).toBe('cloud');
    expect(Array.from(droidStore.backups[0].data)).toEqual([2, 2, 2, 2]);

    const { backupsFolderId, gameFolderId } = await drive.ensureGameFolder('GAME_ABCD');
    const driveBackups = await drive.listFiles(backupsFolderId);
    expect(driveBackups).toHaveLength(1);

    const activeCloudFiles = await drive.listFiles(gameFolderId);
    const cloudSave = activeCloudFiles.find((f) => f.name === 'battery.sav')!;
    const downloadedWinner = await drive.downloadFile(cloudSave.id);
    expect(Array.from(downloadedWinner)).toEqual([3, 3, 3, 3]);
  });

  it('syncs pause auto-snapshot (slot 0 / autosave.ss) across Windows and Android', async () => {
    const drive = new MockDriveClient();
    const winStore = new MemorySyncStore();
    const droidStore = new MemorySyncStore();

    const snapshotBytes = new Uint8Array([137, 80, 78, 71, 42, 43, 44]);
    const sha = await computeSha256(snapshotBytes);
    await winStore.putSaveState({
      id: 'MINISH_9999:slot0',
      gameId: 'MINISH_9999',
      slot: 0,
      data: snapshotBytes,
      sha256: sha,
      updatedAt: 5000,
    });

    const winSync = new SyncEngine(winStore, drive, 'Windows PC');
    const upRes = await winSync.syncGame('MINISH_9999', 'MINISH CAP');
    expect(upRes.uploaded).toBe(1);

    const { gameFolderId } = await drive.ensureGameFolder('MINISH_9999');
    const remoteFiles = await drive.listFiles(gameFolderId);
    expect(remoteFiles.some((f) => f.name === 'autosave.ss')).toBe(true);

    const droidSync = new SyncEngine(droidStore, drive, 'Android Phone');
    const downRes = await droidSync.syncGame('MINISH_9999', 'MINISH CAP');
    expect(downRes.downloaded).toBe(1);

    const droidStates = await droidStore.listSaveStates('MINISH_9999');
    expect(droidStates).toHaveLength(1);
    expect(droidStates[0].slot).toBe(0);
    expect(Array.from(droidStates[0].data)).toEqual([137, 80, 78, 71, 42, 43, 44]);
  });
});
