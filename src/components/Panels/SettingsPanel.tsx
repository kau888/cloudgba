import React, { useRef, useState } from 'react';
import { Gamepad2, RotateCcw, Upload, X } from 'lucide-react';
import { formatKeyCode } from '../../core/inputManager';
import {
  DEFAULT_KEY_BINDINGS,
  GBA_BUTTONS,
  type AppSettings,
  type AspectMode,
  type GbaButton,
  type TouchVisibility,
} from '../../types';

interface SettingsPanelProps {
  settings: AppSettings;
  connectedGamepads: string[];
  hasCustomBios: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUploadBios: (file: File) => void;
  onClearBios: () => void;
}

const KEY_TARGETS: Array<GbaButton | 'FastForward'> = [...GBA_BUTTONS, 'FastForward'];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  settings,
  connectedGamepads,
  hasCustomBios,
  onUpdateSettings,
  onUploadBios,
  onClearBios,
}) => {
  const [listeningFor, setListeningFor] = useState<GbaButton | 'FastForward' | null>(null);
  const biosInputRef = useRef<HTMLInputElement>(null);

  const handleCaptureKey = (target: GbaButton | 'FastForward', e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onUpdateSettings({
      keyBindings: {
        ...settings.keyBindings,
        [target]: e.code,
      },
    });
    setListeningFor(null);
  };

  return (
    <div className="panel-section">
      <div className="setting-group">
        <h3>Display &amp; Audio</h3>
        <div className="setting-row">
          <span>Aspect / Scaling</span>
          <select
            className="text-input input-sm"
            value={settings.aspectMode}
            onChange={(e) => onUpdateSettings({ aspectMode: e.target.value as AspectMode })}
          >
            <option value="fit">Fit Screen (Keep 3:2)</option>
            <option value="integer">Pixel-Perfect (Integer)</option>
            <option value="fill">Fill Entire Screen (Stretch)</option>
          </select>
        </div>

        <label className="setting-row">
          <span>LCD Grid Filter</span>
          <input
            type="checkbox"
            checked={settings.lcdFilter}
            onChange={(e) => onUpdateSettings({ lcdFilter: e.target.checked })}
          />
        </label>

        <label className="setting-row">
          <span>Show Clock &amp; Battery HUD</span>
          <input
            type="checkbox"
            checked={settings.showStatusHud}
            onChange={(e) => onUpdateSettings({ showStatusHud: e.target.checked })}
          />
        </label>

        <div className="setting-row">
          <span>Fast-Forward Speed ({settings.fastForwardMultiplier}x)</span>
          <select
            className="text-input input-sm"
            value={settings.fastForwardMultiplier}
            onChange={(e) =>
              onUpdateSettings({ fastForwardMultiplier: Number(e.target.value) })
            }
          >
            <option value={2}>2x</option>
            <option value={3}>3x</option>
            <option value={4}>4x</option>
            <option value={6}>6x</option>
          </select>
        </div>

        <div className="setting-row">
          <span>Volume ({Math.round(settings.volume * 100)}%)</span>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={settings.volume}
            onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="setting-group">
        <h3>Touch Controls (Android / Tablet)</h3>
        <div className="setting-row">
          <span>Visibility</span>
          <select
            className="text-input input-sm"
            value={settings.touchVisibility}
            onChange={(e) =>
              onUpdateSettings({ touchVisibility: e.target.value as TouchVisibility })
            }
          >
            <option value="auto">Auto (Touch Devices)</option>
            <option value="always">Always Show</option>
            <option value="hidden">Hide</option>
          </select>
        </div>

        <label className="setting-row">
          <span>Show On-Screen FF Button</span>
          <input
            type="checkbox"
            checked={settings.showTouchFastForward}
            onChange={(e) => onUpdateSettings({ showTouchFastForward: e.target.checked })}
          />
        </label>

        <div className="setting-row">
          <span>Opacity ({Math.round(settings.touchOpacity * 100)}%)</span>
          <input
            type="range"
            min={0.25}
            max={1}
            step={0.05}
            value={settings.touchOpacity}
            onChange={(e) => onUpdateSettings({ touchOpacity: Number(e.target.value) })}
          />
        </div>

        <div className="setting-row">
          <span>Scale ({Math.round(settings.touchScale * 100)}%)</span>
          <input
            type="range"
            min={0.75}
            max={1.25}
            step={0.05}
            value={settings.touchScale}
            onChange={(e) => onUpdateSettings({ touchScale: Number(e.target.value) })}
          />
        </div>

        <div className="setting-row">
          <span>Button Position (+{settings.touchBottomOffset}px)</span>
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={settings.touchBottomOffset <= 0}
              onClick={() =>
                onUpdateSettings({
                  touchBottomOffset: Math.max(0, settings.touchBottomOffset - 16),
                })
              }
            >
              Down
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={settings.touchBottomOffset >= 260}
              onClick={() =>
                onUpdateSettings({
                  touchBottomOffset: Math.min(260, settings.touchBottomOffset + 16),
                })
              }
            >
              Up
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              disabled={settings.touchBottomOffset === 0}
              onClick={() => onUpdateSettings({ touchBottomOffset: 0 })}
            >
              Reset
            </button>
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={260}
          step={4}
          value={settings.touchBottomOffset}
          onChange={(e) =>
            onUpdateSettings({ touchBottomOffset: Number(e.target.value) })
          }
        />
      </div>

      <div className="setting-group">
        <div className="row-between">
          <h3>Keyboard Mapping</h3>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() =>
              onUpdateSettings({ keyBindings: { ...DEFAULT_KEY_BINDINGS } })
            }
          >
            <RotateCcw size={13} /> Reset
          </button>
        </div>
        <div className="keymap-grid">
          {KEY_TARGETS.map((target) => (
            <button
              key={target}
              type="button"
              className={`keymap-btn ${listeningFor === target ? 'listening' : ''}`}
              onClick={() => setListeningFor(target)}
              onKeyDown={(e) => {
                if (listeningFor === target) handleCaptureKey(target, e);
              }}
            >
              <span>{target}</span>
              <code>
                {listeningFor === target
                  ? 'Press any key...'
                  : formatKeyCode(settings.keyBindings[target])}
              </code>
            </button>
          ))}
        </div>
      </div>

      <div className="setting-group">
        <h3>USB / Bluetooth Gamepad</h3>
        <div className="gamepad-status">
          <Gamepad2 size={16} />
          <span>
            {connectedGamepads.length > 0
              ? connectedGamepads.join(', ')
              : 'No controller detected — press any button on your controller to wake it.'}
          </span>
        </div>
      </div>

      <div className="setting-group">
        <h3>Device &amp; BIOS</h3>
        <div className="setting-row">
          <span>Device Name</span>
          <input
            type="text"
            className="text-input input-sm"
            value={settings.deviceName}
            onChange={(e) => onUpdateSettings({ deviceName: e.target.value })}
          />
        </div>

        <div className="setting-row">
          <span>
            BIOS:{' '}
            <strong>{hasCustomBios ? 'Custom gba_bios.bin' : 'Built-in HLE BIOS'}</strong>
          </span>
          <div className="row-gap">
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => biosInputRef.current?.click()}
            >
              <Upload size={13} /> Custom BIOS
            </button>
            {hasCustomBios && (
              <button
                type="button"
                className="btn btn-icon btn-xs btn-danger-ghost"
                onClick={onClearBios}
                title="Remove custom BIOS"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
        <input
          ref={biosInputRef}
          type="file"
          accept=".bin"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUploadBios(file);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
};
