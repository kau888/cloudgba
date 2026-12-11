import React, { useState } from 'react';
import { AlertTriangle, Download, Play, Save, Trash2, Upload, X } from 'lucide-react';
import { resolveStateThumbnail } from '../../core/stateThumbnail';
import type { SaveStateRecord } from '../../types';

interface SaveStatesPanelProps {
  states: SaveStateRecord[];
  onSaveSlot: (slot: number) => void;
  onLoadSlot: (slot: number) => void;
  onDeleteSlot: (slot: number) => void;
  onExportSlot: (state: SaveStateRecord) => void;
}

const SLOTS = [1, 2, 3, 4, 5];

export const SaveStatesPanel: React.FC<SaveStatesPanelProps> = ({
  states,
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onExportSlot,
}) => {
  const [confirmSlot, setConfirmSlot] = useState<number | null>(null);
  const bySlot = new Map(states.map((s) => [s.slot, s]));
  const autoSlot = bySlot.get(0);
  const autoThumb = autoSlot ? resolveStateThumbnail(autoSlot) : undefined;
  const existingConfirmItem = confirmSlot !== null ? bySlot.get(confirmSlot) : undefined;
  const existingConfirmThumb = existingConfirmItem
    ? resolveStateThumbnail(existingConfirmItem)
    : undefined;

  return (
    <div className="panel-section">
      <p className="muted-text">
        Save states work across Windows and Android (same mGBA core) and sync to Google Drive.
      </p>

      {autoSlot && (
        <div className="state-row state-row-auto">
          <div className="state-thumb">
            {autoThumb ? <img src={autoThumb} alt="Pause snapshot" /> : <span>Auto</span>}
          </div>

          <div className="state-info">
            <strong>Pause Auto-Snapshot</strong>
            <span className="muted-text">
              {new Date(autoSlot.updatedAt).toLocaleString()} •{' '}
              {(autoSlot.data.length / 1024).toFixed(0)} KB
            </span>
          </div>

          <div className="row-gap">
            <button
              className="btn btn-primary btn-sm"
              onClick={() => onLoadSlot(0)}
              title="Resume from this auto-saved snapshot"
            >
              <Play size={14} />
              Resume
            </button>
            <button
              className="btn btn-icon btn-sm btn-danger-ghost"
              onClick={() => onDeleteSlot(0)}
              title="Clear auto-resume snapshot (start fresh next launch)"
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="state-list">
        {SLOTS.map((slot) => {
          const item = bySlot.get(slot);
          const thumb = item ? resolveStateThumbnail(item) : undefined;
          return (
            <div key={slot} className="state-row">
              <div className="state-thumb">
                {thumb ? (
                  <img src={thumb} alt={`Slot ${slot}`} />
                ) : (
                  <span>#{slot}</span>
                )}
              </div>

              <div className="state-info">
                <strong>Slot {slot}</strong>
                <span className="muted-text">
                  {item
                    ? `${new Date(item.updatedAt).toLocaleString()} • ${(
                        item.data.length / 1024
                      ).toFixed(0)} KB`
                    : 'Empty slot'}
                </span>
              </div>

              <div className="row-gap">
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    if (item) {
                      setConfirmSlot(slot);
                    } else {
                      onSaveSlot(slot);
                    }
                  }}
                  title="Save current state to this slot"
                >
                  <Save size={14} />
                  Save
                </button>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={!item}
                  onClick={() => onLoadSlot(slot)}
                  title="Load state from this slot"
                >
                  <Upload size={14} />
                  Load
                </button>
                {item && (
                  <>
                    <button
                      className="btn btn-icon btn-sm"
                      onClick={() => onExportSlot(item)}
                      title="Download .ss file"
                    >
                      <Download size={14} />
                    </button>
                    <button
                      className="btn btn-icon btn-sm btn-danger-ghost"
                      onClick={() => onDeleteSlot(slot)}
                      title="Delete local state slot"
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {confirmSlot !== null && existingConfirmItem && (
        <div className="modal-backdrop" onClick={() => setConfirmSlot(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title warn-title">
                <AlertTriangle size={18} />
                <h2>Overwrite Slot {confirmSlot}?</h2>
              </div>
              <button className="btn btn-icon" onClick={() => setConfirmSlot(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              <p>
                <strong>Slot {confirmSlot}</strong> already has a saved state. Saving here will
                replace it:
              </p>

              <div className="state-row">
                <div className="state-thumb">
                  {existingConfirmThumb ? (
                    <img src={existingConfirmThumb} alt={`Slot ${confirmSlot}`} />
                  ) : (
                    <span>#{confirmSlot}</span>
                  )}
                </div>
                <div className="state-info">
                  <strong>Existing Save in Slot {confirmSlot}</strong>
                  <span className="muted-text">
                    {new Date(existingConfirmItem.updatedAt).toLocaleString()} •{' '}
                    {(existingConfirmItem.data.length / 1024).toFixed(0)} KB
                  </span>
                </div>
              </div>

              <div className="row-between">
                <span className="muted-text">This replaces the slot locally &amp; on Drive.</span>
                <div className="row-gap">
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setConfirmSlot(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      const target = confirmSlot;
                      setConfirmSlot(null);
                      onSaveSlot(target);
                    }}
                  >
                    <Save size={15} />
                    Overwrite Save
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
