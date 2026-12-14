"use client";

/**
 * The most documents one batch takes. It is the server's `BULK_DELETE_LIMIT` (app/lib/accounting/bulkDelete.ts, a
 * server-only file this component cannot import); a test pins the two numbers together.
 */
export const BULK_DELETE_MAX = 100;

/**
 * The bar that rises from the bottom of an accounting list while something is ticked (Q8.2): how many, the red
 * "ลบที่เลือก", and "ยกเลิกการเลือก". Above the page (z-40) and under every dialog (z-110). Over the limit the red
 * button is off and the bar says why — the server would refuse the batch anyway.
 */
export default function BulkDeleteBar({ count, onDelete, onClear }: { count: number; onDelete: () => void; onClear: () => void }) {
  if (count <= 0) return null;
  const tooMany = count > BULK_DELETE_MAX;
  return (
    <div
      data-testid="bulk-delete-bar"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
    >
      {/* Left padding: the admin bell (GlobalAdminBell, z-90) floats over the bottom-left corner. */}
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 py-3 pl-24 pr-4 sm:pr-6 md:pl-32">
        <p role="status" className="font-semibold tabular-nums text-gray-900">{`เลือกแล้ว ${count} ใบ`}</p>
        {tooMany && <p className="text-sm text-amber-700">{`เลือกได้ครั้งละไม่เกิน ${BULK_DELETE_MAX} ใบ`}</p>}
        <div className="ml-auto flex gap-3">
          <button
            type="button"
            onClick={onClear}
            className="rounded-xl border border-gray-300 px-4 py-2 font-semibold text-gray-700 hover:bg-gray-50"
          >
            ยกเลิกการเลือก
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={tooMany}
            className="rounded-xl bg-red-600 px-5 py-2 font-semibold text-white hover:bg-red-700 disabled:opacity-60"
          >
            ลบที่เลือก
          </button>
        </div>
      </div>
    </div>
  );
}
