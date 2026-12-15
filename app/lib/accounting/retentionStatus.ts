import "server-only";
import { addDaysToDateString, bangkokDateString } from "../dateFormat";
import type { ExcelSheet } from "../xlsxExport";
import { loadRetentionSets } from "./retention";
import { noticeCovers, readNotices } from "./retentionDelete";
import { readDetails, retentionIdsHash } from "./retentionNotice";
import { NOTICE_DAYS, setsDueBy, type RetentionSet } from "./retentionRules";
import { getRetentionPause } from "./retentionSettings";
import { retentionFileName, retentionSheets } from "./retentionSheets";

// What the settings card shows about the 6-year delete (the owner, 2026-12-14; step 7.4): whether it is paused, how many sets of
// accounting documents there are, the date of the next one, "the next round" — and the Excel list of that round. BOTH functions
// only READ: nothing is written and nothing is emailed.
//
// "The next round" is what the next notice, and then the next delete, will be about. It is the sets due by
// max(today + 30 days, the next due date): within 30 days of the next due date that is everything due by then (as the nightly
// notice does, retentionNotice.ts); further off, it is the sets of the next due date alone. A set that is never due (an unreadable
// date) is in no round.

export interface RetentionStatus {
  /** The owner's pause switch (retentionSettings.ts): who paused it and when, when known. */
  paused: boolean;
  pausedAt: string | null;
  pausedBy: string | null;
  /** The Bangkok day this was worked out for, "YYYY-MM-DD". */
  today: string;
  /** Every set the rules see, and its documents. */
  totalSets: number;
  totalDocs: number;
  /** The earliest due date of any set (it may be in the past: overdue); null when no set is ever due. */
  nextDueDate: string | null;
  /** The next round. */
  roundSets: number;
  roundDocs: number;
  /** Sets of the round the owner was already told about (an unused notice for exactly their ids). */
  notifiedSets: number;
  /** The earliest day any set of the round could go: a told set's notice day, an untold one's max(due date, today + 30). */
  earliestDeleteOn: string | null;
  /** Sets whose date cannot be read: never deleted. */
  neverDueSets: number;
}

interface Round {
  totalSets: number;
  totalDocs: number;
  nextDueDate: string | null;
  neverDueSets: number;
  /** The sets of the next round, by due date then key. */
  round: RetentionSet[];
  notifiedSets: number;
  earliestDeleteOn: string | null;
}

const documentsOf = (sets: RetentionSet[]) => sets.reduce((sum, s) => sum + s.documentIds.length, 0);

/** Works out the next round (reads the sets, and the notices of the round's sets only when there is a round). */
async function readRound(today: string): Promise<Round> {
  const sets = await loadRetentionSets();
  let nextDueDate: string | null = null;
  let neverDueSets = 0;
  for (const set of sets) {
    if (set.dueDate === null) neverDueSets += 1;
    else if (nextDueDate === null || set.dueDate < nextDueDate) nextDueDate = set.dueDate;
  }
  const base = { totalSets: sets.length, totalDocs: documentsOf(sets), nextDueDate, neverDueSets };
  if (nextDueDate === null) return { ...base, round: [], notifiedSets: 0, earliestDeleteOn: null };

  const noticeHorizon = addDaysToDateString(today, NOTICE_DAYS);
  const round = setsDueBy(sets, nextDueDate > noticeHorizon ? nextDueDate : noticeHorizon);
  const notices = await readNotices(round.map((set) => retentionIdsHash(set.documentIds)));

  let notifiedSets = 0;
  let earliestDeleteOn: string | null = null;
  for (const set of round) {
    const notice = notices.get(retentionIdsHash(set.documentIds));
    let day: string;
    if (notice && noticeCovers(notice, set)) {
      // Told about exactly this set: it goes on the day of its notice.
      notifiedSets += 1;
      day = notice.deleteOn;
    } else {
      // Not told yet: it still has to be, so never before today + 30 days, and never before its own day.
      day = set.dueDate !== null && set.dueDate > noticeHorizon ? set.dueDate : noticeHorizon;
    }
    if (earliestDeleteOn === null || day < earliestDeleteOn) earliestDeleteOn = day;
  }
  return { ...base, round, notifiedSets, earliestDeleteOn };
}

/** The switch, the totals and the next round, for the settings card. Writes nothing. */
export async function retentionStatus(today: string = bangkokDateString(new Date())): Promise<RetentionStatus> {
  const pause = await getRetentionPause();
  const round = await readRound(today);
  return {
    paused: pause.paused,
    pausedAt: pause.at,
    pausedBy: pause.by,
    today,
    totalSets: round.totalSets,
    totalDocs: round.totalDocs,
    nextDueDate: round.nextDueDate,
    roundSets: round.round.length,
    roundDocs: documentsOf(round.round),
    notifiedSets: round.notifiedSets,
    earliestDeleteOn: round.earliestDeleteOn,
    neverDueSets: round.neverDueSets,
  };
}

/**
 * The Excel list of the next round — the same three sheets as the notice's attachment, for exactly the round's documents — as the
 * sheets and the file name (the browser writes the .xlsx). null when there is no round. Writes nothing and sends nothing.
 */
export async function retentionExport(
  today: string = bangkokDateString(new Date())
): Promise<{ filename: string; sheets: ExcelSheet[]; sets: number; documents: number } | null> {
  const { round, earliestDeleteOn } = await readRound(today);
  if (round.length === 0 || earliestDeleteOn === null) return null;
  const details = await readDetails(round.flatMap((set) => set.documentIds));
  return {
    filename: retentionFileName(earliestDeleteOn),
    sheets: retentionSheets({ sets: round, deleteOn: earliestDeleteOn, ...details }),
    sets: round.length,
    documents: documentsOf(round),
  };
}
