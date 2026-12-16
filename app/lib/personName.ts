// How a contact person's name is PRINTED on a paper. Pure and display only: it returns a new string and never touches
// what is stored, so a form's input, the saved JSON and the database keep the name exactly as it was typed.

/**
 * Thai titles. A name that STARTS with one of these is printed as it is. A plain prefix match is enough for Thai (there are
 * no word breaks to look for), the longer title first so "นางสาว" is never read as "นาง" + "สาว…".
 */
export const PERSON_TITLES = ["นางสาว", "น.ส.", "นาง", "นาย", "คุณ", "ดร."] as const;

/**
 * English titles, matched whatever the case and with or without the dot — but only as a whole word: the title must be followed
 * by a dot, a space or the end of the name, so "Drew", "Mrsomething" and "Missy" are names, not titles. The longer title first.
 */
export const ENGLISH_PERSON_TITLES = ["Mrs", "Miss", "Mr", "Ms", "Dr"] as const;

const ENGLISH_TITLE = new RegExp(`^(?:${ENGLISH_PERSON_TITLES.join("|")})(?=$|[.\\s])`, "i");

/**
 * A contact person's name as the paper prints it (the owner, 2026-12-16: "ผู้ติดต่อ ชื่อบริษัทลูกค้า หรือ บริษัทซัพพลายเออร์
 * ให้ใส่คำว่า "คุณ" นำหน้าชื่อตลอด"): "คุณ" in front, with no space — "พาคุเยน ชังกุ" → "คุณพาคุเยน ชังกุ".
 *
 * - A name that already starts with a title (`PERSON_TITLES`, `ENGLISH_PERSON_TITLES`) is printed as it is — never "คุณนายสมชาย",
 *   which would mean something else in Thai.
 * - A blank name (empty, white space only, null, undefined) is "" — never a bare "คุณ".
 * - The name is matched, and returned, trimmed.
 *
 * Only for a PERSON's name: a company's name never gets it.
 */
export function withKhun(name: string | null | undefined): string {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (trimmed === "") return "";
  if (PERSON_TITLES.some((title) => trimmed.startsWith(title)) || ENGLISH_TITLE.test(trimmed)) return trimmed;
  return `คุณ${trimmed}`;
}
