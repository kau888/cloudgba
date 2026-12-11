import { describe, expect, it } from 'vitest';
import {
  buildFreezeCheatLines,
  parseCheatsText,
  serializeMgbaCheatsFile,
} from '../cheats';

describe('cheats', () => {
  it('generates CodeBreaker raw write lines for 8/16/32-bit frozen watches', () => {
    expect(buildFreezeCheatLines(0x02025a10, 99, 'u8')).toEqual(['32025A10 0063']);
    expect(buildFreezeCheatLines(0x03001234, 5000, 'u16')).toEqual(['83001234 1388']);
    expect(buildFreezeCheatLines(0x02000100, 0x000f423f, 'u32')).toEqual([
      '82000100 423F',
      '82000102 000F',
    ]);
  });

  it('serializes enabled/disabled cheats and frozen watches in mGBA .cheats format', () => {
    const text = serializeMgbaCheatsFile(
      [
        {
          id: '1',
          name: 'Master Code',
          code: '000014D1 000A\n1003DAE6 0007',
          enabled: true,
        },
        {
          id: '2',
          name: 'Walk Through Walls',
          code: '7881A409 E2026E0C',
          enabled: false,
        },
      ],
      [
        {
          id: 'w1',
          label: 'HP',
          address: 0x02024024,
          dataType: 'u16',
          value: 999,
          frozen: true,
          displayHex: false,
        },
        {
          id: 'w2',
          label: 'Unfrozen',
          address: 0x02024026,
          dataType: 'u8',
          value: 5,
          frozen: false,
          displayHex: false,
        },
      ],
    );

    expect(text).toContain('# Master Code\n000014D1 000A\n1003DAE6 0007');
    expect(text).toContain('!disabled\n# Walk Through Walls\n7881A409 E2026E0C');
    expect(text).toContain('# [Freeze] HP\n82024024 03E7');
    expect(text).not.toContain('Unfrozen');
  });

  it('parses both mGBA .cheats and libretro .cht formats', () => {
    const mgbaParsed = parseCheatsText(
      '# Infinite Cash\n820257BC 423F\n\n!disabled\n# Disabled Cheat\n32025A10 0001\n',
    );
    expect(mgbaParsed).toHaveLength(2);
    expect(mgbaParsed[0].name).toBe('Infinite Cash');
    expect(mgbaParsed[0].enabled).toBe(true);
    expect(mgbaParsed[1].enabled).toBe(false);

    const libretroParsed = parseCheatsText(
      'cheats = 1\ncheat0_desc = "Max Gold"\ncheat0_enable = true\ncheat0_code = "820257BC 423F+820257BE 000F"\n',
    );
    expect(libretroParsed).toHaveLength(1);
    expect(libretroParsed[0].name).toBe('Max Gold');
    expect(libretroParsed[0].code).toBe('820257BC 423F\n820257BE 000F');
  });
});
