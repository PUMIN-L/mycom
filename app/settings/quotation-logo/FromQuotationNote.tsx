"use client";

import { useSearchParams } from "next/navigation";

// The blue note above the library when the page was opened from the quotation (its "แก้ไขโลโก้" opens this page in
// a new tab with ?from=quotation, so the quotation's unsaved work is never lost). Kept apart because
// useSearchParams needs a Suspense boundary around it (the page puts one) — the rest of the page does not wait.
export default function FromQuotationNote() {
  const searchParams = useSearchParams();
  if (searchParams.get("from") !== "quotation") return null;
  return (
    <p className="mt-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
      เปิดมาจากใบเสนอราคา — ตั้งค่าเสร็จแล้วกลับไปที่แท็บใบเสนอราคาได้เลย รายการโลโก้ที่นั่นจะอัปเดตเอง
    </p>
  );
}
