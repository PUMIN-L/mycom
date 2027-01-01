// The customer-PO list: the range's rows plus the POs still waiting for delivery
// from any other date. Pure; kept out of page.tsx — a Next.js page file may
// export only the page.

interface ListRow {
  id: string;
  issueDate: string;
}

const hasId = (row: unknown): boolean => {
  const id = (row as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" && id !== "";
};

/**
 * `ranged` with the `waiting` rows it lacks (by id) merged in by issueDate,
 * newest first; `ranged` keeps its own order and rows. `waiting` is the
 * backlog's `rows` as received: anything unsound adds nothing.
 */
export function withWaiting<T extends ListRow>(ranged: T[], waiting: unknown): { rows: T[]; added: number } {
  if (!Array.isArray(waiting) || !waiting.every(hasId)) return { rows: ranged, added: 0 };
  const seen = new Set(ranged.map((r) => r.id));
  const extra: T[] = [];
  for (const row of waiting as T[]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    extra.push(row);
  }
  extra.sort((a, b) => String(b.issueDate ?? "").localeCompare(String(a.issueDate ?? "")));

  const rows: T[] = [];
  let next = 0;
  for (const row of ranged) {
    while (next < extra.length && String(extra[next].issueDate ?? "") > String(row.issueDate ?? "")) rows.push(extra[next++]);
    rows.push(row);
  }
  rows.push(...extra.slice(next));
  return { rows, added: extra.length };
}
