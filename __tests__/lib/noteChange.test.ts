// @vitest-environment node
/**
 * The pure half of "เปลี่ยนคำนี้…" on /customers — what the screen computes from
 * the search rows and what it makes of the server's answers. No DOM here: the
 * panel test covers what it draws.
 *
 * THE RULE THIS FILE PROTECTS: `previewNoteChange` NEVER THROWS. It is called
 * while the panel renders, for up to 100 customers, on every keystroke of the
 * new word. A budget abort or a bug in a pattern must come back as a Thai
 * message the bar can show — not as an error that blanks the page.
 */
import { describe, it, expect } from 'vitest';

import {
  isReplaceReport,
  isUndoReport,
  previewNoteChange,
  replacementNeedsWarning,
  rowSelectable,
  stripFromReplaceReport,
  stripFromUndoReport,
  totalsOf,
} from '@/app/lib/noteChange';
import type {
  ChangeRowInput,
  ReplaceReportWire,
  UndoReportWire,
} from '@/app/lib/noteChange';
import {
  CUSTOMER_NOTE_MAX_LENGTH,
  NOTE_MATCH_SCAN_CAP,
  NOTE_REPLACE_MAX_ITEMS,
  buildMatcher,
  createScanBudget,
} from '@/app/lib/noteSearch';
import type { NoteMatcher } from '@/app/lib/noteSearch';

function matcher(term: string, options?: { matchCase?: boolean; useRegex?: boolean }): NoteMatcher {
  const built = buildMatcher({ term, ...options });
  if (!built.ok) throw new Error(`expected a matcher: ${built.reason}`);
  return built.matcher;
}

const row = (customerId: string, customerName: string, note: string): ChangeRowInput => ({
  customerId,
  customerName,
  note,
});

function fakeClock(step: number): () => number {
  let now = 0;
  return () => {
    const value = now;
    now += step;
    return value;
  };
}

// ════════════════════════════════════════════════════════════════════════════
// previewNoteChange
// ════════════════════════════════════════════════════════════════════════════

describe('previewNoteChange — one verdict per row', () => {
  const m = matcher('เวอร์');

  it('a row with a bare occurrence is "change"; one that is only เวอร์เนีย already is "nothing"', () => {
    const preview = previewNoteChange(
      [
        row('c1', 'สมชาย', 'ขอใบเสนอราคา เวอร์ 23'),
        row('c2', 'สมศรี', 'ส่งเวอร์เนีย ให้ลูกค้าแล้ว'),
        row('c3', 'สมปอง', 'เวอร์ และ เวอร์เนีย'),
      ],
      m,
      'เวอร์เนีย'
    );
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows.map((r) => [r.customerId, r.status])).toEqual([
      ['c1', 'change'],
      ['c2', 'nothing'],
      ['c3', 'change'],
    ]);
    // The third one is the mock-up's line: one changed, one skipped.
    expect(preview.rows[2].plan.changed).toBe(1);
    expect(preview.rows[2].plan.skipped).toBe(1);
    expect(preview.rows[1].plan.skipped).toBe(1);
  });

  it('rows come back in the order they went in', () => {
    const preview = previewNoteChange(
      [row('b', 'ข', 'เวอร์'), row('a', 'ก', 'เวอร์'), row('c', 'ค', 'เวอร์')],
      m,
      'x'
    );
    expect(preview.ok && preview.rows.map((r) => r.customerId)).toEqual(['b', 'a', 'c']);
  });

  it('a note between 2,000 and 20,000 characters is changed like any other', () => {
    const preview = previewNoteChange([row('c1', 'สมชาย', `${'ก'.repeat(2585)}เวอร์`)], m, 'เวอร์เนียดิจิตอลรุ่นใหม่');
    expect(preview.ok && preview.rows[0].status).toBe('change');
  });

  it('a note that would pass the ceiling is "too_long", with the length message', () => {
    const note = `${'ก'.repeat(CUSTOMER_NOTE_MAX_LENGTH - 6)}เวอร์`;
    const preview = previewNoteChange([row('c1', 'สมชาย', note)], m, 'เวอร์เนียดิจิตอลรุ่นใหม่');
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows[0].status).toBe('too_long');
    expect(preview.rows[0].reason).toContain('หายไปโดยไม่มีใครรู้');
  });

  it('an unsafe note (more hits than the scan cap) is "unsafe", never "nothing"', () => {
    const note = 'เวอร์'.repeat(NOTE_MATCH_SCAN_CAP + 1);
    const preview = previewNoteChange([row('c1', 'สมชาย', note)], m, 'x');
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows[0].status).toBe('unsafe');
    expect(preview.rows[0].reason).toContain('ไม่');
  });

  it('a note without the word at all is "nothing" (an edit landed after the search)', () => {
    const preview = previewNoteChange([row('c1', 'สมชาย', 'ไม่มีคำนั้นแล้ว')], m, 'x');
    expect(preview.ok && preview.rows[0].status).toBe('nothing');
  });
});

