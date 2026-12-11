/**
 * The browser asks sites to save data (Save-Data / Lite mode). A visitor like
 * that gets no background loading of pictures: the gallery and the full-screen
 * viewer fetch a picture only when it is wanted.
 */
export function browserSavesData(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}
