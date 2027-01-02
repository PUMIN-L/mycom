"use client";
import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { useModalEscape } from "../components/useModalEscape";
import { SMALL_PRIMARY_BUTTON, SMALL_SECONDARY_BUTTON } from "./formStyles";
import { PICTURE_POSITIONS, type PicturePosition } from "./itemPicture";

/** A line of text, drawn. */
const Bar = ({ className }: { className: string }) => <div className={`h-1.5 rounded-full ${className}`} />;
const NameLine = () => <Bar className="w-2/3 bg-gray-600" />;
const SpecLines = ({ widths }: { widths: string[] }) => (
  <>
    {widths.map((w, i) => (
      <Bar key={i} className={`${w} bg-gray-300`} />
    ))}
  </>
);
const Picture = () => (
  <div className="flex h-10 w-14 shrink-0 items-center justify-center rounded border border-orange-300 bg-orange-100 text-[10px] text-orange-700">รูป</div>
);

/** One place, drawn small: name lines, spec lines and the picture where it prints. */
function Drawing({ position }: { position: PicturePosition }) {
  return (
    <div aria-hidden="true" className="space-y-1.5 rounded-lg border border-gray-200 bg-white p-3">
      {position === "right" ? (
        <>
          <div className="flex gap-2">
            <div className="flex-1 space-y-1.5">
              <NameLine />
              <SpecLines widths={["w-full", "w-5/6", "w-full", "w-3/4"]} />
            </div>
            <Picture />
          </div>
          <SpecLines widths={["w-full", "w-5/6"]} />
        </>
      ) : position === "name" ? (
        <>
          <NameLine />
          <Picture />
          <SpecLines widths={["w-full", "w-5/6", "w-full", "w-3/4"]} />
        </>
      ) : (
        <>
          <NameLine />
          <SpecLines widths={["w-full", "w-5/6", "w-full", "w-3/4"]} />
          <Picture />
        </>
      )}
    </div>
  );
}

/** The three places a picture can print, explained side by side. Portaled to <body>, so no card can clip it; never printed. */
export default function PictureLayoutGuide({
  current,
  onUse,
  onClose,
}: {
  current: PicturePosition;
  onUse: (position: PicturePosition) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useModalEscape(ref, onClose);

  // The focus goes in, and comes back to where it was when this closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  return createPortal(
    <div
      className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl animate-fadeIn">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 id={titleId} className="text-lg font-bold text-gray-900">ตำแหน่งรูปในใบเสนอราคา</h3>
          <button ref={closeRef} type="button" onClick={onClose} className={SMALL_SECONDARY_BUTTON}>ปิด</button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {PICTURE_POSITIONS.map((p) => {
            const on = p.value === current;
            return (
              <div key={p.value} className={`flex flex-col gap-2 rounded-xl border p-3 ${on ? "border-orange-300 bg-orange-50" : "border-gray-200"}`}>
                <Drawing position={p.value} />
                <p className="text-sm font-bold text-gray-900">{`${p.number} ${p.label}${p.recommended ? " (แนะนำ)" : ""}`}</p>
                <p className="text-xs text-gray-700">{p.lines[0]}</p>
                <p className="text-xs text-gray-500">{p.lines[1]}</p>
                <button type="button" onClick={() => (on ? onClose() : onUse(p.value))}
                  className={`mt-auto ${on ? SMALL_SECONDARY_BUTTON : SMALL_PRIMARY_BUTTON}`}>
                  {on ? "ใช้อยู่" : "ใช้แบบนี้"}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
