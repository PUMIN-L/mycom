"use client";
import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "../context/AuthContext";
import { isAccountingEnabled } from "../lib/accounting/flags";

export default function DashboardActions() {
  const { isLoggedIn, user, logout } = useAuth();
  useEffect(() => {
    if (!isLoggedIn) return;
  }, [isLoggedIn]);

  if (!isLoggedIn) {
    return (
      <div className="flex justify-center mt-8">
        <Link
          href="/"
          className="px-6 py-3 bg-white border border-gray-300 text-gray-700 font-semibold rounded-lg hover:bg-gray-50 transition shadow-sm"
        >
          ← กลับสู่หน้าหลัก (Back to Home)
        </Link>
      </div>
    );
  }

  const menuItems = [
    {
      // First: the owner wanted the dashboard one click from everywhere, and
      // every other admin page has it beside its way back (AdminHomeButton).
      href: "/dashboard",
      title: "Dashboard ยอดขาย",
      description: "ยอดขาย กราฟ ต้นทุน กำไร และรายการขายทั้งหมด",
      icon: "📊",
      color: "bg-indigo-50 text-indigo-600 border-indigo-200 hover:border-indigo-400 hover:shadow-indigo-100",
    },
    {
      href: "/documents",
      title: "เอกสารดาวน์โหลด",
      description: "จัดการโบรชัวร์และแคตตาล็อก",
      icon: "📁",
      color: "bg-blue-50 text-blue-600 border-blue-200 hover:border-blue-400 hover:shadow-blue-100",
    },
    {
      href: "/quotation?new=1",
      title: "สร้างใบเสนอราคา",
      description: "ทำใบเสนอราคาใหม่ให้ลูกค้า",
      icon: "🧾",
      color: "bg-emerald-50 text-emerald-600 border-emerald-200 hover:border-emerald-400 hover:shadow-emerald-100",
    },
    {
      href: "/quotation/saved",
      title: "ใบเสนอราคาที่บันทึกไว้",
      description: "ค้นหา เปิดดู ทำเวอร์ชันใหม่ และลบใบเสนอราคาที่บันทึกไว้",
      icon: "📋",
      color: "bg-teal-50 text-teal-600 border-teal-200 hover:border-teal-400 hover:shadow-teal-100",
    },
    // The new accounting module (§8g) — only once it is switched on.
    ...(isAccountingEnabled()
      ? [
          {
            href: "/accounting",
            title: "ระบบบัญชี",
            description: "ใบแจ้งหนี้ ใบกำกับภาษี ใบเสร็จ รับชำระ หัก ณ ที่จ่าย และรายงานส่งผู้ทำบัญชี",
            icon: "🧮",
            color: "bg-green-50 text-green-700 border-green-200 hover:border-green-400 hover:shadow-green-100",
          },
        ]
      : []),
    {
      // ใบ Job — the printed service job sheet. Points at the LIST rather than
      // the builder (like the accounting card above): the office comes here far
      // more often to press ปิดงาน on a sheet whose signed paper just came back
      // than to issue a new one, and the list has "+ สร้างใบ Job ใหม่" on it.
      href: "/service-job/saved",
      title: "ใบ Job (งานบริการหน้างาน)",
      description: "ออกใบให้ช่างถือไปเขียนหน้างาน ลูกค้าเซ็นบนกระดาษ แล้วกดปิดงานเมื่อกระดาษกลับมา",
      icon: "🔧",
      color: "bg-sky-50 text-sky-600 border-sky-200 hover:border-sky-400 hover:shadow-sky-100",
    },
    {
      href: "/customers",
      title: "จัดการลูกค้า บริษัท & เซลล์",
      description: "ฐานข้อมูลลูกค้า ข้อมูลติดต่อ และข้อมูลรายชื่อเซลล์",
      icon: "👥",
      color: "bg-indigo-50 text-indigo-600 border-indigo-200 hover:border-indigo-400 hover:shadow-indigo-100",
    },
    {
      // The product tools (hide / publish, reorder, rename a category, edit,
      // delete) live on /products.
      href: "/products",
      title: "จัดการสินค้าหน้าเว็บ",
      description: "เพิ่ม แก้ไข ซ่อน เรียงลำดับสินค้าและหมวดหมู่ที่ลูกค้าเห็น",
      icon: "🛍️",
      color: "bg-rose-50 text-rose-600 border-rose-200 hover:border-rose-400 hover:shadow-rose-100",
    },
    {
      href: "/product-specs",
      title: "จัดการสเปคสินค้า",
      description: "เพิ่มและแก้ไขข้อมูลสินค้าในระบบ",
      icon: "📦",
      color: "bg-purple-50 text-purple-600 border-purple-200 hover:border-purple-400 hover:shadow-purple-100",
    },
    {
      href: "/suppliers",
      title: "จัดการซัพพลายเออร์",
      description: "เพิ่ม แก้ไข และลบรายชื่อซัพพลายเออร์",
      icon: "🏭",
      color: "bg-amber-50 text-amber-600 border-amber-200 hover:border-amber-400 hover:shadow-amber-100",
    },
    {
      href: "/assets",
      title: "ทรัพย์สินบริษัท",
      description: "ของที่ซื้อมาใช้เอง ซื้อเมื่อไหร่ ราคาเท่าไหร่ อยู่ที่ไหน สถานะเป็นยังไง",
      icon: "🗄️",
      color: "bg-teal-50 text-teal-600 border-teal-200 hover:border-teal-400 hover:shadow-teal-100",
    },
    {
      href: "/stock",
      title: "สต็อกสินค้า",
      description: "ของที่ซื้อมาเพื่อขาย เหลือพร้อมขายกี่ชิ้น จองให้ใคร ขายไปเมื่อไหร่",
      icon: "📦",
      color: "bg-lime-50 text-lime-700 border-lime-200 hover:border-lime-400 hover:shadow-lime-100",
    },
    {
      href: "/purchase-order",
      title: "ใบสั่งซื้อ (Purchase Order)",
      description: "ออกใบสั่งซื้อให้ซัพพลายเออร์ พิมพ์หรือดาวน์โหลด PDF",
      icon: "📝",
      color: "bg-orange-50 text-orange-600 border-orange-200 hover:border-orange-400 hover:shadow-orange-100",
    },
    {
      // The list of saved POs has a page of its own (step P.4), as the quotation's has — right after the builder's card, in its colour.
      href: "/purchase-order/saved",
      title: "ใบสั่งซื้อที่บันทึกไว้",
      description: "ค้นหา เปิดดู และลบใบสั่งซื้อที่บันทึกไว้",
      icon: "📋",
      color: "bg-orange-50 text-orange-600 border-orange-200 hover:border-orange-400 hover:shadow-orange-100",
    },
    {
      href: "/settings",
      title: "ตั้งค่าระบบ",
      description: "ตั้งค่าเว็บไซต์และข้อมูลผู้ใช้งาน",
      icon: "⚙️",
      color: "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-400 hover:shadow-gray-100",
    },
    {
      // Was /tools/pdf-header-footer (a 3-step wizard that only stamped a
      // header/footer image). That page is deleted and the old path redirects
      // here. The 📄 icon and the violet tone stay: the tool's own chrome is
      // violet, so changing them would make the card stop matching the page it
      // opens.
      href: "/tools/pdf-editor",
      title: "เครื่องมือแก้ไข PDF",
      description: "ทับขาว พิมพ์ข้อความ ใส่รูป/ลายเซ็น กรอกฟอร์ม และจัดการหน้า",
      icon: "📄",
      color: "bg-violet-50 text-violet-600 border-violet-200 hover:border-violet-400 hover:shadow-violet-100",
    },
  ];

  return (
    <div className="mt-8 space-y-10 relative">

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-left">
        {menuItems.map((item, idx) => (
          <Link
            key={idx}
            href={item.href}
            className={`flex items-start gap-4 p-6 rounded-2xl border transition-all duration-300 shadow-sm hover:shadow-md hover:-translate-y-1 bg-white ${item.color.replace(/bg-\w+-50/, "bg-white")}`}
            style={{ borderColor: "var(--border-color, #e5e7eb)" }}
          >
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center text-2xl ${item.color.split(" ")[0]}`}>
              {item.icon}
            </div>
            <div>
              <h4 className="font-bold text-gray-900 text-lg mb-1">{item.title}</h4>
              <p className="text-sm text-gray-500">{item.description}</p>
            </div>
          </Link>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row justify-center items-center gap-4 pt-8 border-t border-gray-100">
        <Link
          href="/"
          className="px-6 py-2.5 bg-white border border-gray-300 text-gray-700 font-semibold rounded-lg hover:bg-gray-50 transition shadow-sm"
        >
          ← กลับสู่หน้าหลัก
        </Link>
        <button
          onClick={logout}
          className="px-6 py-2.5 bg-white border border-red-300 text-red-500 font-semibold rounded-lg hover:bg-red-50 hover:text-red-600 transition shadow-sm flex items-center gap-2"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          ออกจากระบบ ({user?.username})
        </button>
      </div>
    </div>
  );
}
