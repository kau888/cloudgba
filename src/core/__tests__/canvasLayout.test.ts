import { describe, expect, it } from 'vitest';
import { computeMgbaCanvasCrop, computeStageFrameSize } from '../canvasLayout';

describe('canvasLayout', () => {
  it('returns 1x1 crop for integer DPR canvas sizes', () => {
    expect(computeMgbaCanvasCrop(240, 160)).toEqual({ scaleX: 1, scaleY: 1 });
    expect(computeMgbaCanvasCrop(480, 320)).toEqual({ scaleX: 1, scaleY: 1 });
    expect(computeMgbaCanvasCrop(720, 480)).toEqual({ scaleX: 1, scaleY: 1 });
  });

  it('computes exact inverse crop factors for fractional Android devicePixelRatio sizes', () => {
    // dpr = 1.75 -> 420x280 canvas, mGBA integer-locks drawing to 240x160
    const dpr175 = computeMgbaCanvasCrop(420, 280);
    expect(dpr175.scaleX).toBeCloseTo(1.75, 4);
    expect(dpr175.scaleY).toBeCloseTo(1.75, 4);

    // dpr = 2.625 -> 630x420 canvas, mGBA integer-locks drawing to 480x320
    const dpr2625 = computeMgbaCanvasCrop(630, 420);
    expect(dpr2625.scaleX).toBeCloseTo(630 / 480, 4);
    expect(dpr2625.scaleY).toBeCloseTo(420 / 320, 4);

    // dpr = 2.75 -> 660x440 canvas, mGBA integer-locks drawing to 480x320
    const dpr275 = computeMgbaCanvasCrop(660, 440);
    expect(dpr275.scaleX).toBeCloseTo(660 / 480, 4);
    expect(dpr275.scaleY).toBeCloseTo(440 / 320, 4);
  });

  it('computes full-width portrait fit, full-height landscape fit, integer, and fill sizes', () => {
    // Portrait phone (390x760) in fit mode -> fills 390px width at 3:2 (390x260)
    expect(computeStageFrameSize(390, 760, 'fit')).toEqual({ w: 390, h: 260 });

    // Landscape phone (840x380) in fit mode -> fills 380px height at 3:2 (570x380)
    expect(computeStageFrameSize(840, 380, 'fit')).toEqual({ w: 570, h: 380 });

    // Fill mode -> uses entire available area
    expect(computeStageFrameSize(840, 380, 'fill')).toEqual({ w: 840, h: 380 });

    // Integer mode at 1x DPR -> largest 240x160 multiple that fits
    expect(computeStageFrameSize(840, 380, 'integer', 1)).toEqual({ w: 480, h: 320 });

    // Integer mode on high-DPI Android portrait (390px wide @ 2.625 DPR -> 1023px physical -> 4x = 960px -> 365x243 CSS px)
    const droidPortraitInt = computeStageFrameSize(390, 720, 'integer', 2.625);
    expect(droidPortraitInt.w).toBeGreaterThan(350);
    expect(droidPortraitInt.h).toBeGreaterThan(230);

    // Integer mode on high-DPI Android landscape with menu bar visible (840x320 @ 3.0 DPR -> 960px tall -> 6x = 1440x960 -> 480x320 CSS px)
    const droidLandscapeInt = computeStageFrameSize(840, 320, 'integer', 3);
    expect(droidLandscapeInt).toEqual({ w: 480, h: 320 });

    // Portrait mobile with fullWidthPortrait=true and enough height -> spans 100% width in both fit and integer
    expect(computeStageFrameSize(412, 750, 'fit', 2.625, true)).toEqual({ w: 412, h: 275 });
    expect(computeStageFrameSize(412, 750, 'integer', 2.625, true)).toEqual({ w: 412, h: 275 });

    // Portrait with insufficient height (e.g. split-screen 412x200) -> falls back to fitting height
    expect(computeStageFrameSize(412, 200, 'fit', 2.625, true)).toEqual({ w: 300, h: 200 });
  });
});
