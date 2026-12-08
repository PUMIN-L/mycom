"use client";

import { useMemo, useState } from "react";
import SearchableDropdown from "../components/SearchableDropdown";
import { errorMessageOf } from "../lib/apiErrorMessage";
import type { LookupPerson } from "./useAccountingLookups";

/** Not a value anyone can type (it carries a control character). */
const ADD = "\u0000add";

/** A name as it is kept: trimmed, runs of spaces one. */
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
/** What two names are compared by: tidied, any case. */
const sameKey = (s: string) => tidy(s).toLocaleLowerCase("th");

/**
 * ผู้ขาย on a document (owner, 2026-12-08: "เพิ่มผู้ขายได้"): one of the
 * system's salespeople, or none — and, for a name typed that is not in the
 * list, "+ เพิ่มเซลล์ใหม่ “…”" right in the same list: it is added to the
 * salespeople (POST /api/salespeople) and picked. A failed add says why and
 * leaves the choice as it was.
 */
export default function SalespersonPicker({
  id,
  value,
  onChange,
  people,
  loading = false,
  buttonClassName,
}: {
  id: string;
  /** A salesperson's id; "" for none. */
  value: string;
  onChange: (salespersonId: string) => void;
  people: LookupPerson[];
  loading?: boolean;
  buttonClassName?: string;
}) {
  const [search, setSearch] = useState("");
  // Added here — in the list at once, whatever the page's own list does.
  const [added, setAdded] = useState<LookupPerson[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const all = useMemo(() => {
    const known = new Set(people.map((p) => p.id));
    return [...people, ...added.filter((p) => !known.has(p.id))];
  }, [people, added]);

  const typed = tidy(search);
  const options = useMemo(() => {
    const q = sameKey(search);
    const rows = [{ value: "", label: "— ไม่ระบุ —" }, ...all.map((p) => ({ value: p.id, label: p.name }))];
    // The current choice stays in the list while searching, or the button would lose its name.
    const shown = q ? rows.filter((o) => o.value === value || sameKey(o.label).includes(q)) : rows;
    if (typed && !all.some((p) => sameKey(p.name) === sameKey(typed))) shown.push({ value: ADD, label: `+ เพิ่มเซลล์ใหม่ “${typed}”` });
    return shown;
  }, [all, search, typed, value]);

  const add = async (name: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/salespeople", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (!res.ok) {
        setError(await errorMessageOf(res, "เพิ่มเซลล์ใหม่ไม่สำเร็จ"));
        return;
      }
      const person = (await res.json()) as Partial<LookupPerson> | null;
      if (!person?.id) {
        setError("เพิ่มเซลล์ใหม่ไม่สำเร็จ");
        return;
      }
      const made = { id: String(person.id), name: String(person.name ?? name) };
      setAdded((list) => [...list, made]);
      onChange(made.id);
    } catch {
      setError("เพิ่มเซลล์ใหม่ไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองใหม่");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <SearchableDropdown
        id={id}
        value={value}
        onChange={(v) => {
          const name = typed;
          setSearch("");
          if (v === ADD) void add(name);
          else {
            setError(null);
            onChange(v);
          }
        }}
        onSearchChange={setSearch}
        filterOptions={false}
        // A value not in the list (the list could not be read): say one is set, not "none".
        placeholder={loading ? "กำลังโหลดรายชื่อ…" : busy ? "กำลังเพิ่ม…" : value ? "เซลล์ที่ตั้งไว้ (โหลดรายชื่อไม่ได้)" : "— ไม่ระบุ —"}
        options={options}
        buttonClassName={buttonClassName}
      />
      {busy && <p className="mt-1 text-xs text-gray-500">กำลังเพิ่มเซลล์ใหม่…</p>}
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
