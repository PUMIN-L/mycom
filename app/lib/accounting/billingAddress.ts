// The billing note's address breaks to a new line at the district — the owner
// (2026-12-08): "ตั้งแต่ อำเภอ ให้ลงมาบรรทัดใหม่ให้มาอยู่หน้า 11000", so the postcode is
// not left alone on a line of its own. FlowAccount's sample breaks the customer's
// Bangkok address at "เขต" the same way. Done when the paper is drawn, after
// spaceAddressLabels, never in the stored text, and on this paper only (the
// invoice, the receipt and the credit note keep their addresses as they were).
// Pure and client-safe. No lookbehind (older iOS Safari cannot parse one).
//
// The first district marker that starts a word gets a line break in place of the
// whitespace before it:
//   • "อำเภอ";
//   • "อ." before a name — not before another abbreviation ("อ.ส.ม.");
//   • "เขต" — only in a Bangkok address (กรุงเทพ / กทม), and not "เขตอุตสาหกรรม" or
//     "เขตประกอบการ…", which are places.
// Left alone: no marker; a marker at the very start (nothing is above it); a marker
// that already starts a line; an address with a line break of its own above the
// marker (the writer's layout). A name too long for its line wraps by itself.

/** Horizontal white space — what turns into the line break. */
const GAP = "[ \\t\\u00A0]";
/** A Thai consonant or leading vowel: the name after a label. */
const NAME = "[\\u0E01-\\u0E2E\\u0E40-\\u0E44]";

/** Each marker as a pattern that, after a gap, starts a word. */
const AMPHOE = /อำเภอ/;
/** "อ." then a name — not another abbreviation: "อ.ส.ม." has a consonant and a dot straight after. */
const SHORT_AMPHOE = new RegExp(`อ\\.${GAP}?(?=${NAME})(?![\\u0E01-\\u0E2E]\\.)`);
/** "เขต" that is not "เขตอุตสาหกรรม" / "เขตประกอบการ". */
const KHET = new RegExp(`เขต(?!${GAP}?(?:อุตสาหกรรม|ประกอบการ))`);
const BANGKOK = /กรุงเทพ|กทม/;

/** The index of the first marker that starts a word (the character before it is a gap), or -1. */
function firstMarker(text: string): number {
  const markers = [AMPHOE, SHORT_AMPHOE];
  if (BANGKOK.test(text)) markers.push(KHET);
  let best = -1;
  for (const marker of markers) {
    const re = new RegExp(marker.source, "g");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      // Starts a word: a gap sits right before it (so it is never at index 0, and never inside a word).
      if (m.index > 0 && new RegExp(`^${GAP}$`).test(text[m.index - 1])) {
        if (best < 0 || m.index < best) best = m.index;
        break;
      }
    }
  }
  return best;
}

/** `text` with a line break before its first district marker (see above); unchanged when there is none to make. */
export function breakAtDistrict(text: string): string {
  if (!text) return text;
  const at = firstMarker(text);
  if (at < 0) return text;
  const above = text.slice(0, at);
  // Nothing above it but spaces: it IS the start. A line break above it already: the writer's own layout.
  if (above.trim() === "" || /[\r\n]/.test(above)) return text;
  return `${above.replace(new RegExp(`${GAP}+$`), "")}\n${text.slice(at)}`;
}