describe('previewNoteChange — never throws', () => {
  it('a spent budget becomes a Thai message that names the customer', () => {
    const preview = previewNoteChange(
      [row('c1', 'สมชาย ใจดี', 'เวอร์'), row('c2', 'สมศรี', 'เวอร์')],
      matcher('เวอร์'),
      'x',
      { budget: createScanBudget({ budgetMs: 0 }) }
    );
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    expect(preview.message).toContain('สมชาย ใจดี');
    expect(preview.message).toContain('นานผิดปกติ');
  });

  it('spends ONE budget across every row of the pass', () => {
    const rows = Array.from({ length: NOTE_REPLACE_MAX_ITEMS }, (_, i) =>
      row(`c${i}`, `ลูกค้า ${i + 1}`, 'ขายเวอร์ให้ลูกค้า')
    );
    const preview = previewNoteChange(rows, matcher('เวอร์'), 'x', {
      budget: createScanBudget({ budgetMs: 12, now: fakeClock(1) }),
    });
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    // It names a customer partway through — not the first, not "failed".
    expect(preview.message).toMatch(/ลูกค้า \d+/);
  });

  it('any other error is also a message, not a throw', () => {
    const broken = {
      term: 'x',
      matchCase: false,
      useRegex: false,
      source: 'x',
      flags: 'gi',
      regex: () => {
        throw new Error('boom');
      },
    } as NoteMatcher;
    let preview!: ReturnType<typeof previewNoteChange>;
    expect(() => {
      preview = previewNoteChange([row('c1', 'สมชาย', 'x')], broken, 'y');
    }).not.toThrow();
    expect(preview.ok).toBe(false);
    if (preview.ok) return;
    expect(preview.message).toContain('คำนวณตัวอย่างไม่สำเร็จ');
  });

  it('no rows is an empty, ok preview', () => {
    const preview = previewNoteChange([], matcher('เวอร์'), 'x');
    expect(preview).toEqual({ ok: true, rows: [] });
  });
});

// ════════════════════════════════════════════════════════════════════════════
// Selection and totals
// ════════════════════════════════════════════════════════════════════════════

describe('rowSelectable / totalsOf', () => {
  const m = matcher('เวอร์');
  const preview = previewNoteChange(
    [
      row('c1', 'สมชาย', 'ขอ เวอร์ และ เวอร์'),
      row('c2', 'สมศรี', 'ส่งเวอร์เนีย แล้ว'),
      row('c3', 'สมปอง', 'ส่ง เวอร์ แล้ว และ เวอร์เนีย'),
    ],
    m,
    'เวอร์เนีย'
  );

  it('only a "change" row can be ticked; with no verdict yet every row can', () => {
    if (!preview.ok) throw new Error('unreachable');
    expect(preview.rows.map((r) => rowSelectable(r))).toEqual([true, false, true]);
    expect(rowSelectable(undefined)).toBe(true);
  });

  it('counts customers, changed points and skipped points of the ticked rows only', () => {
    if (!preview.ok) throw new Error('unreachable');
    expect(totalsOf(preview.rows, new Set(['c1', 'c2', 'c3']))).toEqual({
      customers: 2, // c2 has nothing to change, so it is never counted even if ticked
      occurrences: 3, // 2 in c1, 1 in c3
      skipped: 1, // the เวอร์เนีย already in c3 (c2's is not counted: c2 is not changed)
    });
  });

  it('unticking a row takes its points out of the count', () => {
    if (!preview.ok) throw new Error('unreachable');
    expect(totalsOf(preview.rows, new Set(['c1']))).toEqual({ customers: 1, occurrences: 2, skipped: 0 });
    expect(totalsOf(preview.rows, new Set())).toEqual({ customers: 0, occurrences: 0, skipped: 0 });
  });
});

// ════════════════════════════════════════════════════════════════════════════
// The HTML warning
// ════════════════════════════════════════════════════════════════════════════

