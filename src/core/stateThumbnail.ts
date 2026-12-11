import { isPngBytes } from './memoryScanner';

/**
 * Resolves a displayable data URL thumbnail from a SaveStateRecord.
 * mGBA save states (`SAVESTATE_ALL`) are valid PNG images with an embedded `gbAs` chunk,
 * so even states downloaded from Google Drive render a screenshot thumbnail.
 */
export function resolveStateThumbnail(state: {
  data: Uint8Array;
  thumbnail?: string;
}): string | undefined {
  if (state.thumbnail) return state.thumbnail;
  if (!isPngBytes(state.data)) return undefined;

  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < state.data.length; i += chunk) {
    const slice = state.data.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return `data:image/png;base64,${btoa(binary)}`;
}
