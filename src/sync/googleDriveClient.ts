export const DRIVE_ROOT_FOLDER_NAME = 'GBA_Emulator_Saves';

export interface DriveFileMeta {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  appProperties?: Record<string, string>;
}

export interface CloudDriveClient {
  ensureRootFolder(): Promise<string>;
  ensureGameFolder(gameId: string): Promise<{ gameFolderId: string; backupsFolderId: string }>;
  listFiles(folderId: string): Promise<DriveFileMeta[]>;
  uploadFile(params: {
    folderId: string;
    name: string;
    bytes: Uint8Array;
    mimeType: string;
    existingFileId?: string;
    appProperties?: Record<string, string>;
  }): Promise<DriveFileMeta>;
  downloadFile(fileId: string): Promise<Uint8Array>;
}

export class DriveAuthExpiredError extends Error {
  constructor(message = 'Google Drive session expired. Please sign in again.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export class GoogleDriveClient implements CloudDriveClient {
  private getToken: () => string | null;
  private rootFolderId: string | null = null;
  private gameFolders = new Map<string, { gameFolderId: string; backupsFolderId: string }>();

  constructor(getToken: () => string | null) {
    this.getToken = getToken;
  }

  private requireToken(): string {
    const token = this.getToken();
    if (!token) {
      throw new DriveAuthExpiredError();
    }
    return token;
  }

  private async fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
    const token = this.requireToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers ?? {}),
      },
    });
    if (res.status === 401) {
      throw new DriveAuthExpiredError();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Google Drive API error (${res.status}): ${text}`);
    }
    return (await res.json()) as T;
  }

  private escapeQuery(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  private async findOrCreateFolder(name: string, parentId?: string): Promise<string> {
    const parts = [
      `name = '${this.escapeQuery(name)}'`,
      `mimeType = 'application/vnd.google-apps.folder'`,
      `trashed = false`,
    ];
    if (parentId) {
      parts.push(`'${this.escapeQuery(parentId)}' in parents`);
    } else {
      parts.push(`'root' in parents`);
    }

    const q = encodeURIComponent(parts.join(' and '));
    const search = await this.fetchJson<{ files: Array<{ id: string }> }>(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    );

    if (search.files.length > 0) {
      return search.files[0].id;
    }

    const created = await this.fetchJson<{ id: string }>(
      'https://www.googleapis.com/drive/v3/files?fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: 'application/vnd.google-apps.folder',
          ...(parentId ? { parents: [parentId] } : {}),
        }),
      },
    );
    return created.id;
  }

  async ensureRootFolder(): Promise<string> {
    if (this.rootFolderId) return this.rootFolderId;
    const id = await this.findOrCreateFolder(DRIVE_ROOT_FOLDER_NAME);
    this.rootFolderId = id;
    return id;
  }

  async ensureGameFolder(
    gameId: string,
  ): Promise<{ gameFolderId: string; backupsFolderId: string }> {
    const cached = this.gameFolders.get(gameId);
    if (cached) return cached;

    const rootId = await this.ensureRootFolder();
    const gameFolderId = await this.findOrCreateFolder(gameId, rootId);
    const backupsFolderId = await this.findOrCreateFolder('backups', gameFolderId);
    const result = { gameFolderId, backupsFolderId };
    this.gameFolders.set(gameId, result);
    return result;
  }

  async listFiles(folderId: string): Promise<DriveFileMeta[]> {
    const q = encodeURIComponent(
      `'${this.escapeQuery(folderId)}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
    );
    const data = await this.fetchJson<{ files: DriveFileMeta[] }>(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size,appProperties)&pageSize=100`,
    );
    return data.files ?? [];
  }

  async uploadFile(params: {
    folderId: string;
    name: string;
    bytes: Uint8Array;
    mimeType: string;
    existingFileId?: string;
    appProperties?: Record<string, string>;
  }): Promise<DriveFileMeta> {
    const token = this.requireToken();
    const boundary = 'cloudgba-' + crypto.randomUUID().replace(/-/g, '');
    const metadata: Record<string, unknown> = {
      name: params.name,
      mimeType: params.mimeType,
      appProperties: params.appProperties ?? {},
    };
    if (!params.existingFileId) {
      metadata.parents = [params.folderId];
    }

    const encoder = new TextEncoder();
    const headerPart = encoder.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${params.mimeType}\r\n\r\n`,
    );
    const footerPart = encoder.encode(`\r\n--${boundary}--`);

    const body = new Uint8Array(headerPart.length + params.bytes.length + footerPart.length);
    body.set(headerPart, 0);
    body.set(params.bytes, headerPart.length);
    body.set(footerPart, headerPart.length + params.bytes.length);

    const url = params.existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(params.existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,size,appProperties';

    const res = await fetch(url, {
      method: params.existingFileId ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    if (res.status === 401) {
      throw new DriveAuthExpiredError();
    }
    if (!res.ok) {
      const text = await res.text().catch(() => res.statusText);
      throw new Error(`Drive upload error (${res.status}): ${text}`);
    }
    return (await res.json()) as DriveFileMeta;
  }

  async downloadFile(fileId: string): Promise<Uint8Array> {
    const token = this.requireToken();
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (res.status === 401) {
      throw new DriveAuthExpiredError();
    }
    if (!res.ok) {
      throw new Error(`Drive download error (${res.status})`);
    }
    return new Uint8Array(await res.arrayBuffer());
  }
}
