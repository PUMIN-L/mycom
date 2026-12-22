/**
 * The alt text of a picture on a content page: the description the admin typed for it (editor
 * step 3.4) when it has any text, else `fallback` — what the picture always had (the page's
 * title; for a gallery's pictures, with "– รูปที่ N" after it), exactly as it was given.
 *
 * A description that is not text (stale or hand-made data) or only spaces is no description.
 */
export function pictureAlt(description: unknown, fallback: string): string {
  if (typeof description !== "string") return fallback;
  const text = description.trim();
  return text === "" ? fallback : text;
}
