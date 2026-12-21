"use client";
import React, { useEffect } from "react";
import Image from "next/image";
import { LINE_URL, LINE_APP_URL, LINE_OA_ID, LINE_QR_IMAGE } from "../lib/contact";

interface LineQrModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** The LINE speech-bubble mark. Its path is long, so it is written once, here. */
function LineMark({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314" />
    </svg>
  );
}

export default function LineQrModal({ isOpen, onClose }: LineQrModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="line-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      {/* The card is taller than it was (a question and two buttons), so on a low screen
          (a laptop at 1366x650) it scrolls inside itself instead of being cut off.
          overflow-y-auto still clips to the rounded corners. */}
      <div
        className="relative w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white rounded-3xl shadow-2xl border border-gray-100 transform transition-all animate-scale-up text-center p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-full transition-colors focus:outline-none"
          aria-label="Close"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        {/* LINE Brand Header */}
        <div className="inline-flex items-center justify-center w-14 h-14 bg-[#06C755]/10 text-[#06C755] rounded-2xl mb-4 shadow-sm">
          <LineMark className="w-8 h-8 fill-current" />
        </div>

        <h3 id="line-modal-title" className="text-xl font-bold text-gray-900 mb-1">
          ติดต่อเราผ่าน LINE Official
        </h3>
        <p className="text-xs text-gray-500 mb-5">
          สแกน QR Code ด้วยแอป LINE เพื่อเพิ่มเพื่อนและเริ่มแชท
        </p>

        {/* QR Code Container */}
        <div className="relative mx-auto w-[200px] h-[200px] bg-white p-3 rounded-2xl border-2 border-dashed border-[#06C755]/30 shadow-inner flex items-center justify-center mb-4 group">
          {/* The owner's QR file, served as it is (unoptimized): a QR must stay sharp. */}
          <Image
            src={LINE_QR_IMAGE}
            alt="LINE Official QR Code"
            width={180}
            height={180}
            unoptimized
            className="rounded-lg"
            priority
          />
        </div>

        {/* The Official Account's own ID, for a visitor who cannot scan the QR. select-all: one click selects it whole. */}
        <p className="text-base text-gray-500 mb-4">
          LINE ID:{" "}
          <span className="select-all font-bold text-gray-900">{LINE_OA_ID}</span>
        </p>

        {/* This pop-up opens on a computer only (a phone goes straight to the LINE app). A visitor
            who has the LINE program on this computer can open it from here. */}
        <p className="text-sm font-bold text-gray-900 mb-2">
          ใช้ LINE บนคอมพิวเตอร์เครื่องนี้อยู่หรือไม่
        </p>

        {/* A plain link with no target, and the pop-up stays open after the click: if the LINE
            program is not installed a browser does nothing at all, so the QR must still be here. */}
        <a
          href={LINE_APP_URL}
          className="w-full flex items-center justify-center gap-2 min-h-11 px-4 bg-[#06C755] hover:bg-[#05b34c] text-white text-sm font-bold rounded-xl shadow-md hover:shadow-lg transition-all"
        >
          <LineMark className="w-4 h-4 fill-current" />
          เปิดแอป LINE เลย
        </a>

        {/* The LINE program shows the company's account in a window that can open BEHIND its
            own main window (found on 2026-12-21), and a web page cannot choose which window is
            in front, so the visitor is told. */}
        <p className="text-xs text-gray-500 mt-2 mb-3">
          <span className="block">หน้าต่างของบริษัทอาจขึ้นอยู่ด้านหลังหน้าต่าง LINE หลัก</span>
          <span className="block">ถ้าแอปไม่เปิดขึ้นมา ให้สแกน QR หรือกดปุ่มด้านล่าง</span>
        </p>

        {/* The way out: the Official Account's add-friend page, in a new tab. The quiet second
            button: white ground, a 1px green line, dark green words (about 5.5 : 1 on white). */}
        <a
          href={LINE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full flex items-center justify-center gap-2 min-h-11 px-4 bg-white hover:bg-green-50 border border-[#06C755] text-[#047a35] text-sm font-bold rounded-xl transition-all"
        >
          <LineMark className="w-4 h-4 fill-current" />
          เพิ่มเพื่อน LINE Official
        </a>
      </div>
    </div>
  );
}
