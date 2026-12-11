// The "small picture" warning: when the admin uploads a picture whose longer
// side is under SMALL_PICTURE_PX, a toast says that enlarging it may not look
// sharp. It is only a warning — the upload goes through either way — so
// measuring must never fail, or wait for long: every problem is "not small".

export const SMALL_PICTURE_PX = 1000;

/** How long to wait for the browser to read the file before giving up. */
const MEASURE_TIMEOUT_MS = 4000;

export interface PictureSize {
  w: number;
  h: number;
}

/**
 * The size of the chosen file, measured in the browser with createImageBitmap —
 * or null when its LONGER side is 1000 px or more. No createImageBitmap, a file
 * it cannot read, anything thrown, or no answer in time: null (never blocks an
 * upload).
 */
export async function smallPictureSize(file: Blob): Promise<PictureSize | null> {
  if (typeof createImageBitmap !== "function") return null;
  const measure = async (): Promise<PictureSize | null> => {
    const bitmap = await createImageBitmap(file);
    const w = bitmap.width;
    const h = bitmap.height;
    bitmap.close();
    return w > 0 && h > 0 && Math.max(w, h) < SMALL_PICTURE_PX ? { w, h } : null;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), MEASURE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([measure(), giveUp]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The warning for what was just uploaded — one entry per file, null for a file
 * that is not small. Nothing small: "". One picture and it is small: its size.
 * Several at once: how many of them are small.
 */
export function smallPictureWarning(sizes: (PictureSize | null)[]): string {
  const small = sizes.filter((size): size is PictureSize => size !== null);
  if (small.length === 0) return "";
  if (sizes.length === 1) return `ภาพนี้เล็ก (${small[0].w}×${small[0].h}) ขยายแล้วอาจไม่ชัด`;
  return `มี ${small.length} ภาพที่เล็ก ขยายแล้วอาจไม่ชัด`;
}
