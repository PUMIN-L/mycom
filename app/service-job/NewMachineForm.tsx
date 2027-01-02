"use client";
import { useEffect, useId, useRef, useState } from "react";
import { FOCUS_RING, HINT, LABEL, PROBLEM_BOX, PROBLEM_TEXT, SMALL_PRIMARY_BUTTON, SMALL_SECONDARY_BUTTON } from "../quotation/formStyles";
import { displayText } from "../lib/stripHtml";

// "+ เครื่องใหม่" — a machine the customer did not buy from us and that is not in
// the register yet. It is registered under the main contact (so it stays in the
// customer's history) and the page puts it on the sheet. A serial number already
// registered is shown first, so the same machine is not registered twice.

/** A register row, as much of it as the job page reads. */
export interface RegisteredMachine {
  id: string;
  customerId?: string;
  productName?: string | null;
  serialNumber?: string | null;
}

/** A registered machine carrying the typed serial number. */
export interface SerialMatch {
  id: string;
  serialNumber: string;
  productName: string;
  customerName: string;
}

export const NEW_MACHINE_LABEL = "+ เครื่องใหม่ (ไม่ได้ซื้อจากเรา)";
const FAILED = "เพิ่มเครื่องไม่สำเร็จ";
const MAX_MATCHES = 3;

// text-base on phones: iOS Safari zooms into a box under 16px.
const BOX = `w-full min-h-[38px] px-3 py-2 bg-white border border-gray-200 rounded-lg text-base sm:text-sm disabled:bg-gray-100 ${FOCUS_RING}`;

const sameSerial = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

interface Props {
  /** Non-null while the form is open; `name` fills the name box. */
  draft: { name: string; key: number } | null;
  /** A locked sheet only: with no contact yet the press goes to `onOpen`, which says what to choose. */
  disabled: boolean;
  customerId: string;
  customerName: string;
  /** The machines the page already has, with their owner's name. */
  knownMachines: SerialMatch[];
  pickedIds: Set<string>;
  onOpen: () => void;
  onClose: () => void;
  onUseExisting: (match: SerialMatch) => void;
  /** `customerId` is the one at the press, which the sheet may have left since. */
  onCreated: (row: RegisteredMachine, customerId: string, noSerial: boolean) => void;
  /** A failure that arrived after the form was closed. */
  onLateError: (message: string) => void;
}

export default function NewMachineForm(props: Props) {
  const { draft, disabled, onOpen } = props;
  return (
    <div className="mt-2">
      <button type="button" id="job-new-machine" disabled={disabled} onClick={onOpen} className={SMALL_SECONDARY_BUTTON}>
        {NEW_MACHINE_LABEL}
      </button>
      {draft && !disabled && <Fields key={draft.key} {...props} initialName={draft.name} />}
    </div>
  );
}

