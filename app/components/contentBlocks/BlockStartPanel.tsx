"use client";
import { ADD_BLOCK_BUTTONS, UPLOADING_LABEL, type AddBlockHandlers } from "./addBlockButtons";

export interface BlockStartPanelProps extends AddBlockHandlers {
  /** The product-page template (editor step 4.2): given, the panel opens with a wide card for it, "เริ่มจากแม่แบบหน้าสินค้า",
   *  above the six buttons, and its heading is "เริ่มสร้างหน้านี้". The page puts the template's blocks in. Left out: the panel
   *  is exactly what it was, with no card. Called with nothing (never the click event). */
  onUseTemplate?: () => void;
}

/**
 * What an editor shows while its page has no block yet: six large buttons that say what
 * each kind of block is for — a first-time admin sees what the page can hold without
 * having to guess from six small buttons over "no blocks". With one block or more the
 * page has the small row (AddBlockBar) instead.
 *
 * It adds nothing itself: each button calls the same handler the bar's does, and the
 * picture button shows the same spinner while a picture uploads. The names are the bar's
 * (they come from the same list, `ADD_BLOCK_BUTTONS`).
 *
 * With `onUseTemplate` a wide card comes first — the whole page in one press — and the six
 * buttons follow under "หรือเลือกบล็อกแรกเอง". While a picture uploads the card is off too: that
 * picture's block is on its way, and the template's blocks would go in before it.
 */
export default function BlockStartPanel({ onUseTemplate, ...props }: BlockStartPanelProps) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-6 sm:p-8 border border-dashed border-gray-300">
      <h2 className="mb-5 text-center text-lg font-bold text-gray-900">
        {onUseTemplate ? "เริ่มสร้างหน้านี้" : "เริ่มจากเลือกบล็อกแรก"}
      </h2>
      {onUseTemplate && (
        <>
          <button
            type="button"
            onClick={() => onUseTemplate()}
            disabled={props.addingImage}
            className="flex w-full items-center gap-4 rounded-xl border-2 border-orange-300 bg-orange-50 px-5 py-5 text-left transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-4xl leading-none">
              ✨
            </span>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="text-base font-bold text-gray-900">เริ่มจากแม่แบบหน้าสินค้า</span>
              <span className="text-sm font-normal text-gray-600">
                จุดเด่น · รูปสินค้า · ข้อมูลทางเทคนิค (ตารางสเปก) · วิดีโอ — แก้หรือลบส่วนที่ไม่ใช้ได้ทีหลัง
              </span>
            </span>
          </button>
          <p className="mt-5 mb-3 text-center text-sm text-gray-500">หรือเลือกบล็อกแรกเอง</p>
        </>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {ADD_BLOCK_BUTTONS.map((button) => {
          const busy = button.uploads === true && props.addingImage;
          return (
            <button
              key={button.handler}
              type="button"
              onClick={() => props[button.handler]()}
              disabled={busy}
              className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-300 bg-white px-4 py-6 text-center transition hover:border-orange-400 hover:bg-orange-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? (
                <>
                  <svg className="animate-spin h-9 w-9 text-orange-500" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span className="text-base font-bold">{UPLOADING_LABEL}</span>
                </>
              ) : (
                <>
                  <span aria-hidden="true" className="text-4xl leading-none">
                    {button.icon}
                  </span>
                  <span className="text-base font-bold text-gray-900">{button.name}</span>
                  <span className="text-sm font-normal text-gray-500">{button.hint}</span>
                </>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
