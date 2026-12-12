// Ready-made conditions for the quotation builder. The page offers the three
// ready-made texts, and the conditions of quotations the admin saved from
// this browser, as chips above the condition cards — one click adds one to the
// quotation. A NEW quotation starts with none of them. Pure and
// dependency-free: what is remembered and what is on offer is decided here;
// the page owns localStorage.

/** A condition as the history keeps it — text only, no id (the quotation's
 *  own copy gets a fresh id when a chip is clicked). */
export type Condition = { label: string; value: string };

/**
 * The three ready-made texts, in the order the chips offer them first. Not on a
 * new quotation (it starts with no condition) — only offered, and the history
 * never keeps them. An OLD saved quotation with no `conditions` list at all
 * still opens with these three (the page gives them fresh ids).
 */
export const PRESET_CONDITIONS: readonly Condition[] = [
  { label: "เงื่อนไขชำระเงิน", value: "ชำระเงิน 100% ก่อนส่งมอบสินค้า" },
  { label: "กำหนดส่งมอบ", value: "30-45 วัน หลังยืนยันการสั่งซื้อ" },
  { label: "การรับประกัน", value: "รับประกันสินค้า 1 ปี" },
];

/** How many conditions the history keeps (the newest). */
export const MAX_REMEMBERED_CONDITIONS = 12;

/** localStorage key of the history; one per signed-in user, like the
 *  remembered salesperson — "" (nobody known) gets the bare key. */
export const CONDITION_HISTORY_KEY = "quotation-condition-history-v1";
export const conditionHistoryKey = (owner: string) => (owner ? `${CONDITION_HISTORY_KEY}:${owner}` : CONDITION_HISTORY_KEY);

/** A condition says something only with BOTH a label and a value. Returns the
 *  trimmed text, or null for a condition that does not. */
function tidy(c: { label?: unknown; value?: unknown } | null | undefined): Condition | null {
  if (!c || typeof c.label !== "string" || typeof c.value !== "string") return null;
  const label = c.label.trim();
  const value = c.value.trim();
  return label && value ? { label, value } : null;
}

/** Two conditions are the same when label and value are. The label can hold
 *  any character, so the pair is joined with one it cannot be typed to match
 *  by accident ("a" + "b c" vs "a b" + "c"). */
const sameKey = (c: Condition) => `${c.label}\u0000${c.value}`;

/**
 * The history after a save: the conditions just saved first (in their own
 * order, only those with both label and value, stored trimmed), then the older
 * history, one copy of each label + value — the newest — cut to `max`.
 * A condition equal (trimmed) to one in `skip` is never kept, in the new ones
 * or the old: the page passes the three ready-made texts, which the chips always offer,
 * so the history holds only what the salesperson wrote. Neither argument is
 * changed.
 */
export function rememberConditions(
  history: readonly Condition[],
  conds: readonly { label: string; value: string }[],
  max: number = MAX_REMEMBERED_CONDITIONS,
  skip: readonly { label: string; value: string }[] = []
): Condition[] {
  const seen = new Set<string>();
  for (const c of skip) {
    const t = tidy(c);
    if (t) seen.add(sameKey(t));
  }
  const out: Condition[] = [];
  for (const c of [...conds, ...history]) {
    const t = tidy(c);
    if (!t) continue;
    const key = sameKey(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out.slice(0, Math.max(0, max));
}

/**
 * What the chips offer: the defaults first, then the history, each label +
 * value once, and nothing the quotation already has (`current`, compared
 * trimmed).
 */
export function presetChoices(
  defaults: readonly Condition[],
  history: readonly Condition[],
  current: readonly { label: string; value: string }[]
): Condition[] {
  const taken = new Set<string>();
  for (const c of current) {
    const t = tidy(c);
    if (t) taken.add(sameKey(t));
  }
  const out: Condition[] = [];
  for (const c of [...defaults, ...history]) {
    const t = tidy(c);
    if (!t) continue;
    const key = sameKey(t);
    if (taken.has(key)) continue;
    taken.add(key); // also makes the next copy of it a duplicate
    out.push(t);
  }
  return out;
}

/**
 * A stored history (`JSON.parse` of whatever localStorage held) as a clean
 * one. Anything that is not an array is an empty history; entries of the wrong
 * shape or with a blank half are skipped; the rest is trimmed, de-duplicated
 * and cut to the usual size.
 */
export function parseConditionHistory(raw: unknown): Condition[] {
  if (!Array.isArray(raw)) return [];
  return rememberConditions([], raw);
}
