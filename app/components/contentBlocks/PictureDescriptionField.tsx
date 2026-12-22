"use client";
import { useId } from "react";

const PLACEHOLDER = "เช่น เครื่องชั่งรุ่นนี้ มองจากด้านหน้า";
const HINT = "ไม่บังคับ — ช่วยให้ Google และคนที่ใช้โปรแกรมอ่านหน้าจอรู้ว่าเป็นรูปอะไร ถ้าเว้นว่างจะใช้ชื่อหน้าแทน";

/**
 * The field under a picture (edit mode only) where the admin says what the picture shows. It
 * becomes the picture's alt text: what Google and a screen reader read. The ONE field every
 * picture uses — an image block, a text-image block, and the picture a gallery is previewing
 * (its `label` then names the picture's number).
 *
 * Controlled: the text comes in as `value` and goes out untouched as `onChange` (the server trims
 * and cuts it; a space typed in the middle of a sentence must stay).
 */
export default function PictureDescriptionField({
  label,
  value,
  onChange,
  className = "",
}: {
  /** "คำอธิบายรูป", or "คำอธิบายรูปที่ N" in a gallery. */
  label: string;
  value: string;
  onChange: (text: string) => void;
  /** Extra classes for the wrapper (a margin, say). */
  className?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className={`w-full min-w-0 ${className}`.trim()}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold text-gray-700">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        maxLength={200}
        onChange={(e) => onChange(e.target.value)}
        placeholder={PLACEHOLDER}
        aria-describedby={hintId}
        className="block w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:outline-none focus:border-orange-400"
      />
      <p id={hintId} className="mt-1 text-xs text-gray-500">
        {HINT}
      </p>
    </div>
  );
}
