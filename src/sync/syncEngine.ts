import { computeSha256 } from '../core/romMetadata';
import type {
  BackupRecord,
  GameCheatsRecord,
  SaveRecord,
  SaveStateRecord,
  SyncConflict,
} from '../types';
import type { CloudDriveClient, DriveFileMeta } from './googleDriveClient';

export interface SyncStore {
  getSave(gameId: string): Promise<SaveRecord | undefined>;
  putSave(record: SaveRecord): Promise<void>;
  listSaveStates(gameId: string): Promise<SaveStateRecord[]>;
  putSaveState(record: SaveStateRecord): Promise<void>;
  getCheats(gameId: string): Promise<GameCheatsRecord | undefined>;
  putCheats(record: GameCheatsRecord): Promise<void>;
  addBackup(record: BackupRecord): Promise<void>;
}

export interface SyncGameResult {
  uploaded: number;
  downloaded: number;
  conflicts: SyncConflict[];
}

interface LocalArtifact {
  kind: 'save' | 'state' | 'cheats';
  slot?: number;
  fileName: string;
  fileLabel: string;
  data: Uint8Array;
  sha256: string;
  updatedAt: number;
  lastSyncedSha256?: string;
}

function makeBackupName(fileName: string, source: 'local' | 'cloud'): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return `${fileName}.${source}-${stamp}.bak`;
}

export function serializeCheatsPayload(record: Pick<GameCheatsRecord, 'cheats' | 'watches'>): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({ cheats: record.cheats, watches: record.watches }, null, 2),
  );
}

export function parseCheatsPayload(bytes: Uint8Array): Pick<GameCheatsRecord, 'cheats' | 'watches'> {
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<GameCheatsRecord>;
  return {
    cheats: Array.isArray(parsed.cheats) ? parsed.cheats : [],
    watches: Array.isArray(parsed.watches) ? parsed.watches : [],
  };
}

/**
 * 3-way conflict-aware sync engine for a single GBA game's battery save (.sav),
 * save states (.ss1-.ss5), and cheats/memory bookmarks (cheats.json).
 */
export class SyncEngine {
  private store: SyncStore;
  private drive: CloudDriveClient;
  private deviceName: string;

  constructor(store: SyncStore, drive: CloudDriveClient, deviceName: string) {
    this.store = store;
    this.drive = drive;
    this.deviceName = deviceName;
  }

  setDeviceName(name: string): void {
    this.deviceName = name;
  }

