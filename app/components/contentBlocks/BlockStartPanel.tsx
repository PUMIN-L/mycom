"use client";
import { ADD_BLOCK_BUTTONS, UPLOADING_LABEL, type AddBlockHandlers } from "./addBlockButtons";

/**
 * What an editor shows while its page has no block yet: five large buttons that say what
 * each kind of block is for — a first-time admin sees what the page can hold without
 * having to guess from five small buttons over "no blocks". With one block or more the
 * page has the small row (AddBlockBar) instead.
 *
 * It adds nothing itself: each button calls the same handler the bar's does, and the
 * picture button shows the same spinner while a picture uploads. The names are the bar's
 * (they come from the same list, `ADD_BLOCK_BUTTONS`).
 */
export default function BlockStartPanel(props: AddBlockHandlers) {
  return (
    <div className="bg-white rounded-xl shadow-sm p-6 sm:p-8 border border-dashed border-gray-300">
      <h2 className="mb-5 text-center text-lg font-bold text-gray-900">เริ่มจากเลือกบล็อกแรก</h2>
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
