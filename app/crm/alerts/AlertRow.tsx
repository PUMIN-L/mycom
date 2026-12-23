import { Fragment, type ReactNode } from "react";
import { ROW_BASE, TONE_BAR, TONE_CARD, TONE_CHIP, TONE_PILL, type AlertTone } from "./alertStyles";

/**
 * ONE alert on /crm/alerts, as a compact row. All seven alert types render
 * through this, each only filling the slots, so the rows look and behave the
 * same: a thin tone bar on the left, the type chip, the name with one grey
 * line of facts under it, the date / days pill, and the buttons.
 *
 * On a phone (< md) the row is a 3-column grid of three short lines, with no
 * gap left over:
 *     [ name ........................... ][ pill ]
 *     [ chip ][ grey facts .............. ][ amount (bills) ]
 *     [ detail line, when there is one ]
 *     [ buttons, across the full width ]
 * From md it is ONE band: chip over pill in a narrow column, the name and
 * facts taking what is left, then the amount (bills), then the buttons on the
 * right. The `contents` wrappers vanish on a phone so their children are
 * grid items there, and become real boxes from md.
 *
 * The root is a `<li>` the mouse can click (it must NOT get role="button":
 * there are buttons inside). The keyboard reaches the same thing through the
 * name — `name` is the real button / link, put in the `<h4>` by this component.
 */
export interface AlertRowProps {
  tone: AlertTone;
  /** The type chip's content ("🔧 เข้าบริการ"). */
  chip: ReactNode;
  /** The date / days pill's content. Leave it out for no pill. */
  pill?: ReactNode;
  /** The pill's hover title (an explanation of what it counts). */
  pillTitle?: string;
  /** The name's button or link (AlertCardName, or a Link); this puts it in the `<h4>`. */
  name: ReactNode;
  /** Secondary facts, joined with " · " on one grey line. Empty entries are dropped. */
  sub?: ReactNode[];
  /** A second, smaller line for what does not fit the first (incomplete data, missing documents). */
  detail?: ReactNode[];
  /** What sits to the right of the name from md up, and on the facts' line on a phone (a bill's amount). */
  extra?: ReactNode;
  /** The buttons and links, as direct children of one row of actions. */
  actions: ReactNode;
  /** The row's own click: opens the details window (a bill: goes to the invoice). */
  onClick: () => void;
  /** `data-testid` of the row. */
  testId?: string;
}

const isShown = (part: ReactNode) => part !== null && part !== undefined && part !== false && part !== "";

/** Facts joined by " · ". Every fact sits in its OWN span (so a test or a
 *  reader can pick one out), and the separators are decoration (aria-hidden).
 *  Clipped with an ellipsis, never overflowing the row. */
function JoinedLine({ parts, className }: { parts: ReactNode[] | undefined; className: string }) {
  const shown = (parts ?? []).filter(isShown);
  if (shown.length === 0) return null;
  return (
    <p className={className}>
      {shown.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && <span aria-hidden="true"> · </span>}
          <span>{part}</span>
        </Fragment>
      ))}
    </p>
  );
}

export default function AlertRow({
  tone,
  chip,
  pill,
  pillTitle,
  name,
  sub,
  detail,
  extra,
  actions,
  onClick,
  testId,
}: AlertRowProps) {
  const hasPill = isShown(pill);
  const hasExtra = isShown(extra);
  return (
    <li data-testid={testId} onClick={onClick} className={`${ROW_BASE} ${TONE_CARD[tone]}`}>
      <div className={`absolute top-0 left-0 w-1 h-full ${TONE_BAR[tone]}`}></div>

      {/* Chip and pill: grid items on a phone (chip on the facts' line, pill
          beside the name); a narrow column from md. */}
      <div className="contents md:flex md:w-52 md:shrink-0 md:flex-col md:items-start md:gap-1">
        <div
          className={`col-start-1 row-start-2 px-2 py-0.5 md:px-2.5 md:py-1 rounded-md text-xs font-bold flex items-center gap-1.5 ${TONE_CHIP[tone]}`}
        >
          {chip}
        </div>
        {hasPill && (
          <span
            title={pillTitle}
            className={`col-start-3 row-start-1 text-xs font-bold px-2 py-0.5 rounded-full md:whitespace-nowrap ${TONE_PILL[tone]}`}
          >
            {pill}
          </span>
        )}
      </div>

      {/* The name and its facts. */}
      <div className="contents md:block md:min-w-0 md:flex-1">
        <h4
          className={`col-start-1 row-start-1 min-w-0 font-bold text-gray-900 leading-snug ${hasPill ? "col-end-3" : "col-end-4"}`}
        >
          {name}
        </h4>
        <JoinedLine
          parts={sub}
          className={`col-start-2 row-start-2 min-w-0 text-sm text-gray-500 line-clamp-1 ${hasExtra ? "col-end-3" : "col-end-4"}`}
        />
        <JoinedLine
          parts={detail}
          className="col-span-3 min-w-0 text-xs text-gray-500 line-clamp-2 md:mt-0.5 md:line-clamp-1"
        />
      </div>

      {hasExtra && <div className="col-start-3 row-start-2 text-right md:shrink-0">{extra}</div>}

      <div className="col-span-3 flex gap-2 md:shrink-0">{actions}</div>
    </li>
  );
}
