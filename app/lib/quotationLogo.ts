import { isLogoUrl } from "./uploadLimits";

// The quotation logo library (the owner, 2026-12-16) — PURE, so the browser (the
// settings page, the quotation's logo picker, the paper) and the server (the
// store, the routes, the unused-picture scan) read it the same way. No server
// imports here.
//
// The quotation paper prints a company logo above our company's name. One is
// always there: the BUILT-IN PROFINLAB logo, a file of this site. It is in the
// library under the id "builtin", cannot be renamed or deleted, and is NEVER
// STORED. The others are logos the owner uploaded to Cloudinary
// (samples/mycom/logos, lib/uploadLimits.ts LOGO_FOLDER). They live in ONE row
// of the key-value `settings` table, JSON:
//   { "logos": [{ "id", "url", "name", "createdAt" }], "defaultId": "builtin" | "<logo id>" }
// One of them is the DEFAULT for a new quotation. A quotation keeps the logo it
// was saved with as `logoUrl` in its own data — ONLY for an uploaded logo; no
// `logoUrl` means the built-in logo (every quotation saved before this existed).

/** The settings row that holds the library (lib/quotationLogoStore.ts reads and changes it). */
export const QUOTATION_LOGOS_SETTING = "quotation_logos";

/** The built-in PROFINLAB logo's id in the library — never stored, never renamed, never deleted. */
export const BUILTIN_LOGO_ID = "builtin";

/**
 * The built-in logo's file, on this site. The same file the quotation paper has
 * always printed (QUOTATION_LOGO_SRC in quotation/QuotationPaper.tsx).
 */
export const BUILTIN_LOGO_URL = "/images/profinlab-logo-wordmark.png";

/** What the built-in logo is called in a list. */
export const BUILTIN_LOGO_NAME = "PROFINLAB (โลโก้เดิม)";

/** How many UPLOADED logos the library keeps (the built-in one is not counted). */
export const MAX_QUOTATION_LOGOS = 20;

/** The longest name a logo may have, in characters. */
export const MAX_LOGO_NAME_LENGTH = 100;

/**
 * How big the quotation paper prints the logo: 59.1 px high (as wide as it needs,
 * the picture's own shape) and at most 280 px wide, kept at the left. The settings
 * page's paper preview (settings/quotation-logo) draws it with these numbers, and
 * the quotation paper's CSS MUST use the same two numbers, or the preview lies —
 * change them here and there together.
 */
export const LOGO_PRINT_HEIGHT_PX = 59.1;
export const LOGO_PRINT_MAX_WIDTH_PX = 280;

/** An uploaded logo, as stored. */
export interface QuotationLogo {
  id: string;
  /** Cloudinary's address of the image (isLogoUrl: our logos folder). */
  url: string;
  name: string;
  /** ISO time it was added; "" when a stored entry has none. */
  createdAt: string;
}

/** The whole library: the uploaded logos in the order they were added, and which one is the default. */
export interface QuotationLogoLibrary {
  logos: QuotationLogo[];
  /** "builtin" or the id of an uploaded logo. */
  defaultId: string;
}

/** One line of a picker: the built-in logo or an uploaded one. */
export interface QuotationLogoChoice {
  id: string;
  url: string;
  name: string;
  builtin: boolean;
}

/**
 * The library out of the text stored in its settings row. TOLERANT, never
 * throws: no row, an empty value (the row is created empty before the first
 * change), text that is not JSON or JSON of the wrong shape all read as "no
 * uploaded logos, the built-in one is the default". An entry is kept only when
 * it can be printed safely — a non-empty id other than "builtin", an address
 * that passes isLogoUrl, a name that is text; one that repeats an id or an
 * address already kept is dropped (the first wins). `defaultId` falls back to
 * "builtin" when it is not text or names no kept logo.
 */
export function parseLogoLibrary(raw: string | null | undefined): QuotationLogoLibrary {
  const empty: QuotationLogoLibrary = { logos: [], defaultId: BUILTIN_LOGO_ID };
  if (typeof raw !== "string" || raw === "") return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
  const { logos, defaultId } = parsed as { logos?: unknown; defaultId?: unknown };
  if (!Array.isArray(logos)) return empty;

  const kept: QuotationLogo[] = [];
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const entry of logos) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const { id, url, name, createdAt } = entry as Record<string, unknown>;
    if (typeof id !== "string" || id === "" || id === BUILTIN_LOGO_ID) continue;
    if (typeof url !== "string" || !isLogoUrl(url)) continue;
    if (typeof name !== "string") continue;
    if (ids.has(id) || urls.has(url)) continue;
    ids.add(id);
    urls.add(url);
    kept.push({ id, url, name, createdAt: typeof createdAt === "string" ? createdAt : "" });
  }

  return {
    logos: kept,
    defaultId: typeof defaultId === "string" && ids.has(defaultId) ? defaultId : BUILTIN_LOGO_ID,
  };
}

/** What a picker lists: the built-in logo first, then the uploaded ones in the order they were added. */
export function logoChoices(lib: QuotationLogoLibrary): QuotationLogoChoice[] {
  return [
    { id: BUILTIN_LOGO_ID, url: BUILTIN_LOGO_URL, name: BUILTIN_LOGO_NAME, builtin: true },
    ...lib.logos.map(({ id, url, name }) => ({ id, url, name, builtin: false })),
  ];
}

/** What every /api/settings/quotation-logos route answers: the choices (built-in first) and the default's id. */
export interface QuotationLogoLibraryAnswer {
  logos: QuotationLogoChoice[];
  defaultId: string;
}

/** The library as the routes answer it — "the library answer". */
export function logoLibraryAnswer(lib: QuotationLogoLibrary): QuotationLogoLibraryAnswer {
  return { logos: logoChoices(lib), defaultId: lib.defaultId };
}

/**
 * What a NEW quotation snapshots as its `logoUrl`: undefined when the default is
 * the built-in logo (a quotation stores nothing for it), else the default
 * logo's address.
 */
export function defaultLogoUrl(lib: QuotationLogoLibrary): string | undefined {
  if (lib.defaultId === BUILTIN_LOGO_ID) return undefined;
  return lib.logos.find((logo) => logo.id === lib.defaultId)?.url;
}

/**
 * What the paper prints for a quotation's stored `logoUrl`: the address itself
 * when it is one of our logo addresses, otherwise — none, an old quotation, a
 * value that is not an address of ours — the built-in logo. Never prints
 * something else a stored value might hold.
 */
export function quotationLogoSrc(url: unknown): string {
  return typeof url === "string" && isLogoUrl(url) ? url : BUILTIN_LOGO_URL;
}