describe('replacementNeedsWarning', () => {
  it('warns for something the server would strip or decode', () => {
    expect(replacementNeedsWarning('<b>เวอร์เนีย</b>')).toBe(true);
    expect(replacementNeedsWarning('A &amp; B')).toBe(true);
    expect(replacementNeedsWarning('&#60;')).toBe(true);
  });

  it('is quiet for text that is stored exactly as typed', () => {
    expect(replacementNeedsWarning('เวอร์เนีย')).toBe(false);
    expect(replacementNeedsWarning('5 < 10')).toBe(false);
    expect(replacementNeedsWarning('A&B')).toBe(false);
    expect(replacementNeedsWarning('PS<B-200')).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════════════════════
// What the server answered
// ════════════════════════════════════════════════════════════════════════════

const replaceReport: ReplaceReportWire = {
  replacedCount: 2,
  unchangedCount: 1,
  refusedCount: 1,
  results: [
    {
      customerId: 'c1',
      customerName: 'สมชาย',
      status: 'replaced',
      matchCount: 1,
      resultLength: 20,
      code: null,
      reason: '',
      revisionId: 'rev-1',
      note: 'ขอ เวอร์เนีย 23',
    },
    {
      customerId: 'c2',
      customerName: 'สมศรี',
      status: 'unchanged',
      matchCount: 1,
      resultLength: 10,
      code: null,
      reason: 'ไม่มีอะไรถูกเปลี่ยน',
      revisionId: null,
      note: null,
    },
    {
      customerId: 'c3',
      customerName: '',
      status: 'refused',
      matchCount: 0,
      resultLength: 0,
      code: 'not_found',
      reason: 'ไม่พบลูกค้ารายนี้แล้ว',
      revisionId: null,
      note: null,
    },
    {
      customerId: 'c4',
      customerName: 'สมปอง',
      status: 'replaced',
      matchCount: 2,
      resultLength: 30,
      code: null,
      reason: '',
      revisionId: 'rev-4',
      note: 'ส่ง เวอร์เนีย แล้ว',
    },
  ],
};

describe('isReplaceReport / isUndoReport', () => {
  it('accepts the report shape — also when every customer was refused (the 400 body)', () => {
    expect(isReplaceReport(replaceReport)).toBe(true);
    expect(isReplaceReport({ ...replaceReport, replacedCount: 0 })).toBe(true);
  });

  it('refuses an error body, a null and a half-shaped object', () => {
    expect(isReplaceReport({ error: 'บางอย่างผิดพลาด' })).toBe(false);
    expect(isReplaceReport(null)).toBe(false);
    expect(isReplaceReport({ results: 'no' })).toBe(false);
    expect(isUndoReport({ error: 'x' })).toBe(false);
    expect(isUndoReport({ restoredCount: 1, refusedCount: 0, results: [] })).toBe(true);
  });
});

describe('stripFromReplaceReport', () => {
  const strip = stripFromReplaceReport(replaceReport, (id) => (id === 'c3' ? 'สมหญิง (จากรายการ)' : ''));

  it('counts what was changed and what was left', () => {
    expect(strip.kind).toBe('changed');
    expect(strip.count).toBe(2);
    expect(strip.unchanged).toBe(1);
  });

  it('keeps what the undo needs, for the replaced customers only: id, revision and the note written', () => {
    expect(strip.undo).toEqual([
      { customerId: 'c1', revisionId: 'rev-1', expectedNote: 'ขอ เวอร์เนีย 23' },
      { customerId: 'c4', revisionId: 'rev-4', expectedNote: 'ส่ง เวอร์เนีย แล้ว' },
    ]);
  });

  it('names every refused customer with its reason — from the list when the server had no name', () => {
    expect(strip.refused).toEqual([
      { customerId: 'c3', name: 'สมหญิง (จากรายการ)', reason: 'ไม่พบลูกค้ารายนี้แล้ว' },
    ]);
  });

  it('a "replaced" row with no revision id cannot be undone, so it is not offered', () => {
    const odd = stripFromReplaceReport(
      {
        ...replaceReport,
        results: [{ ...replaceReport.results[0], revisionId: null }],
      },
      () => ''
    );
    expect(odd.count).toBe(1);
    expect(odd.undo).toEqual([]);
  });
});

describe('stripFromUndoReport', () => {
  const report: UndoReportWire = {
    restoredCount: 1,
    refusedCount: 1,
    results: [
      { customerId: 'c1', customerName: 'สมชาย', status: 'restored', code: null, reason: '' },
      {
        customerId: 'c4',
        customerName: 'สมปอง',
        status: 'refused',
        code: 'stale',
        reason: 'มีคนแก้บันทึกของรายนี้ต่อหลังจากเปลี่ยนคำ',
      },
    ],
  };

  it('counts the customers put back and names the one that was not', () => {
    const strip = stripFromUndoReport(report, () => '');
    expect(strip.kind).toBe('undone');
    expect(strip.count).toBe(1);
    expect(strip.refused).toEqual([
      { customerId: 'c4', name: 'สมปอง', reason: 'มีคนแก้บันทึกของรายนี้ต่อหลังจากเปลี่ยนคำ' },
    ]);
    // Nothing left to undo — the strip does not offer เลิกทำ again.
    expect(strip.undo).toEqual([]);
    expect(strip.unchanged).toBe(0);
  });
});
