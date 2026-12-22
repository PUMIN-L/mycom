// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { callHref, formatThaiPhone, mailtoHref, phoneParts, toThaiE164 } from '@/app/lib/phone';

const joined = (text: string) => phoneParts(text).map((p) => p.text).join('');
const links = (text: string) => phoneParts(text).filter((p) => p.href).map((p) => [p.text, p.href]);

describe('phoneParts — each number in the company phone becomes tap-to-call', () => {
  it('one number: one tel: link, in E.164', () => {
    expect(links('062-012-9895')).toEqual([['062-012-9895', 'tel:+66620129895']]);
  });

  it('two numbers: two links, the separator stays text', () => {
    expect(links('02-123-4567, 081-234-5678')).toEqual([
      ['02-123-4567', 'tel:+6621234567'],
      ['081-234-5678', 'tel:+66812345678'],
    ]);
    expect(links('02-123-4567 หรือ 081-234-5678')).toHaveLength(2);
  });

  it('gives the dialler no extension, but keeps it on screen', () => {
    expect(links('02-123-4567 ต่อ 12')).toEqual([['02-123-4567 ต่อ 12', 'tel:+6621234567']]);
  });

  it('"02-123-4567/8" links the first number and leaves "/8" as text', () => {
    expect(links('02-123-4567/8')).toEqual([['02-123-4567', 'tel:+6621234567']]);
  });

  it('a number already in international form is kept so', () => {
    expect(links('+66-62-012-9895')).toEqual([['+66-62-012-9895', 'tel:+66620129895']]);
  });

  it('anything that is not a phone number is not a link', () => {
    expect(links('โทร')).toEqual([]);
    expect(links('1234')).toEqual([]);
    expect(links('')).toEqual([]);
  });

  it.each(['02-123-4567, 081-234-5678', '02-123-4567/8', 'Tel. 02 123 4567 ต่อ 9', '+66-62-012-9895'])(
    'joined back, the parts are exactly what was typed: %p',
    (text) => {
      expect(joined(text)).toBe(text);
    }
  );

  it('toThaiE164 is still re-exported from settingsStore for its old importers', async () => {
    const store = await import('@/app/lib/settingsStore');
    expect(store.toThaiE164).toBe(toThaiE164);
  });
});

// A link must never dial a different number than the one on screen.
describe('phoneParts — only a number of the right shape is linked', () => {
  it.each([
    ['02-123-4567-8', 'a range written "4567-8": 10 digits from 2 would dial a wrong number'],
    ['081-234-567', 'a mobile number short by a digit'],
    ['02-1234-56789', 'a landline with digits to spare'],
    ['1800-123-456', 'a toll-free number, which is not +66 then the rest'],
  ])('%p stays text (%s)', (text) => {
    expect(links(text)).toEqual([]);
    expect(joined(text)).toBe(text);
  });

  it.each([
    ['053-123-456', 'tel:+6653123456'],
    ['099 999 9999', 'tel:+66999999999'],
    ['+1 415 555 0100', 'tel:+14155550100'],
  ])('%p is linked as %p', (text, href) => {
    expect(links(text)).toEqual([[text, href]]);
  });
});

describe('formatThaiPhone — a bare Thai number gets its dashes, anything else stays as typed', () => {
  it('mobiles 3-3-4, Bangkok 2-3-4, the provinces 3-3-3', () => {
    expect(formatThaiPhone('0812345678')).toBe('081-234-5678');
    expect(formatThaiPhone('0612345678')).toBe('061-234-5678');
    expect(formatThaiPhone('0912345678')).toBe('091-234-5678');
    expect(formatThaiPhone('021234567')).toBe('02-123-4567');
    expect(formatThaiPhone('038123456')).toBe('038-123-456');
    expect(formatThaiPhone(' 0812345678 ')).toBe('081-234-5678');
  });

  it('leaves alone what was typed with its own formatting, or is not one Thai number', () => {
    for (const typed of ['081-234-5678', '02 123 4567', '02-123-4567 ต่อ 105', '0812345678, 021234567', '+66812345678', '1234', '021234567105', '0112345678', 'สายใน 12']) {
      expect(formatThaiPhone(typed)).toBe(typed);
    }
  });

  it('nothing is nothing', () => {
    expect(formatThaiPhone('')).toBe('');
    expect(formatThaiPhone(null)).toBe('');
    expect(formatThaiPhone(undefined)).toBe('');
  });
});

// The call button on a phone's cards (/customers): ONE link, to the first number
// of the field that can really be dialled — never a guess.
describe('callHref — the first diallable number of a phone field', () => {
  it.each([
    ['081-234-5678', 'tel:+66812345678'],
    ['0812345678', 'tel:+66812345678'],
    ['  081-234-5678  ', 'tel:+66812345678'],
    ['02-123-4567/8', 'tel:+6621234567'],
    ['02-123-4567, 081-234-5678', 'tel:+6621234567'],
    ['02-123-4567 ต่อ 12', 'tel:+6621234567'],
    ['+66-62-012-9895', 'tel:+66620129895'],
  ])('%p dials %p', (text, href) => {
    expect(callHref(text)).toBe(href);
  });

  it('skips a part that is only words and takes the first real number', () => {
    expect(callHref('รอสาย, 081-234-5678')).toBe('tel:+66812345678');
  });

  it.each([[''], ['   '], [null], [undefined], ['abc'], ['โทร'], ['1234'], ['081-234-567'], ['02-123-4567-8']])(
    '%p has nothing to dial',
    (text) => {
      expect(callHref(text as string | null | undefined)).toBeNull();
    }
  );

  it('agrees with phoneParts: the same first link', () => {
    for (const text of ['02-123-4567/8', '062-012-9895', 'x, 099 999 9999']) {
      expect(callHref(text)).toBe(phoneParts(text).find((p) => p.href)?.href ?? null);
    }
  });
});

// A mailto: link is built only from something that is one plain address — a
// typed "a@b, c@d" or "a@b.co?subject=x" would otherwise mail the wrong people
// or add a header nobody typed.
describe('mailtoHref — a mailto: link for one plain address, else nothing', () => {
  it.each([
    ['a@b.co', 'mailto:a@b.co'],
    ['somchai@example.com', 'mailto:somchai@example.com'],
    ['  a@b.co  ', 'mailto:a@b.co'],
    ['first.last+tag@mail.example.co.th', 'mailto:first.last+tag@mail.example.co.th'],
    ['A@B.CO', 'mailto:A@B.CO'],
  ])('%p becomes %p', (text, href) => {
    expect(mailtoHref(text)).toBe(href);
  });

  it.each([
    [''], ['   '], [null], [undefined],
    ['a@b'], ['a b@c.co'], ['a@b c.co'], ['a@b.co,c@d.co'], ['a@b.co;c@d.co'], ['a@b.co c@d.co'],
    ['a@b.co?subject=x'], ['a@b.co#x'], ['a@@b.co'], ['@b.co'], ['a@'], ['a@.co'], ['a@b..co'], ['a@b.co.'],
    ['mailto:a@b.co'], ['คุณสมชาย <a@b.co>'], ['not-an-email'],
  ])('%p is not linked', (text) => {
    expect(mailtoHref(text as string | null | undefined)).toBeNull();
  });
});
