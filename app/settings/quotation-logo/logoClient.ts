// The browser's side of /api/settings/quotation-logos (the quotation logo library, the owner, 2026-12-16): one
// function per call, each answering the whole library or throwing a LogoApiError whose message is ready to show.
// Every route answers "the library answer" — { logos: [built-in first, …], defaultId } — so the page replaces its
// state with whatever comes back.

import { errorMessageOf } from "../../lib/apiErrorMessage";
import type { QuotationLogoChoice, QuotationLogoLibraryAnswer } from "../../lib/quotationLogo";

export const LOGOS_API = "/api/settings/quotation-logos";

/** A call that did not give a library: `status` is the HTTP status (0 when the server was not reached),
 *  `message` what to show — the server's own words, the session-ended sentence for a 401, else the caller's fallback. */
export class LogoApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "LogoApiError";
    this.status = status;
  }
}

function isChoice(value: unknown): value is QuotationLogoChoice {
  if (!value || typeof value !== "object") return false;
  const { id, url, name, builtin } = value as Record<string, unknown>;
  return typeof id === "string" && typeof url === "string" && typeof name === "string" && typeof builtin === "boolean";
}

/** `body` as a library answer, or null when it is anything else (a proxy's error page, a changed API). */
function libraryAnswer(body: unknown): QuotationLogoLibraryAnswer | null {
  if (!body || typeof body !== "object") return null;
  const { logos, defaultId } = body as { logos?: unknown; defaultId?: unknown };
  if (!Array.isArray(logos) || !logos.every(isChoice) || typeof defaultId !== "string") return null;
  return { logos, defaultId };
}

/** One call: the parsed JSON body of a good answer. Anything else throws a LogoApiError. */
async function call(url: string, init: RequestInit | undefined, fallback: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new LogoApiError(0, fallback);
  }
  if (!res.ok) throw new LogoApiError(res.status, await errorMessageOf(res, fallback));
  const body: unknown = await res.json().catch(() => null);
  return body;
}

async function callForLibrary(url: string, init: RequestInit | undefined, fallback: string): Promise<QuotationLogoLibraryAnswer> {
  const library = libraryAnswer(await call(url, init, fallback));
  if (!library) throw new LogoApiError(200, fallback);
  return library;
}

const JSON_HEADERS = { "Content-Type": "application/json" };

/** The whole library. */
export function loadLibrary(): Promise<QuotationLogoLibraryAnswer> {
  return callForLibrary(LOGOS_API, undefined, "โหลดโลโก้ไม่สำเร็จ");
}

/** Rename a logo and/or make it the default for a new quotation. */
export function changeLogo(id: string, change: { name?: string; isDefault?: true }): Promise<QuotationLogoLibraryAnswer> {
  return callForLibrary(
    `${LOGOS_API}/${encodeURIComponent(id)}`,
    { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify(change) },
    "บันทึกโลโก้ไม่สำเร็จ"
  );
}

/** Take a logo out of the library (its file stays on Cloudinary). */
export function removeLogo(id: string): Promise<QuotationLogoLibraryAnswer> {
  return callForLibrary(`${LOGOS_API}/${encodeURIComponent(id)}`, { method: "DELETE" }, "ลบโลโก้ไม่สำเร็จ");
}

/**
 * Add an uploaded picture (its Cloudinary address) to the library: the library and the new logo's id. The error's
 * message is the REASON only — "" when the server gave none — because the upload card puts its own sentence in
 * front of it ("อัปโหลดโลโก้ไม่สำเร็จ: …").
 */
export async function addLogo(
  url: string,
  name: string
): Promise<{ library: QuotationLogoLibraryAnswer; addedId: string }> {
  const body = await call(
    LOGOS_API,
    { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(name ? { url, name } : { url }) },
    ""
  );
  const library = libraryAnswer(body);
  const addedId = (body as { addedId?: unknown } | null)?.addedId;
  if (!library || typeof addedId !== "string") throw new LogoApiError(201, "");
  return { library, addedId };
}
