"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { SESSION_EXPIRED_MESSAGE } from "../lib/apiErrorMessage";
import { uploadFormData } from "../lib/uploadClient";
import { ALLOWED_IMAGE_TYPES, isSignatureUrl } from "../lib/uploadLimits";

// The "รูปลายเซ็น" part of the salesperson form: a picture of their signature,
// uploaded as a file (no drawing pad) into its own Cloudinary folder, to be
// printed on the quotation. It only changes the form's draft — the picture is
// saved with the rest of the form.

const LABEL = "block text-sm font-semibold text-gray-700 mb-1.5";
const BUTTON = "px-3.5 py-1.5 text-sm font-semibold rounded-lg transition-colors";

/** The words /api/upload uses for a file that is not a picture of an allowed type. */
const NOT_AN_IMAGE = "ไม่รองรับไฟล์รูปประเภทนี้ (รองรับ JPEG, PNG, WebP, GIF)";
const UPLOAD_FAILED = "อัปโหลดรูปลายเซ็นไม่สำเร็จ";
const HINT = "ไฟล์ JPG, PNG หรือ WebP — แนะนำ PNG พื้นโปร่งใส หรือเซ็นบนกระดาษขาวแล้วถ่ายรูป";

export default function SignatureField({
  id,
  value,
  personName,
  uploading,
  onUploadingChange,
  onChange,
}: {
  id: string;
  /** The picture's address, "" for none. */
  value: string;
  /** Who it is of, for the picture's alt text — as typed so far. */
  personName: string;
  /** Held by the form: while a picture uploads it cannot be saved or closed. */
  uploading: boolean;
  onUploadingChange: (uploading: boolean) => void;
  onChange: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function upload(file: File) {
    // The route's own check, made here first so a PDF is refused without
    // being sent anywhere.
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setProblem(NOT_AN_IMAGE);
      return;
    }
    setProblem(null);
    onUploadingChange(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      // Its own folder (samples/mycom/signatures) — the server decides which.
      formData.append("purpose", "signature");
      const res = await uploadFormData(formData);
      const body = (await res.json().catch(() => null)) as { url?: unknown; error?: unknown } | null;
      if (res.ok && isSignatureUrl(body?.url)) {
        onChange(body!.url as string);
        return;
      }
      // The old picture stays. A 401's own text is the English code
      // "Unauthorized": it reads as an expired session, as everywhere else.
      let reason = "";
      if (res.ok) reason = "ที่อยู่ไฟล์ที่ได้กลับมาไม่ถูกต้อง";
      else if (res.status === 401) reason = SESSION_EXPIRED_MESSAGE;
      else if (typeof body?.error === "string") reason = body.error.trim();
      setProblem(reason ? `${UPLOAD_FAILED}: ${reason}` : UPLOAD_FAILED);
    } catch {
      setProblem(UPLOAD_FAILED);
    } finally {
      onUploadingChange(false);
    }
  }

  function picked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Emptied at once, so picking the same file again still counts as a change.
    event.target.value = "";
    if (file && !uploading) void upload(file);
  }

  const openPicker = () => inputRef.current?.click();
  const alt = personName.trim() ? `ลายเซ็นของ ${personName.trim()}` : "รูปลายเซ็น";
  const uploadingNotice = (
    <p role="status" className="text-sm text-gray-600">กำลังอัปโหลด…</p>
  );

  return (
    <div role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className={LABEL}>รูปลายเซ็น (ใช้พิมพ์บนใบเสนอราคา)</p>
      <input
        ref={inputRef}
        type="file"
        data-testid="signature-file-input"
        aria-label="เลือกไฟล์รูปลายเซ็น"
        accept="image/jpeg,image/png,image/webp,image/gif"
        tabIndex={-1}
        className="hidden"
        onChange={picked}
      />

      {value ? (
        <div className="flex flex-wrap items-center gap-4">
          {/* White, whatever the picture is: a signature is dark ink, and a transparent PNG would vanish on grey. */}
          <div className="bg-white border border-gray-200 rounded-xl p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={value} alt={alt} className="h-24 w-auto max-w-64 object-contain" />
          </div>
          {uploading ? (
            uploadingNotice
          ) : (
            <div className="flex gap-2">
              <button type="button" onClick={openPicker} className={`${BUTTON} text-orange-700 bg-orange-50 hover:bg-orange-100`}>
                เปลี่ยนรูป
              </button>
              {/* Only the form's draft: nothing is deleted from Cloudinary here. Deleting is allowed on the live
                  site only, a saved quotation keeps its own copy of the address, and the unused-picture scan
                  cleans up later, with its emailed code. */}
              <button type="button" onClick={() => onChange("")} className={`${BUTTON} text-red-600 bg-red-50 hover:bg-red-100`}>
                ลบรูป
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="border-2 border-dashed border-gray-300 rounded-xl bg-gray-50 px-4 py-5 text-center">
          {uploading ? (
            uploadingNotice
          ) : (
            <>
              <button type="button" onClick={openPicker} className={`${BUTTON} text-gray-700 bg-white border border-gray-200 shadow-sm hover:bg-gray-50`}>
                อัปโหลดรูปลายเซ็น
              </button>
              <p className="mt-2 text-xs text-gray-500">{HINT}</p>
            </>
          )}
        </div>
      )}

      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2">
          {problem}
        </p>
      )}
    </div>
  );
}
