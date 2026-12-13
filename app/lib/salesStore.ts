import { query, withTransaction } from "./db";
import { sanitizePlainText } from "./sanitizeHtml";
import { getSetting, setSetting } from "./settingsStore";
import { isSignatureUrl } from "./uploadLimits";

export interface Salesperson {
  id: string;
  name: string;
  phone: string;
  email: string;
  note: string;
  /** v65: the address of their signature picture (samples/mycom/signatures); NULL = none. */
  signatureUrl?: string | null;
  createdAt?: string;
}

/**
 * The `settings` row that holds the default approver of a new quotation: ONE
 * salesperson's id, or "" for nobody. Picking another replaces it.
 */
export const DEFAULT_APPROVER_SETTING = "quotation_default_approver";

/**
 * Whether `url` is a signature picture of OURS: the right shape (isSignatureUrl
 * — Cloudinary's host with ANY cloud name, the signatures folder, an image
 * extension) AND on our own Cloudinary cloud. The browser cannot know the cloud,
 * the server can: step 5.2 prints this address on a paper sent to customers, so
 * a picture on somebody else's cloud must not be accepted. Like the quotation
 * save (api/quotations — which uses this very check on the signature pictures a
 * quotation keeps), nothing is accepted when the cloud name is not set — and it
 * is read when asked, not when this file is loaded.
 */
export function isOurSignatureUrl(url: unknown): url is string {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? "";
  return isSignatureUrl(url) && cloud !== "" && (url as string).startsWith(`https://res.cloudinary.com/${cloud}/`);
}

/**
 * What is wrong with a salesperson body, in Thai, or null when nothing is.
 * Every field is text: a number or an object used to reach `.trim()` or the
 * sanitizer and come back as a bare 500. `creating` makes the name required;
 * an edit may leave it out, but may not blank it.
 */
export function salespersonInputError(body: unknown, creating: boolean): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "ข้อมูลไม่ถูกต้อง";
  const b = body as Record<string, unknown>;
  if (creating || b.name !== undefined) {
    if (typeof b.name !== "string" || b.name.trim() === "") return "กรุณากรอกชื่อ";
    if (b.name.length > 255) return "ชื่อยาวเกิน 255 ตัวอักษร";
  }
  for (const field of ["phone", "email", "note"] as const) {
    if (b[field] !== undefined && b[field] !== null && typeof b[field] !== "string") {
      return "ข้อมูลไม่ถูกต้อง";
    }
  }
  // The signature picture: none, or the address of one in OUR signatures
  // folder on OUR cloud (step 5.2 prints it on a paper sent to customers).
  if (b.signatureUrl !== undefined && b.signatureUrl !== null && b.signatureUrl !== "") {
    if (typeof b.signatureUrl !== "string") return "ข้อมูลไม่ถูกต้อง";
    if (!isOurSignatureUrl(b.signatureUrl)) return "รูปลายเซ็นไม่ถูกต้อง";
  }
  return null;
}

/**
 * The value stored in `signatureUrl`: NULL for none, else the address itself.
 * NOT through sanitizePlainText — it is an address, not typed text, and the
 * shape check is what keeps it safe. The route has already refused a bad one
 * (salespersonInputError); one that gets here anyway is a bug in a caller, and
 * is refused again rather than stored.
 */
function signatureValue(url: string | null | undefined): string | null {
  if (url === undefined || url === null || url === "") return null;
  if (!isOurSignatureUrl(url)) throw new Error("รูปลายเซ็นไม่ถูกต้อง");
  return url;
}

// Matches the DB columns (name/phone/email VARCHAR(255), note TEXT) —
// without this, a value longer than the column allows throws an uncaught DB
// error (500) instead of just being clipped, unlike every sibling store.
function cleanSalesperson(data: Partial<Salesperson>) {
  return {
    name: sanitizePlainText(data.name || "").substring(0, 255),
    phone: sanitizePlainText(data.phone || "").substring(0, 255),
    email: sanitizePlainText(data.email || "").substring(0, 255),
    note: sanitizePlainText(data.note || "").substring(0, 5000),
  };
}

export async function getAllSalespeople(): Promise<Salesperson[]> {
  const [rows] = await query<any[]>("SELECT * FROM salespeople ORDER BY createdAt DESC");
  return rows;
}

export async function getSalesperson(id: string): Promise<Salesperson | null> {
  const [rows] = await query<any[]>("SELECT * FROM salespeople WHERE id = ?", [id]);
  return rows[0] || null;
}

export async function createSalesperson(data: Partial<Salesperson>): Promise<Salesperson> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const v = cleanSalesperson(data);

  const signatureUrl = signatureValue(data.signatureUrl);

  await query(
    `INSERT INTO salespeople (id, name, phone, email, note, signatureUrl, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, v.name, v.phone, v.email, v.note, signatureUrl, now]
  );

  return (await getSalesperson(id))!;
}

export async function updateSalesperson(id: string, data: Partial<Salesperson>): Promise<Salesperson | null> {
  const v = cleanSalesperson(data);
  const sets: string[] = [];
  const values: unknown[] = [];

  const set = (col: string, val: unknown) => {
    sets.push(`${col} = ?`);
    values.push(val);
  };

  if (data.name !== undefined) set("name", v.name);
  if (data.phone !== undefined) set("phone", v.phone);
  if (data.email !== undefined) set("email", v.email);
  if (data.note !== undefined) set("note", v.note);
  // Only when sent: an edit of the name must not erase the picture.
  if (data.signatureUrl !== undefined) set("signatureUrl", signatureValue(data.signatureUrl));

  if (sets.length > 0) {
    await query(`UPDATE salespeople SET ${sets.join(", ")} WHERE id = ?`, [...values, id]);
  }

  return await getSalesperson(id);
}

/**
 * Deletes the salesperson. The companies they looked after (เซลล์ผู้ดูแล, v57)
 * are left with nobody, in the same transaction — a dangling id would name no
 * one and could not be picked again in the form. So is the default approver of
 * a new quotation, when it was them: no default is better than one that names
 * nobody. Only when the setting holds THIS id — another salesperson's stays.
 */
export async function deleteSalesperson(id: string): Promise<boolean> {
  return withTransaction(async (conn) => {
    await conn.query("UPDATE companies SET salespersonId = NULL WHERE salespersonId = ?", [id]);
    await conn.query("UPDATE settings SET value = '' WHERE name = ? AND value = ?", [DEFAULT_APPROVER_SETTING, id]);
    const [result] = await conn.query<any>("DELETE FROM salespeople WHERE id = ?", [id]);
    return result.affectedRows > 0;
  });
}

// ── The default approver of a new quotation ─────────────────────────────────

/**
 * The salesperson a new quotation names as its ผู้อนุมัติ until changed, or
 * null: nothing stored, an empty value, or an id that names no salesperson any
 * more (deleted by a path that does not clear it — a direct database edit).
 */
export async function getDefaultApproverId(): Promise<string | null> {
  const stored = await getSetting(DEFAULT_APPROVER_SETTING);
  if (!stored) return null;
  return (await getSalesperson(stored)) ? stored : null;
}

/** Sets the default approver — ONE at a time, a new one replaces the old; null or "" for none. */
export async function setDefaultApproverId(id: string | null): Promise<void> {
  await setSetting(DEFAULT_APPROVER_SETTING, id ?? "");
}
