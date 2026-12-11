import React from 'react';
import { Download, Save, Trash2, Upload } from 'lucide-react';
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
  const bySlot = new Map(states.map((s) => [s.slot, s]));

  return (
    <div className="panel-section">
      <p className="muted-text">
        Save states work across Windows and Android (same mGBA core) and sync to Google Drive.
      </p>

      <div className="state-list">
        {SLOTS.map((slot) => {
          const item = bySlot.get(slot);
          return (
            <div key={slot} className="state-row">
              <div className="state-thumb">
                {item?.thumbnail ? (
                  <img src={item.thumbnail} alt={`Slot ${slot}`} />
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
                  onClick={() => onSaveSlot(slot)}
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
    </div>
  );
};
