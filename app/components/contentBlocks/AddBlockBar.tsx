"use client";
import { ADD_BLOCK_BUTTONS, UPLOADING_LABEL, type AddBlockHandlers } from "./addBlockButtons";

export type AddBlockBarProps = AddBlockHandlers;

const BUTTON_CLASS =
  "flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-gray-300 text-gray-600 hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50 transition text-sm font-semibold";

/** The row of buttons that add a block to the end of a content page (edit mode). It adds
 *  nothing itself — each button calls its handler and the page does the adding. Their
 *  names come from `ADD_BLOCK_BUTTONS`, which the start panel (BlockStartPanel, shown
 *  while the page has no block) reads too. */
export default function AddBlockBar(props: AddBlockBarProps) {
  return (
    <div className="flex flex-wrap gap-3">
      {ADD_BLOCK_BUTTONS.map((button) => {
        const busy = button.uploads === true && props.addingImage;
        return (
          <button
            key={button.handler}
            onClick={() => props[button.handler]()}
            disabled={busy}
            className={button.uploads ? `${BUTTON_CLASS} disabled:opacity-60` : BUTTON_CLASS}
          >
            {busy ? (
              <>
                <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                {UPLOADING_LABEL}
              </>
            ) : (
              `${button.icon} ${button.name}`
            )}
          </button>
        );
      })}
    </div>
  );
}
