import type { AspectMode } from '../types';

export const GBA_NATIVE_WIDTH = 240;
export const GBA_NATIVE_HEIGHT = 160;

/**
 * mGBA's WebGL backend locks internal viewport rendering to integer multiples of 240x160.
 * On Android devices with fractional devicePixelRatio (e.g. 1.75, 2.625, 2.75), mGBA sets
 * canvas dimensions to 240*dpr x 160*dpr, leaving wide black letterbox/pillarbox margins
 * inside the canvas texture. This returns the inverse scale factors needed to crop those
 * internal margins cleanly inside an `overflow: hidden` frame.
 */
export function computeMgbaCanvasCrop(
  canvasWidth: number,
  canvasHeight: number,
): { scaleX: number; scaleY: number } {
  if (
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth < GBA_NATIVE_WIDTH ||
    canvasHeight < GBA_NATIVE_HEIGHT
  ) {
    return { scaleX: 1, scaleY: 1 };
  }

  const intScale = Math.max(
    1,
    Math.floor(Math.min(canvasWidth / GBA_NATIVE_WIDTH, canvasHeight / GBA_NATIVE_HEIGHT)),
  );
  const drawnW = GBA_NATIVE_WIDTH * intScale;
  const drawnH = GBA_NATIVE_HEIGHT * intScale;

  return {
    scaleX: canvasWidth / drawnW,
    scaleY: canvasHeight / drawnH,
  };
}

export function computeStageFrameSize(
  availW: number,
  availH: number,
  aspectMode: AspectMode,
  devicePixelRatio = 1,
  fullWidthPortrait = false,
): { w: number; h: number } {
  const safeW = Math.max(1, availW);
  const safeH = Math.max(1, availH);

  if (aspectMode === 'fill') {
    return {
      w: Math.max(1, Math.floor(safeW)),
      h: Math.max(1, Math.floor(safeH)),
    };
  }

  if (fullWidthPortrait) {
    const fullWidthHeight = (safeW * GBA_NATIVE_HEIGHT) / GBA_NATIVE_WIDTH;
    if (safeH >= fullWidthHeight) {
      return {
        w: Math.max(1, Math.round(safeW)),
        h: Math.max(1, Math.round(fullWidthHeight)),
      };
    }
  }

  if (aspectMode === 'integer') {
    const dpr =
      Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const physMult = Math.max(
      1,
      Math.floor(
        Math.min((safeW * dpr) / GBA_NATIVE_WIDTH, (safeH * dpr) / GBA_NATIVE_HEIGHT),
      ),
    );
    return {
      w: Math.min(
        Math.floor(safeW),
        Math.max(1, Math.floor((GBA_NATIVE_WIDTH * physMult) / dpr)),
      ),
      h: Math.min(
        Math.floor(safeH),
        Math.max(1, Math.floor((GBA_NATIVE_HEIGHT * physMult) / dpr)),
      ),
    };
  }

  const scale = Math.min(safeW / GBA_NATIVE_WIDTH, safeH / GBA_NATIVE_HEIGHT);
  return {
    w: Math.max(1, Math.floor(GBA_NATIVE_WIDTH * scale)),
    h: Math.max(1, Math.floor(GBA_NATIVE_HEIGHT * scale)),
  };
}
