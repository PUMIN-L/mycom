/**
 * Fetch one lookup list for a dialog (customers, companies, products,
 * salespeople) and hand back the array.
 *
 * Throws when the answer is not ok or holds no list. The dialogs used to put
 * whatever JSON came back into state without looking at the status: an error
 * body `{ error }` was then `.map`ped and the whole page crashed. Callers catch
 * the throw and say so on screen instead.
 *
 * The list is the answer itself (a bare array, what our routes send today) or
 * the array under `key`.
 */
export async function fetchLookupList<T = unknown>(url: string, key?: string): Promise<T[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`โหลด ${url} ไม่สำเร็จ (${res.status})`);
  const body: unknown = await res.json();
  if (Array.isArray(body)) return body as T[];
  const inner = key && body && typeof body === "object" ? (body as Record<string, unknown>)[key] : undefined;
  if (Array.isArray(inner)) return inner as T[];
  throw new Error(`${url} ไม่ได้ส่งรายการกลับมา`);
}
