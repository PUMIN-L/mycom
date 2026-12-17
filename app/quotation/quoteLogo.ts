// What the quotation does with its logo (step E.3, the owner, 2026-12-16): the logo above our company's name on the paper is the
// quotation's own — picked in section 1 from the library (settings → โลโก้ใบเสนอราคา), or the built-in PROFINLAB logo. Pure, so the
// rules below are pinned by a test (__tests__/lib/quotationLogoChoice.test.ts) instead of trusted to the page.
//
// THE RULE — the same as `creditDays` and the signature keys (signatures.ts): a quotation is one JSON blob, so one saved before
// `logoUrl` existed simply has no such key and must open with the SAME fingerprint (otherwise it would open as "unsaved"). The key is
// therefore written only for an uploaded logo and REMOVED (never `undefined` / `null` / "" left behind) otherwise, and `withLogo`
// hands back the very SAME object when nothing would change, so the page's dirty check never moves for no reason.
//
// The logo is a SNAPSHOT: the address the quotation had when it was picked (or given as the default). Taking a logo out of the library
// later, or choosing another default, changes no quotation that was already saved. Only an address that passes `isLogoUrl` (a
// Cloudinary picture in the logos folder) is ever stored — the server checks the cloud as well (api/quotations, step E.1).

import {
  BUILTIN_LOGO_ID,
  BUILTIN_LOGO_NAME,
  BUILTIN_LOGO_URL,
  type QuotationLogoChoice,
  type QuotationLogoLibraryAnswer,
} from "../lib/quotationLogo";
import { isLogoUrl } from "../lib/uploadLimits";
import type { QuoteState } from "./quoteTypes";

/** The library's route (GET answers the library answer — see lib/quotationLogo.ts). The settings page manages it; the quotation only reads it. */
export const QUOTATION_LOGOS_URL = "/api/settings/quotation-logos";

/** What the picker calls the quotation's own logo when the library no longer has it. */
export const REMOVED_LOGO_NAME = "โลโก้ที่ใช้อยู่ (ลบออกจากคลังแล้ว)";

/** The id of that extra picker entry (the library has no such logo, so it is never an id of the library's). */
export const REMOVED_LOGO_ID = "current";

/** `url` as the quotation's own logo: itself when it is an uploaded logo's address, else undefined (the built-in). */
const ownLogoOf = (url: unknown): string | undefined => (typeof url === "string" && isLogoUrl(url) ? url : undefined);

/**
 * The quotation's logo: `url` when it is an address of an uploaded logo (`isLogoUrl`); anything else — none, the built-in logo's own
 * path, a signature address, another site's picture, something that is not text — REMOVES the key. Same object back when it already
 * holds that address (or has no key and none is asked for).
 */
export function withLogo(q: QuoteState, url: string | undefined): QuoteState {
  const value = ownLogoOf(url);
  if (value === undefined) {
    if (!("logoUrl" in q)) return q;
    const next = { ...q };
    delete next.logoUrl;
    return next;
  }
  return q.logoUrl === value ? q : { ...q, logoUrl: value };
}

/**
 * GET /api/settings/quotation-logos as the browser reads it — TOLERANT, never throws: null unless the answer is an object with a
 * `logos` list and a text `defaultId` (a proxy's error page, a changed API: the page then keeps what it had). An entry is kept only
 * when it has a text id, address and name and a true / false `builtin`; an uploaded one only when its address passes `isLogoUrl` and its
 * id is not "builtin"; the built-in one only as itself (id "builtin", its own path). One that repeats an id or an address already kept
 * is dropped (the first wins). The built-in logo is ALWAYS there and first — added when the answer lacks it. `defaultId` falls back to
 * "builtin" when it names no kept entry.
 */
export function parseLogoLibraryAnswer(json: unknown): QuotationLogoLibraryAnswer | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const { logos, defaultId } = json as { logos?: unknown; defaultId?: unknown };
  if (!Array.isArray(logos) || typeof defaultId !== "string") return null;

  let builtin: QuotationLogoChoice | null = null;
  const uploaded: QuotationLogoChoice[] = [];
  const ids = new Set<string>([BUILTIN_LOGO_ID]);
  const urls = new Set<string>();
  for (const entry of logos) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const { id, url, name, builtin: isBuiltin } = entry as Record<string, unknown>;
    if (typeof id !== "string" || typeof url !== "string" || typeof name !== "string" || typeof isBuiltin !== "boolean") continue;
    if (isBuiltin) {
      if (id === BUILTIN_LOGO_ID && url === BUILTIN_LOGO_URL && builtin === null) builtin = { id, url, name, builtin: true };
      continue;
    }
    if (!isLogoUrl(url) || ids.has(id) || urls.has(url)) continue;
    ids.add(id);
    urls.add(url);
    uploaded.push({ id, url, name, builtin: false });
  }

  return {
    logos: [builtin ?? { id: BUILTIN_LOGO_ID, url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true }, ...uploaded],
    defaultId: ids.has(defaultId) ? defaultId : BUILTIN_LOGO_ID,
  };
}

/** What a NEW quotation snapshots: the default entry's address when it is an uploaded logo, else undefined (the built-in, or no such entry). */
export function defaultLogoOf(answer: QuotationLogoLibraryAnswer): string | undefined {
  const entry = answer.logos.find((logo) => logo.id === answer.defaultId);
  return entry && !entry.builtin ? ownLogoOf(entry.url) : undefined;
}

/** The quotation given the library's default logo — the page does it to a fresh, untouched quotation only. */
export function withDefaultLogo(q: QuoteState, answer: QuotationLogoLibraryAnswer): QuoteState {
  return withLogo(q, defaultLogoOf(answer));
}

/**
 * What the picker in section 1 lists, and which choice is the quotation's own. The answer's entries (just the built-in one while there
 * is no answer); when the quotation's own logo is in none of them — the owner took it out of the library — one more at the END, so it is
 * never lost from view. `current` that is not an uploaded logo's address (no key, or a stored value the paper does not print) is the
 * built-in logo, exactly as the paper reads it.
 */
export function logoPickerChoices(
  answer: QuotationLogoLibraryAnswer | null,
  current: string | undefined,
): { choices: QuotationLogoChoice[]; selectedId: string } {
  const choices: QuotationLogoChoice[] = answer
    ? [...answer.logos]
    : [{ id: BUILTIN_LOGO_ID, url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true }];
  const own = ownLogoOf(current);
  if (own === undefined) return { choices, selectedId: BUILTIN_LOGO_ID };

  const inLibrary = choices.find((choice) => choice.url === own);
  if (inLibrary) return { choices, selectedId: inLibrary.id };
  choices.push({ id: REMOVED_LOGO_ID, url: own, name: REMOVED_LOGO_NAME, builtin: false });
  return { choices, selectedId: REMOVED_LOGO_ID };
}