function Fields({
  initialName,
  customerId,
  customerName,
  knownMachines,
  pickedIds,
  onClose,
  onUseExisting,
  onCreated,
  onLateError,
}: Props & { initialName: string }) {
  const ids = useId();
  const [name, setName] = useState(initialName);
  const [serial, setSerial] = useState("");
  const [noSerial, setNoSerial] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [matches, setMatches] = useState<SerialMatch[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // State lags a render behind a double press; the ref does not.
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const nameError = attempted && !name.trim() ? "กรอกชื่อเครื่อง / รุ่น" : "";
  const serialError = attempted && !noSerial && !serial.trim() ? "กรอกหมายเลขเครื่อง หรือติ๊ก “ไม่มี / อ่านหมายเลขไม่ได้”" : "";

  /** Machines already registered under this serial: the server's answer and the page's own list (the lookup may fail, and it splits on commas). */
  async function findMatches(wanted: string): Promise<SerialMatch[]> {
    let found: SerialMatch[] = [];
    try {
      const res = await fetch(`/api/admin/equipments/serial-check?serials=${encodeURIComponent(wanted)}`);
      const data = res.ok ? await res.json() : null;
      if (Array.isArray(data?.matches)) found = data.matches;
    } catch {
      // Advisory only: a failed lookup never blocks.
    }
    const byId = new Map<string, SerialMatch>();
    for (const m of [...found, ...knownMachines]) {
      if (sameSerial(String(m.serialNumber || ""), wanted) && !byId.has(m.id)) byId.set(m.id, m);
    }
    return [...byId.values()];
  }

  async function submit(evenIfRegistered: boolean) {
    if (busyRef.current) return;
    setAttempted(true);
    const productName = name.trim().substring(0, 255);
    const serialNumber = noSerial ? "" : serial.trim().substring(0, 255);
    if (!productName || (!noSerial && !serialNumber)) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    try {
      if (serialNumber && !evenIfRegistered) {
        const found = await findMatches(serialNumber);
        if (found.length > 0) {
          // Closed meanwhile (the contact changed): there is no box to ask in.
          if (!mountedRef.current) onLateError("หมายเลขนี้มีในระบบแล้ว จึงยังไม่ได้เพิ่มเครื่อง");
          setMatches(found);
          return;
        }
      }
      setMatches([]);
      const res = await fetch("/api/admin/equipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId,
          productId: "_custom",
          productName,
          serialNumber,
          ownershipSource: "customer_owned",
          warrantyAlertEnabled: false,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        fail(data?.error || FAILED);
        return;
      }
      onCreated(data as RegisteredMachine, customerId, noSerial);
      if (mountedRef.current) onClose();
    } catch {
      fail(FAILED);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function fail(message: string) {
    if (mountedRef.current) setError(message);
    else onLateError(message);
  }

  return (
    <div data-testid="new-machine-form" className="mt-2 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <form
        noValidate
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !busy) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div>
          <label className={LABEL} htmlFor={`${ids}name`}>ชื่อเครื่อง / รุ่น *</label>
          <input
            id={`${ids}name`}
            className={`${BOX} ${nameError ? PROBLEM_BOX : ""}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={255}
            readOnly={busy}
            autoFocus
            aria-invalid={!!nameError}
            aria-describedby={nameError ? `${ids}name-error` : undefined}
          />
          {nameError && <p id={`${ids}name-error`} role="alert" className={PROBLEM_TEXT}>{nameError}</p>}
        </div>
        <div>
          <label className={LABEL} htmlFor={`${ids}serial`}>หมายเลขเครื่อง</label>
          <input
            id={`${ids}serial`}
            className={`${BOX} ${serialError ? PROBLEM_BOX : ""}`}
            value={serial}
            onChange={(e) => {
              setSerial(e.target.value);
              setMatches([]);
            }}
            maxLength={255}
            readOnly={busy}
            disabled={noSerial}
            aria-invalid={!!serialError}
            aria-describedby={serialError ? `${ids}serial-error` : undefined}
          />
          {serialError && <p id={`${ids}serial-error`} role="alert" className={PROBLEM_TEXT}>{serialError}</p>}
          <label className="mt-1.5 flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              className={`h-4 w-4 accent-orange-500 ${FOCUS_RING}`}
              checked={noSerial}
              disabled={busy}
              onChange={(e) => {
                setNoSerial(e.target.checked);
                setSerial("");
                setMatches([]);
              }}
            />
            ไม่มี / อ่านหมายเลขไม่ได้
          </label>
        </div>

        {matches.length > 0 && (
          <div data-testid="new-machine-duplicate" role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-sm text-amber-900">
            <p className="font-bold">หมายเลขนี้มีในระบบแล้ว</p>
            <ul className="space-y-2">
              {matches.slice(0, MAX_MATCHES).map((m) => (
                <li key={m.id} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words">
                    <span className="block font-semibold">{displayText(m.productName || "") || "(ไม่ทราบชื่อเครื่อง)"}</span>
                    <span className="block text-xs">หมายเลขเครื่อง: {m.serialNumber} · ลูกค้า: {m.customerName || "—"}</span>
                  </span>
                  {pickedIds.has(m.id) ? (
                    <span className="shrink-0 text-xs font-semibold">อยู่ในใบนี้แล้ว</span>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => onUseExisting(m)} className={`shrink-0 ${SMALL_PRIMARY_BUTTON}`}>
                      ใช้เครื่องเดิม
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <button type="button" disabled={busy} onClick={() => void submit(true)} className={SMALL_SECONDARY_BUTTON}>
              เป็นคนละเครื่อง เพิ่มใหม่
            </button>
          </div>
        )}

        {error && <p role="alert" className={PROBLEM_TEXT}>{error}</p>}
        <p className={HINT}>เครื่องนี้จะถูกเก็บในประวัติของ {customerName || "ลูกค้า"} ครั้งหน้าเลือกจากรายการได้เลย</p>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className={SMALL_SECONDARY_BUTTON}>
            ยกเลิก
          </button>
          <button type="submit" disabled={busy} className={SMALL_PRIMARY_BUTTON}>
            {busy ? "กำลังเพิ่ม..." : "เพิ่มลงในใบ"}
          </button>
        </div>
      </form>
    </div>
  );
}
