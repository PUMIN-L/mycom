"use client";

import { useState } from "react";
import BulkDeleteBar from "./BulkDeleteBar";
import BulkDeleteDialog from "./BulkDeleteDialog";
import type { BulkSelection } from "./useBulkSelection";

/**
 * Everything a list page adds for deleting many documents (Q8.2), in one piece: the bar at the bottom of the screen
 * while something is ticked, and — when "ลบที่เลือก" is pressed — the window, opened on the ids as they are at that
 * moment. When the window is closed after a delete the ticks are cleared and `onDeleted` runs, so the page reloads its
 * list. Closing it without deleting anything keeps the ticks.
 */
export default function BulkDeleteControls({ selection, onDeleted }: { selection: BulkSelection; onDeleted: () => void }) {
  const [ids, setIds] = useState<string[] | null>(null);
  return (
    <>
      <BulkDeleteBar count={selection.count} onDelete={() => setIds(selection.selectedIds)} onClear={selection.clear} />
      {ids && (
        <BulkDeleteDialog
          ids={ids}
          onCancel={() => setIds(null)}
          onDone={() => {
            setIds(null);
            selection.clear();
            onDeleted();
          }}
        />
      )}
    </>
  );
}
