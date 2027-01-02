import { HINT, INPUT, LABEL, PROBLEM_BOX, PROBLEM_TEXT } from "../quotation/formStyles";
import { WORK_NOTE_MAX_CHARS } from "../lib/serviceJobNote";

/** The counter under the box shows from this length on. */
const COUNT_FROM = WORK_NOTE_MAX_CHARS - 50;

/** The box for the work done on one machine: before issuing (the builder) and when closing (CloseJobDialog). The limits are serviceJobNote.ts's;
 *  `problem` is its Thai refusal, or null. */
export default function WorkTextBox({
  id,
  label,
  value,
  onChange,
  hint,
  problem,
  errorTestId,
  readOnly,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint: string;
  problem: string | null;
  errorTestId: string;
  /** Still readable and copyable, no longer editable. */
  readOnly?: boolean;
}) {
  return (
    <>
      <label htmlFor={id} className={`${LABEL} mt-2`}>
        {label}
      </label>
      <textarea
        id={id}
        className={`${INPUT} resize-y ${problem ? PROBLEM_BOX : ""}`}
        rows={2}
        maxLength={WORK_NOTE_MAX_CHARS}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={problem ? true : undefined}
        aria-describedby={`${id}-hint`}
      />
      <div className="flex items-start justify-between gap-2">
        <p id={`${id}-hint`} className={HINT}>
          {hint}
        </p>
        {value.length >= COUNT_FROM && (
          <span className={`${HINT} shrink-0`}>
            {value.length}/{WORK_NOTE_MAX_CHARS}
          </span>
        )}
      </div>
      {problem && (
        <p className={PROBLEM_TEXT} data-testid={errorTestId}>
          {problem}
        </p>
      )}
    </>
  );
}
