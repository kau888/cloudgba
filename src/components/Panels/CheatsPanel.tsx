import React, { useRef, useState } from 'react';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { parseCheatsText, serializeMgbaCheatsFile } from '../../core/cheats';
import type { CheatEntry } from '../../types';

interface CheatsPanelProps {
  gameTitle: string;
  cheats: CheatEntry[];
  onChange: (nextCheats: CheatEntry[]) => void;
}

export const CheatsPanel: React.FC<CheatsPanelProps> = ({
  gameTitle,
  cheats,
  onChange,
}) => {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = code.trim();
    if (!cleanedCode) return;
    const entry: CheatEntry = {
      id: crypto.randomUUID(),
      name: name.trim() || `Cheat ${cheats.length + 1}`,
      code: cleanedCode,
      enabled: true,
    };
    onChange([...cheats, entry]);
    setName('');
    setCode('');
  };

  const toggleCheat = (id: string) => {
    onChange(
      cheats.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)),
    );
  };

  const removeCheat = (id: string) => {
    onChange(cheats.filter((c) => c.id !== id));
  };

  const handleExport = () => {
    const content = serializeMgbaCheatsFile(cheats, []);
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${gameTitle.replace(/[^\w-]+/g, '_')}.cheats`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (file: File) => {
    const text = await file.text();
    const imported = parseCheatsText(text);
    if (imported.length > 0) {
      onChange([...cheats, ...imported]);
    }
  };

  return (
    <div className="panel-section">
      <div className="row-between">
        <p className="muted-text">
          Supports GameShark, Action Replay, and CodeBreaker codes (multi-line supported).
        </p>
        <div className="row-gap">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => importRef.current?.click()}
          >
            <Upload size={14} /> Import
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={cheats.length === 0}
            onClick={handleExport}
          >
            <Download size={14} /> Export
          </button>
        </div>
      </div>

      <input
        ref={importRef}
        type="file"
        accept=".cheats,.cht,.txt"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImport(file);
          e.target.value = '';
        }}
      />

      <form className="cheat-form" onSubmit={handleAdd}>
        <input
          type="text"
          className="text-input"
          placeholder="Cheat name (e.g. Infinite Money)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <textarea
          className="text-input cheat-textarea"
          rows={3}
          placeholder={'Code lines (one per line):\n820257BC 423F\n820257BE 000F'}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-sm">
          <Plus size={14} /> Add &amp; Apply Cheat
        </button>
      </form>

      <div className="cheat-list">
        {cheats.length === 0 ? (
          <p className="muted-text">No cheats added for this game yet.</p>
        ) : (
          cheats.map((c) => (
            <div key={c.id} className="cheat-item">
              <label className="cheat-toggle">
                <input
                  type="checkbox"
                  checked={c.enabled}
                  onChange={() => toggleCheat(c.id)}
                />
                <div>
                  <strong>{c.name}</strong>
                  <pre>{c.code}</pre>
                </div>
              </label>
              <button
                type="button"
                className="btn btn-icon btn-sm btn-danger-ghost"
                onClick={() => removeCheat(c.id)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
