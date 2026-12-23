// What the /crm/tasks board and its rows share: the topic dot, the group dot and
// the icons. Kept out of both components so neither imports the other.

import type { TaskGroup } from "../lib/taskBoard";

/** The small dot that says a topic's colour (on a row's topic label and on a
 * filter chip). Nothing else on the board is tinted by topic. Static Tailwind
 * class strings, one per colour token — never built by string concatenation,
 * which the JIT cannot see. An unknown token is slate. */
export const TOPIC_DOT: Record<string, string> = {
  blue: "bg-blue-500",
  amber: "bg-amber-500",
  green: "bg-green-500",
  rose: "bg-rose-500",
  purple: "bg-purple-500",
  teal: "bg-teal-500",
  slate: "bg-slate-400",
};

export const dotOf = (color: string | null | undefined) => TOPIC_DOT[color ?? ""] ?? TOPIC_DOT.slate;

/** The dot before a group's heading: red for late, amber for today, then grays
 * that fade as the day gets further away (the /crm/alerts feed's rule). */
export const GROUP_DOT: Record<TaskGroup, string> = {
  late: "bg-red-500",
  today: "bg-amber-400",
  week: "bg-gray-400",
  later: "bg-gray-300",
  none: "bg-gray-200",
};

// Icons that need the colour selector (U+FE0F) are written as escapes, so no
// invisible character sits in the source.
export const EDIT_ICON = "\u270F\uFE0F"; // pencil
export const DELETE_ICON = "\u{1F5D1}\uFE0F"; // wastebasket