  async syncGame(gameId: string, gameTitle: string): Promise<SyncGameResult> {
    const { gameFolderId } = await this.drive.ensureGameFolder(gameId);
    const remoteFiles = await this.drive.listFiles(gameFolderId);
    const remoteByName = new Map<string, DriveFileMeta>();
    for (const f of remoteFiles) {
      remoteByName.set(f.name, f);
    }

    const result: SyncGameResult = { uploaded: 0, downloaded: 0, conflicts: [] };

    // 1. Collect local artifacts
    const localMap = new Map<string, LocalArtifact>();

    const saveRec = await this.store.getSave(gameId);
    if (saveRec && saveRec.data.length > 0) {
      localMap.set('battery.sav', {
        kind: 'save',
        fileName: 'battery.sav',
        fileLabel: 'In-Game Save (.sav)',
        data: saveRec.data,
        sha256: saveRec.sha256,
        updatedAt: saveRec.updatedAt,
        lastSyncedSha256: saveRec.lastSyncedSha256,
      });
    }

    const states = await this.store.listSaveStates(gameId);
    for (const st of states) {
      const fileName = st.slot === 0 ? 'autosave.ss' : `slot${st.slot}.ss`;
      localMap.set(fileName, {
        kind: 'state',
        slot: st.slot,
        fileName,
        fileLabel: st.slot === 0 ? 'Auto-Resume Snapshot' : `Save State Slot ${st.slot}`,
        data: st.data,
        sha256: st.sha256,
        updatedAt: st.updatedAt,
        lastSyncedSha256: st.lastSyncedSha256,
      });
    }

    const cheatsRec = await this.store.getCheats(gameId);
    if (cheatsRec && (cheatsRec.cheats.length > 0 || cheatsRec.watches.length > 0)) {
      const bytes = serializeCheatsPayload(cheatsRec);
      localMap.set('cheats.json', {
        kind: 'cheats',
        fileName: 'cheats.json',
        fileLabel: 'Cheats & Memory Bookmarks',
        data: bytes,
        sha256: cheatsRec.sha256,
        updatedAt: cheatsRec.updatedAt,
        lastSyncedSha256: cheatsRec.lastSyncedSha256,
      });
    }

    // 2. Reconcile every artifact present locally or remotely
    const allNames = new Set<string>([...localMap.keys()]);
    for (const remoteName of remoteByName.keys()) {
      if (
        remoteName === 'battery.sav' ||
        remoteName === 'cheats.json' ||
        remoteName === 'autosave.ss' ||
        /^slot[1-5]\.ss$/.test(remoteName)
      ) {
        allNames.add(remoteName);
      }
    }

    for (const fileName of allNames) {
      const local = localMap.get(fileName);
      const remote = remoteByName.get(fileName);

      if (local && !remote) {
        const uploaded = await this.drive.uploadFile({
          folderId: gameFolderId,
          name: fileName,
          bytes: local.data,
          mimeType: fileName.endsWith('.json') ? 'application/json' : 'application/octet-stream',
          appProperties: {
            sha256: local.sha256,
            device: this.deviceName,
          },
        });
        await this.markSynced(gameId, local, local.sha256, uploaded.modifiedTime);
        result.uploaded++;
        continue;
      }

      if (!local && remote) {
        const downloadedBytes = await this.drive.downloadFile(remote.id);
        const remoteSha = await computeSha256(downloadedBytes);
        await this.applyDownloadedArtifact(gameId, fileName, downloadedBytes, remoteSha, remote.modifiedTime);
        result.downloaded++;
        continue;
      }

      if (!local || !remote) continue;

      let remoteSha = remote.appProperties?.sha256;
      let downloadedBytes: Uint8Array | null = null;
      if (!remoteSha) {
        downloadedBytes = await this.drive.downloadFile(remote.id);
        remoteSha = await computeSha256(downloadedBytes);
      }

      if (local.sha256 === remoteSha) {
        if (local.lastSyncedSha256 !== local.sha256) {
          await this.markSynced(gameId, local, local.sha256, remote.modifiedTime);
        }
        continue;
      }

      const baseline = local.lastSyncedSha256;
      const localChanged = baseline !== local.sha256;
      const remoteChanged = baseline !== remoteSha;

      if (localChanged && !remoteChanged) {
        const uploaded = await this.drive.uploadFile({
          folderId: gameFolderId,
          name: fileName,
          bytes: local.data,
          mimeType: fileName.endsWith('.json') ? 'application/json' : 'application/octet-stream',
          existingFileId: remote.id,
          appProperties: {
            sha256: local.sha256,
            device: this.deviceName,
          },
        });
        await this.markSynced(gameId, local, local.sha256, uploaded.modifiedTime);
        result.uploaded++;
      } else if (!localChanged && remoteChanged) {
        const bytes = downloadedBytes ?? (await this.drive.downloadFile(remote.id));
        const verifiedSha = await computeSha256(bytes);
        await this.applyDownloadedArtifact(gameId, fileName, bytes, verifiedSha, remote.modifiedTime);
        result.downloaded++;
      } else {
        // Offline conflict: both local and cloud changed independently since last sync!
        const bytes = downloadedBytes ?? (await this.drive.downloadFile(remote.id));
        const verifiedSha = await computeSha256(bytes);
        result.conflicts.push({
          id: `${gameId}:${fileName}`,
          gameId,
          gameTitle,
          kind: local.kind,
          slot: local.slot,
          fileName,
          fileLabel: local.fileLabel,
          localData: local.data,
          localSha256: local.sha256,
          localUpdatedAt: local.updatedAt,
          remoteFileId: remote.id,
          remoteData: bytes,
          remoteSha256: verifiedSha,
          remoteUpdatedAt: Date.parse(remote.modifiedTime) || Date.now(),
          remoteDevice: remote.appProperties?.device || 'Another Device',
        });
      }
    }

    return result;
  }

