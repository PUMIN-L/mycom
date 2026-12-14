"use client";

import { useEffect, useRef } from "react";
import type { BulkSelection } from "./useBulkSelection";

/**
 * The tick box of an accounting list (Q8.2). A click on it never reaches the row or the card it sits in — ticking a
 * document must not open it. `indeterminate` is the header box's "some rows are ticked" state; it is a property of the
 * element, not an attribute, so it is set from an effect.
 */
export default function BulkSelectBox({
  label,
  checked,
  indeterminate = false,
  onDark = false,
  onChange,
}: {
  /** The box's name for a screen reader: "เลือก INV2026110001". */
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  /** On the tables' blue header: a white box, so a ticked one does not melt into the blue. */
  onDark?: boolean;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className={`h-4.5 w-4.5 cursor-pointer rounded border-gray-300 ${onDark ? "accent-white" : "accent-sky-600"}`}
    />
  );
}

/** The first header cell of a list's table: the box that ticks every row shown. */
export function BulkHeaderCell({ selection }: { selection: BulkSelection }) {
  return (
    <th className="w-10 py-3 pl-4 pr-0">
      <BulkSelectBox
        label="เลือกทั้งหมดที่แสดงอยู่"
        checked={selection.allShownSelected}
        indeterminate={selection.someShownSelected}
        onDark
        onChange={selection.toggleAllShown}
      />
    </th>
  );
}

/** The first cell of a table row. It swallows clicks, so neither the box nor the space round it opens the row. */
export function BulkRowCell({ selection, id, label }: { selection: BulkSelection; id: string; label: string }) {
  return (
    <td className="w-10 py-3 pl-4 pr-0" onClick={(e) => e.stopPropagation()}>
      <BulkSelectBox label={label} checked={selection.isSelected(id)} onChange={() => selection.toggle(id)} />
    </td>
  );
}
