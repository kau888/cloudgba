import React, { useState } from 'react';
import { Bookmark, Lock, RotateCcw, Search, Trash2, Unlock } from 'lucide-react';
import {
  extractRamFromState,
  firstScan,
  formatHexAddress,
  formatMemoryValue,
  nextScan,
  parseMemoryInput,
  patchRamInState,
  type ScanMatch,
  type ScanSession,
} from '../../core/memoryScanner';
import type { MemoryDataType, MemoryRegion, MemoryScanMode, MemoryWatch } from '../../types';

interface MemoryEditorPanelProps {
  watches: MemoryWatch[];
  onCaptureState: () => Uint8Array | null;
  onRestoreState: (stateBytes: Uint8Array) => boolean;
  onUpdateWatches: (nextWatches: MemoryWatch[]) => void;
}

const MAX_DISPLAY_ROWS = 120;

export const MemoryEditorPanel: React.FC<MemoryEditorPanelProps> = ({
  watches,
  onCaptureState,
  onRestoreState,
  onUpdateWatches,
}) => {
  const [tab, setTab] = useState<'scanner' | 'bookmarks'>('scanner');
  const [region, setRegion] = useState<MemoryRegion>('all');
  const [dataType, setDataType] = useState<MemoryDataType>('u16');
  const [displayHex, setDisplayHex] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [session, setSession] = useState<ScanSession | null>(null);
  const [editingAddr, setEditingAddr] = useState<number | null>(null);
  const [editValueInput, setEditValueInput] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const captureRam = async () => {
    const state = onCaptureState();
    if (!state) {
      throw new Error('Could not read emulator state while game is running.');
    }
    const ram = await extractRamFromState(state);
    return { state, ram };
  };

  const handleFirstScan = async (mode: 'exact' | 'unknown') => {
    setBusy(true);
    setStatusMsg(null);
    try {
      let targetValue = 0;
      if (mode === 'exact') {
        const parsed = parseMemoryInput(searchInput);
        if (parsed === null) {
          setStatusMsg('Enter a valid number or 0xHEX value first.');
          return;
        }
        targetValue = parsed;
      }

      const { ram } = await captureRam();
      const result = firstScan(ram, {
        region,
        dataType,
        mode,
        targetValue,
      });
      setSession(result);
      setStatusMsg(
        mode === 'unknown'
          ? 'Initial RAM snapshot captured. Change the value in-game, then use Increased/Decreased/Changed.'
          : `Found ${result.matches.length.toLocaleString()} matching addresses.`,
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setBusy(false);
    }
  };

  const handleNextScan = async (mode: MemoryScanMode) => {
    if (!session) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      let targetValue = 0;
      if (mode === 'exact' || mode === 'greater' || mode === 'less') {
        const parsed = parseMemoryInput(searchInput);
        if (parsed === null) {
          setStatusMsg('Enter a target value first.');
          return;
        }
        targetValue = parsed;
      }

      const { ram } = await captureRam();
      const next = nextScan(ram, session, { mode, targetValue });
      setSession(next);
      setStatusMsg(`Narrowed down to ${next.matches.length.toLocaleString()} matches.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Filter failed');
    } finally {
      setBusy(false);
    }
  };

  const handleWriteValue = async (
    address: number,
    rawValue: string,
    type: MemoryDataType,
  ) => {
    const parsed = parseMemoryInput(rawValue);
    if (parsed === null) {
      setStatusMsg('Enter a valid number or 0xHEX value.');
      return;
    }
    setBusy(true);
    try {
      const state = onCaptureState();
      if (!state) throw new Error('Failed to capture state');
      const patched = await patchRamInState(state, address, parsed, type);
      const ok = onRestoreState(patched);
      if (!ok) throw new Error('Failed to restore patched state');

      if (session) {
        setSession({
          ...session,
          matches: session.matches.map((m) =>
            m.address === address ? { ...m, previousValue: m.value, value: parsed } : m,
          ),
        });
      }
      onUpdateWatches(
        watches.map((w) => (w.address === address ? { ...w, value: parsed } : w)),
      );
      setEditingAddr(null);
      setStatusMsg(`Wrote ${parsed} to ${formatHexAddress(address)}.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Write failed');
    } finally {
      setBusy(false);
    }
  };

  const handleBookmark = (match: ScanMatch, freeze: boolean) => {
    if (!session) return;
    const existing = watches.find((w) => w.address === match.address);
    if (existing) {
      onUpdateWatches(
        watches.map((w) =>
          w.address === match.address
            ? { ...w, value: match.value, frozen: freeze ? !w.frozen : w.frozen }
            : w,
        ),
      );
      return;
    }

    const nextWatch: MemoryWatch = {
      id: crypto.randomUUID(),
      label: formatHexAddress(match.address),
      address: match.address,
      dataType: session.dataType,
      value: match.value,
      frozen: freeze,
      displayHex,
    };
    onUpdateWatches([...watches, nextWatch]);
    setStatusMsg(
      freeze
        ? `Froze ${formatHexAddress(match.address)} at ${match.value}.`
        : `Bookmarked ${formatHexAddress(match.address)}.`,
    );
  };

  const isFrozen = (address: number) =>
    watches.some((w) => w.address === address && w.frozen);

  return (
    <div className="panel-section">
      <div className="subtabs">
        <button
          type="button"
          className={`subtab ${tab === 'scanner' ? 'active' : ''}`}
          onClick={() => setTab('scanner')}
        >
          <Search size={14} /> RAM Search
        </button>
        <button
          type="button"
          className={`subtab ${tab === 'bookmarks' ? 'active' : ''}`}
          onClick={() => setTab('bookmarks')}
        >
          <Bookmark size={14} /> Saved / Frozen ({watches.length})
        </button>
      </div>

      {tab === 'scanner' ? (
        <>
          <div className="mem-controls-grid">
            <select
              className="text-input"
              value={region}
              disabled={session !== null}
              onChange={(e) => setRegion(e.target.value as MemoryRegion)}
            >
              <option value="all">All Work RAM (288 KB)</option>
              <option value="ewram">EWRAM 0x02000000 (256 KB)</option>
              <option value="iwram">IWRAM 0x03000000 (32 KB)</option>
            </select>

            <select
              className="text-input"
              value={dataType}
              disabled={session !== null}
              onChange={(e) => setDataType(e.target.value as MemoryDataType)}
            >
              <option value="u8">8-bit Unsigned (0..255)</option>
              <option value="i8">8-bit Signed</option>
              <option value="u16">16-bit Unsigned (0..65535)</option>
              <option value="i16">16-bit Signed</option>
              <option value="u32">32-bit Unsigned</option>
              <option value="i32">32-bit Signed</option>
            </select>

            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={displayHex}
                onChange={(e) => setDisplayHex(e.target.checked)}
              />
              Hex
            </label>
          </div>

          <div className="row-gap">
            <input
              type="text"
              className="text-input flex-1"
              placeholder="Value (e.g. 100 or 0x64)"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            {!session ? (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={busy}
                  onClick={() => void handleFirstScan('exact')}
                >
                  First Scan
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy}
                  onClick={() => void handleFirstScan('unknown')}
                >
                  Unknown
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSession(null);
                  setStatusMsg(null);
                }}
              >
                <RotateCcw size={14} /> New Scan
              </button>
            )}
          </div>

          {session && (
            <div className="filter-pills">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => void handleNextScan('exact')}
              >
                Exact
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleNextScan('increased')}
              >
                Increased
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleNextScan('decreased')}
              >
                Decreased
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleNextScan('changed')}
              >
                Changed
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => void handleNextScan('unchanged')}
              >
                Unchanged
              </button>
            </div>
          )}

          {statusMsg && <div className="sync-msg">{statusMsg}</div>}

          {session && session.matches.length > 0 && (
            <div className="mem-table-wrap">
              <table className="mem-table">
                <thead>
                  <tr>
                    <th>Address</th>
                    <th>Value</th>
                    <th>Prev</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {session.matches.slice(0, MAX_DISPLAY_ROWS).map((m) => (
                    <tr key={m.address}>
                      <td>
                        <code>{formatHexAddress(m.address)}</code>
                      </td>
                      <td>
                        {editingAddr === m.address ? (
                          <div className="row-gap">
                            <input
                              type="text"
                              className="text-input input-xs"
                              value={editValueInput}
                              onChange={(e) => setEditValueInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void handleWriteValue(
                                    m.address,
                                    editValueInput,
                                    session.dataType,
                                  );
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() =>
                                void handleWriteValue(
                                  m.address,
                                  editValueInput,
                                  session.dataType,
                                )
                              }
                            >
                              Set
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="link-value"
                            title="Click to edit value"
                            onClick={() => {
                              setEditingAddr(m.address);
                              setEditValueInput(
                                formatMemoryValue(m.value, session.dataType, displayHex),
                              );
                            }}
                          >
                            {formatMemoryValue(m.value, session.dataType, displayHex)}
                          </button>
                        )}
                      </td>
                      <td className="muted-text">
                        {formatMemoryValue(m.previousValue, session.dataType, displayHex)}
                      </td>
                      <td>
                        <div className="row-gap">
                          <button
                            type="button"
                            className={`btn btn-icon btn-xs ${
                              isFrozen(m.address) ? 'btn-accent-active' : ''
                            }`}
                            title="Freeze value every frame"
                            onClick={() => handleBookmark(m, true)}
                          >
                            {isFrozen(m.address) ? <Lock size={13} /> : <Unlock size={13} />}
                          </button>
                          <button
                            type="button"
                            className="btn btn-icon btn-xs"
                            title="Bookmark address"
                            onClick={() => handleBookmark(m, false)}
                          >
                            <Bookmark size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {session.matches.length > MAX_DISPLAY_ROWS && (
                <p className="muted-text">
                  Showing first {MAX_DISPLAY_ROWS} of {session.matches.length.toLocaleString()}{' '}
                  matches. Filter further to narrow results.
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="cheat-list">
          {watches.length === 0 ? (
            <p className="muted-text">
              Bookmark or freeze an address from RAM Search to keep it here (syncs with Google
              Drive).
            </p>
          ) : (
            watches.map((w) => (
              <div key={w.id} className="watch-row">
                <div className="watch-meta">
                  <input
                    type="text"
                    className="text-input input-sm"
                    value={w.label}
                    onChange={(e) =>
                      onUpdateWatches(
                        watches.map((item) =>
                          item.id === w.id ? { ...item, label: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <span className="muted-text">
                    <code>{formatHexAddress(w.address)}</code> ({w.dataType})
                  </span>
                </div>

                <div className="row-gap">
                  <input
                    type="text"
                    className="text-input input-xs"
                    value={String(w.value)}
                    onChange={(e) => {
                      const val = parseMemoryInput(e.target.value);
                      if (val !== null) {
                        onUpdateWatches(
                          watches.map((item) =>
                            item.id === w.id ? { ...item, value: val } : item,
                          ),
                        );
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => void handleWriteValue(w.address, String(w.value), w.dataType)}
                  >
                    Write
                  </button>
                  <button
                    type="button"
                    className={`btn btn-icon btn-xs ${w.frozen ? 'btn-accent-active' : ''}`}
                    title={w.frozen ? 'Unfreeze' : 'Freeze value'}
                    onClick={() =>
                      onUpdateWatches(
                        watches.map((item) =>
                          item.id === w.id ? { ...item, frozen: !item.frozen } : item,
                        ),
                      )
                    }
                  >
                    {w.frozen ? <Lock size={14} /> : <Unlock size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon btn-xs btn-danger-ghost"
                    onClick={() => onUpdateWatches(watches.filter((item) => item.id !== w.id))}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
