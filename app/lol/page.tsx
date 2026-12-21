import type { Metadata } from "next";
import DashboardActions from "./DashboardActions";

// The admin hub, at /lol (moved from /showcase, then from its old address —
// proxy.ts moves a logged-in visitor on from that one). Gated by proxy.ts:
// without a session a visitor only ever gets the login page, never this
// address. Its own noindex, not a line in robots.txt (which is public and would
// name it): app/robots.ts leaves it out on purpose, and
// __tests__/robots.test.ts checks this metadata is still here.
export const metadata: Metadata = {
  title: "ระบบจัดการ (Admin Panel)",
  robots: { index: false, follow: false },
};

export default function AdminPanelPage() {
  return (
    <main className="min-h-screen bg-gray-50/50 pb-20 pt-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8 md:p-12 text-center">
          <h2 className="text-4xl font-bold text-gray-900 font-serif mb-2">ระบบจัดการ (Admin Panel)</h2>
          <p className="text-gray-500 mb-2">เข้าถึงเครื่องมือจัดการเนื้อหา ลูกค้า และใบเสนอราคาได้อย่างรวดเร็ว</p>

          <DashboardActions />
        </div>
      </div>
    </main>
  );
}