  /**
   * Resolves a sync conflict by backing up the overwritten version both locally
   * and to /GBA_Emulator_Saves/<gameId>/backups/, then applying the chosen winner.
   */
  async resolveConflict(conflict: SyncConflict, choice: 'local' | 'cloud'): Promise<void> {
    const { gameFolderId, backupsFolderId } = await this.drive.ensureGameFolder(conflict.gameId);

    const loserBytes = choice === 'local' ? conflict.remoteData : conflict.localData;
    const loserSource: 'local' | 'cloud' = choice === 'local' ? 'cloud' : 'local';
    const backupName = makeBackupName(conflict.fileName, loserSource);

    await this.store.addBackup({
      id: `${conflict.gameId}:${backupName}`,
      gameId: conflict.gameId,
      fileName: backupName,
      source: loserSource,
      data: loserBytes,
      createdAt: Date.now(),
    });

    await this.drive.uploadFile({
      folderId: backupsFolderId,
      name: backupName,
      bytes: loserBytes,
      mimeType: 'application/octet-stream',
      appProperties: {
        source: loserSource,
        device: this.deviceName,
      },
    });

    if (choice === 'local') {
      const uploaded = await this.drive.uploadFile({
        folderId: gameFolderId,
        name: conflict.fileName,
        bytes: conflict.localData,
        mimeType: conflict.fileName.endsWith('.json')
          ? 'application/json'
          : 'application/octet-stream',
        existingFileId: conflict.remoteFileId,
        appProperties: {
          sha256: conflict.localSha256,
          device: this.deviceName,
        },
      });
      await this.applyDownloadedArtifact(
        conflict.gameId,
        conflict.fileName,
        conflict.localData,
        conflict.localSha256,
        uploaded.modifiedTime,
      );
    } else {
      await this.applyDownloadedArtifact(
        conflict.gameId,
        conflict.fileName,
        conflict.remoteData,
        conflict.remoteSha256,
        new Date(conflict.remoteUpdatedAt).toISOString(),
      );
    }
  }

  private async markSynced(
    gameId: string,
    local: LocalArtifact,
    sha256: string,
    driveTime: string,
  ): Promise<void> {
    if (local.kind === 'save') {
      const prev = await this.store.getSave(gameId);
      if (!prev) return;
      await this.store.putSave({
        ...prev,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
    } else if (local.kind === 'state' && local.slot !== undefined) {
      const states = await this.store.listSaveStates(gameId);
      const prev = states.find((s) => s.slot === local.slot);
      if (!prev) return;
      await this.store.putSaveState({
        ...prev,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
    } else if (local.kind === 'cheats') {
      const prev = await this.store.getCheats(gameId);
      if (!prev) return;
      await this.store.putCheats({
        ...prev,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
    }
  }

  private async applyDownloadedArtifact(
    gameId: string,
    fileName: string,
    bytes: Uint8Array,
    sha256: string,
    driveTime: string,
  ): Promise<void> {
    const updatedAt = Date.parse(driveTime) || Date.now();
    if (fileName === 'battery.sav') {
      await this.store.putSave({
        gameId,
        data: bytes,
        sha256,
        updatedAt,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
      return;
    }

    if (fileName === 'autosave.ss') {
      await this.store.putSaveState({
        id: `${gameId}:slot0`,
        gameId,
        slot: 0,
        data: bytes,
        sha256,
        updatedAt,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
      return;
    }

    const slotMatch = fileName.match(/^slot([1-5])\.ss$/);
    if (slotMatch) {
      const slot = Number(slotMatch[1]);
      await this.store.putSaveState({
        id: `${gameId}:slot${slot}`,
        gameId,
        slot,
        data: bytes,
        sha256,
        updatedAt,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
      return;
    }

    if (fileName === 'cheats.json') {
      const parsed = parseCheatsPayload(bytes);
      await this.store.putCheats({
        gameId,
        cheats: parsed.cheats,
        watches: parsed.watches,
        sha256,
        updatedAt,
        lastSyncedSha256: sha256,
        lastSyncedDriveTime: driveTime,
      });
    }
  }
}
