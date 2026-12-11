import React from 'react';
import { AlertTriangle, Cloud, HardDrive } from 'lucide-react';
import type { SyncConflict } from '../types';

interface ConflictModalProps {
  conflict: SyncConflict | null;
  resolving: boolean;
  onResolve: (choice: 'local' | 'cloud') => void;
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString();
}

function formatBytes(len: number): string {
  if (len < 1024) return `${len} B`;
  return `${(len / 1024).toFixed(1)} KB`;
}

export const ConflictModal: React.FC<ConflictModalProps> = ({
  conflict,
  resolving,
  onResolve,
}) => {
  if (!conflict) return null;

  return (
    <div className="modal-backdrop">
      <div className="modal-card modal-lg">
        <div className="modal-header">
          <div className="modal-title warn-title">
            <AlertTriangle size={20} />
            <h2>Save Conflict Detected</h2>
          </div>
        </div>

        <div className="modal-body">
          <p>
            Both this device and Google Drive modified <strong>{conflict.fileLabel}</strong> for{' '}
            <strong>{conflict.gameTitle}</strong> while offline. Choose which version to keep:
          </p>
          <p className="muted-text">
            A timestamped backup of the overwritten version will be saved automatically in{' '}
            <code>backups/</code> so nothing is lost.
          </p>

          <div className="conflict-grid">
            <div className="conflict-card">
              <div className="conflict-head">
                <HardDrive size={18} />
                <h3>This Device</h3>
              </div>
              <dl>
                <dt>Modified</dt>
                <dd>{formatDateTime(conflict.localUpdatedAt)}</dd>
                <dt>Size</dt>
                <dd>{formatBytes(conflict.localData.length)}</dd>
                <dt>Checksum</dt>
                <dd>
                  <code>{conflict.localSha256.slice(0, 10)}</code>
                </dd>
              </dl>
              <button
                className="btn btn-primary"
                disabled={resolving}
                onClick={() => onResolve('local')}
              >
                Keep This Device
              </button>
            </div>

            <div className="conflict-card">
              <div className="conflict-head">
                <Cloud size={18} />
                <h3>Google Drive ({conflict.remoteDevice})</h3>
              </div>
              <dl>
                <dt>Modified</dt>
                <dd>{formatDateTime(conflict.remoteUpdatedAt)}</dd>
                <dt>Size</dt>
                <dd>{formatBytes(conflict.remoteData.length)}</dd>
                <dt>Checksum</dt>
                <dd>
                  <code>{conflict.remoteSha256.slice(0, 10)}</code>
                </dd>
              </dl>
              <button
                className="btn btn-secondary"
                disabled={resolving}
                onClick={() => onResolve('cloud')}
              >
                Keep Google Drive
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
