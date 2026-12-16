"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { MAX_QUOTATION_LOGOS } from "../../lib/quotationLogo";
import {
  LOGO_FILE_ACCEPT,
  UPLOAD_FAILED,
  logoFileProblem,
  logoNameOf,
  uploadFailedWith,
  uploadLogoImage,
} from "./logoUpload";

// The upload card: a dashed drop zone and a button that opens the file picker. One file at a time: a picture of
// an allowed type (JPG, PNG, WebP, GIF) or an SVG, which is turned into a PNG in the browser first. The picture
// goes to Cloudinary (purpose "logo"), then its address is added to the library — by `onAdd`, the page's.

const HINT = "รองรับ JPG, PNG, WebP, GIF และ SVG — แนะนำพื้นโปร่งใส (ไฟล์ SVG จะแปลงเป็นรูป PNG ความละเอียดสูงก่อนอัปโหลด)";
const FULL_NOTE = `เก็บโลโก้ได้สูงสุด ${MAX_QUOTATION_LOGOS} รูป — ลบรูปที่ไม่ใช้ก่อนจึงจะอัปโหลดเพิ่มได้`;

export default function LogoUploadCard({
  uploadedCount,
  onAdd,
}: {
  /** How many uploaded logos the library holds (the built-in one is not counted); null until it has loaded. */
  uploadedCount: number | null;
  /** Adds the uploaded picture's address to the library. Rejects with an Error whose message is the reason ("" if none). */
  onAdd: (url: string, name: string) => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  // Held as a ref too: two files dropped in the same moment must not both start.
  const uploadingRef = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const full = uploadedCount !== null && uploadedCount >= MAX_QUOTATION_LOGOS;
  // Not before the library is known: how many logos there are decides whether one more fits.
  const disabled = uploadedCount === null || full || uploading;

  async function upload(file: File) {
    if (uploadingRef.current) return;
    const refusal = logoFileProblem(file);
    if (refusal) {
      setProblem(refusal);
      return;
    }
    uploadingRef.current = true;
    setProblem(null);
    setUploading(true);
    try {
      let url: string;
      try {
        url = await uploadLogoImage(file);
      } catch (error) {
        setProblem(error instanceof Error && error.message ? error.message : UPLOAD_FAILED);
        return;
      }
      try {
        await onAdd(url, logoNameOf(file.name));
      } catch (error) {
        setProblem(uploadFailedWith(error instanceof Error ? error.message : ""));
      }
    } finally {
      uploadingRef.current = false;
      setUploading(false);
    }
  }

  function picked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Emptied at once, so choosing the same file again still counts as a change.
    event.target.value = "";
    if (file && !disabled) void upload(file);
  }

  function allowDrop(event: DragEvent<HTMLDivElement>) {
    // Always: a drop the page does not take would make the browser open the file in this tab instead.
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = disabled ? "none" : "copy";
    if (!disabled) setDragOver(true);
  }

  function dropped(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer?.files?.[0];
    if (file && !disabled) void upload(file);
  }

  return (
    <section aria-label="อัปโหลดโลโก้" className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm sm:p-6">
      <div
        data-testid="logo-dropzone"
        aria-disabled={disabled}
        onDragOver={allowDrop}
        onDragLeave={() => setDragOver(false)}
        onDrop={dropped}
        className={`rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
          dragOver ? "border-orange-400 bg-orange-50" : "border-gray-300 bg-gray-50"
        } ${disabled && !uploading ? "opacity-70" : ""}`}
      >
        <input
          ref={inputRef}
          type="file"
          data-testid="logo-file-input"
          aria-label="ไฟล์โลโก้ที่จะอัปโหลด"
          accept={LOGO_FILE_ACCEPT}
          tabIndex={-1}
          disabled={disabled}
          className="hidden"
          onChange={picked}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={disabled}
          className="rounded-xl bg-orange-500 px-5 py-2.5 font-semibold text-white shadow-sm transition-all hover:bg-orange-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          เลือกไฟล์โลโก้
        </button>
        <p className="mt-3 text-xs text-gray-500">{HINT}</p>
        {full && <p className="mt-2 text-sm font-medium text-amber-700">{FULL_NOTE}</p>}
        {uploading && (
          <p role="status" className="mt-3 text-sm text-gray-600">
            กำลังอัปโหลด…
          </p>
        )}
      </div>

      {problem && (
        <p role="alert" className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {problem}
        </p>
      )}
    </section>
  );
}
