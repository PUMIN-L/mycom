// The text of the quotation paper's หมายเหตุ block — pure, with no imports. The block holds the conditions that have text (one bullet
// each), then — after an EMPTY line — the note; each part only when filled. It lived inside `quotePaperParts`; it is its own module
// now because TWO places must agree on when the block is EMPTY (the owner, 2026-12-19: an empty one is drawn as a click-to-fill hint while
// the quotation is being made and warned about, never printed): `quotePaperParts` (what the paper prints, and where a click on the
// block leads) and `quoteProblems` (the summary bar's warning). Both call this, so "empty" can never mean two things.
//
// Tolerant of an old saved quotation, which is client data: `conditions` that is not a list reads as none, an entry that is not an
// object (null, a string…) is skipped, a label / value / note that is not a string is empty.

/** A saved value that may be missing or of another shape: a string is trimmed, anything else is empty. */
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/**
 * What the หมายเหตุ block says: "• label: value" for each condition that has either part (just "• label" or "• value" with one), a
 * blank line, then the note as it was typed (its own line breaks kept). "" when the block has nothing to say — no condition with text
 * and a note that is blank (spaces, tabs and line breaks only).
 */
export function quoteNoteText(q: { conditions?: unknown; note?: unknown }): string {
  const list: unknown[] = Array.isArray(q.conditions) ? q.conditions : [];
  const bullets = list
    .map((c) => {
      const entry = (c ?? {}) as { label?: unknown; value?: unknown };
      return { label: text(entry.label), value: text(entry.value) };
    })
    .filter((c) => c.label !== "" || c.value !== "")
    .map((c) => (c.label !== "" && c.value !== "" ? `• ${c.label}: ${c.value}` : `• ${c.label || c.value}`));
  const parts: string[] = [];
  if (bullets.length > 0) parts.push(bullets.join("\n"));
  if (typeof q.note === "string" && q.note.trim() !== "") parts.push(q.note);
  return parts.join("\n\n");
}
