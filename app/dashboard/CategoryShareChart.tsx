"use client";

import { fmt, stripHtml, type TopItem } from "./types";
import { categorySlices } from "./categorySlices";

/**
 * สัดส่วนตามหมวดหมู่ — one row per category, each with a horizontal bar.
 *
 * It was a donut with a key under it, and the key already said everything: the
 * name, the share and the amount. The bars say the same in a shape that is easy
 * to compare: under each row a track, and a fill as wide as the category's share
 * of the total, so the bars add up to 100%. A long name wraps instead of being
 * cut. The bars are decoration (`aria-hidden`) — the numbers carry the meaning —
 * so they need no colour code to tell the rows apart: named categories share the
 * one orange, and the folded "อื่นๆ" and "ไม่ระบุหมวด" rows keep their grays.
 */
export default function CategoryShareChart({ items }: { items: readonly TopItem[] }) {
  // Category names are RICH TEXT (the editor wraps them in <p>…</p>), so every
  // place that prints one goes through stripHtml.
  const slices = categorySlices(items).map((slice) => ({ ...slice, name: stripHtml(slice.name) }));

  if (slices.length === 0) {
    return <div className="h-64 flex items-center justify-center text-gray-400 text-sm">ยังไม่มีข้อมูล</div>;
  }

  const total = slices.reduce((sum, slice) => sum + slice.revenue, 0);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 border-b border-gray-100 pb-3">
        <span className="text-sm text-gray-500">ยอดรวม</span>
        <span className="text-lg font-bold text-gray-900 tabular-nums">฿{fmt(total)}</span>
      </div>

      <ul className="mt-4 space-y-3.5" aria-label="สัดส่วนยอดขายตามหมวดหมู่">
        {slices.map((slice) => (
          <li key={slice.key} className="text-sm">
            <div className="flex items-start gap-3">
              <span className="min-w-0 flex-1 break-words text-gray-700">{slice.name}</span>
              <span className="shrink-0 text-right tabular-nums leading-tight">
                <span className="block font-semibold text-gray-900">{slice.percentage}%</span>
                <span className="block text-xs text-gray-500">฿{fmt(slice.revenue)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 rounded-full bg-gray-100">
              <div
                aria-hidden="true"
                data-testid="category-bar"
                className="h-full rounded-full"
                style={{ width: `${slice.percentage}%`, backgroundColor: slice.color }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
