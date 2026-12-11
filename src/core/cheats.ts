import type { CheatEntry, MemoryDataType, MemoryWatch } from '../types';

/**
 * Formats a GBA RAM write as CodeBreaker/mGBA raw cheat lines so a memory watch
 * stays frozen every frame inside mGBA's native cheat engine.
 */
export function buildFreezeCheatLines(
  address: number,
  value: number,
  dataType: MemoryDataType,
): string[] {
  const addr = address >>> 0;
  const unsigned = value >>> 0;

  switch (dataType) {
    case 'u8':
    case 'i8': {
      const byteVal = unsigned & 0xff;
      return [`3${addr.toString(16).padStart(7, '0').toUpperCase()} ${byteVal.toString(16).padStart(4, '0').toUpperCase()}`];
    }
    case 'u16':
    case 'i16': {
      const aligned = addr & ~1;
      const halfVal = unsigned & 0xffff;
      return [`8${aligned.toString(16).padStart(7, '0').toUpperCase()} ${halfVal.toString(16).padStart(4, '0').toUpperCase()}`];
    }
    case 'u32':
    case 'i32': {
      const aligned = addr & ~3;
      const low = unsigned & 0xffff;
      const high = (unsigned >>> 16) & 0xffff;
      return [
        `8${aligned.toString(16).padStart(7, '0').toUpperCase()} ${low.toString(16).padStart(4, '0').toUpperCase()}`,
        `8${(aligned + 2).toString(16).padStart(7, '0').toUpperCase()} ${high.toString(16).padStart(4, '0').toUpperCase()}`,
      ];
    }
  }
}

/**
 * Serializes user cheats and frozen memory watches into mGBA's native `.cheats` file format.
 */
export function serializeMgbaCheatsFile(
  cheats: CheatEntry[],
  watches: MemoryWatch[],
): string {
  const sections: string[] = [];

  for (const cheat of cheats) {
    const cleanName = cheat.name.replace(/[\r\n]+/g, ' ').trim() || 'Cheat';
    const lines = cheat.code
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('!'));

    if (lines.length === 0) continue;

    const block: string[] = [];
    if (!cheat.enabled) {
      block.push('!disabled');
    }
    block.push(`# ${cleanName}`);
    block.push(...lines);
    sections.push(block.join('\n'));
  }

  for (const watch of watches) {
    if (!watch.frozen) continue;
    const label = (watch.label || `Freeze 0x${watch.address.toString(16).toUpperCase()}`)
      .replace(/[\r\n]+/g, ' ')
      .trim();
    const codeLines = buildFreezeCheatLines(watch.address, watch.value, watch.dataType);
    sections.push([`# [Freeze] ${label}`, ...codeLines].join('\n'));
  }

  return sections.join('\n\n') + (sections.length > 0 ? '\n' : '');
}

/**
 * Parses either mGBA `.cheats` format or libretro `.cht` format into CheatEntry items.
 */
export function parseCheatsText(raw: string): CheatEntry[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('cheats =')) {
    return parseLibretroCht(trimmed);
  }

  const entries: CheatEntry[] = [];
  const lines = raw.split(/\r?\n/);
  let nextDisabled = false;
  let currentName = '';
  let currentEnabled = true;
  let currentCodes: string[] = [];

  const flush = () => {
    if (currentCodes.length > 0) {
      entries.push({
        id: crypto.randomUUID(),
        name: currentName || `Cheat ${entries.length + 1}`,
        code: currentCodes.join('\n'),
        enabled: currentEnabled,
      });
    }
    currentName = '';
    currentEnabled = true;
    currentCodes = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('!')) {
      const directive = line.slice(1).trim().toLowerCase();
      if (directive === 'disabled') {
        nextDisabled = true;
      }
      continue;
    }
    if (line.startsWith('#')) {
      flush();
      currentName = line.slice(1).trim();
      currentEnabled = !nextDisabled;
      nextDisabled = false;
      continue;
    }
    if (!currentName && currentCodes.length === 0) {
      currentEnabled = !nextDisabled;
      nextDisabled = false;
    }
    currentCodes.push(line);
  }
  flush();
  return entries;
}

function parseLibretroCht(raw: string): CheatEntry[] {
  const map = new Map<number, { name?: string; code?: string; enabled?: boolean }>();
  for (const rawLine of raw.split(/\r?\n/)) {
    const m = rawLine.trim().match(/^cheat(\d+)_(desc|name|code|enable)\s*=\s*(.+)$/);
    if (!m) continue;
    const idx = Number(m[1]);
    const field = m[2];
    let val = m[3].trim();
    if (val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    }
    const item = map.get(idx) ?? {};
    if (field === 'desc' || field === 'name') item.name = val;
    if (field === 'code') item.code = val.split('+').map((s) => s.trim()).join('\n');
    if (field === 'enable') item.enabled = val.toLowerCase() === 'true';
    map.set(idx, item);
  }

  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .filter(([, v]) => v.code)
    .map(([idx, v]) => ({
      id: crypto.randomUUID(),
      name: v.name || `Cheat ${idx + 1}`,
      code: v.code || '',
      enabled: v.enabled ?? true,
    }));
}
