// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const conn = { query: vi.fn() };
vi.mock('@/app/lib/db', () => ({ query: vi.fn(), withTransaction: vi.fn(async (fn: (c: typeof conn) => unknown) => fn(conn)) }));
import { query, withTransaction } from '@/app/lib/db';

// The default approver is one row in `settings`; its reads and writes are the
// settings store's. Faked here (which also keeps next/cache out of this file).
vi.mock('@/app/lib/settingsStore', () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));
import { getSetting, setSetting } from '@/app/lib/settingsStore';

import {
  DEFAULT_APPROVER_SETTING,
  getAllSalespeople,
  getSalesperson,
  createSalesperson,
  updateSalesperson,
  deleteSalesperson,
  getDefaultApproverId,
  setDefaultApproverId,
  salespersonInputError,
  isOurSignatureUrl,
} from '@/app/lib/salesStore';

const SIGNATURE = 'https://res.cloudinary.com/demo/image/upload/v1700000000/samples/mycom/signatures/somchai.png';

/** The value an INSERT / UPDATE sent for `column`, read off the statement's own column list. */
function insertedValue(call: unknown[], column: string): unknown {
  const sql = String(call[0]);
  const columns = sql.match(/\(([^)]*)\)\s*VALUES/)![1].split(',').map((c) => c.trim());
  return (call[1] as unknown[])[columns.indexOf(column)];
}
function updatedValue(call: unknown[], column: string): unknown {
  const sets = String(call[0]).match(/SET ([\s\S]*) WHERE/)![1].split(',').map((c) => c.trim());
  return (call[1] as unknown[])[sets.indexOf(`${column} = ?`)];
}

// The signature addresses in this file are on the cloud "demo". The store only
// accepts an address on OUR cloud, which it reads from the environment when it
// is asked (not when it is loaded) — so each test sets it, and puts it back.
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** The same picture as SIGNATURE, on another cloud. */
const OTHER_CLOUD_SIGNATURE = SIGNATURE.replace('/demo/', '/someone-else/');

describe('salesStore', () => {
  describe('createSalesperson', () => {
    it('sanitizes and truncates fields to the DB column limits instead of erroring on oversized input', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // INSERT
        .mockResolvedValueOnce([[{ id: 'sp1' }]] as any); // getSalesperson

      await createSalesperson({
        name: 'A'.repeat(300),
        phone: '1'.repeat(300),
        email: '<b>a</b>@' + 'x'.repeat(300) + '.com',
        note: 'y'.repeat(6000),
      });

      const insertCall = vi.mocked(query).mock.calls[0];
      expect(insertCall[0]).toContain('INSERT INTO salespeople');
      expect((insertedValue(insertCall, 'name') as string).length).toBe(255);
      expect((insertedValue(insertCall, 'phone') as string).length).toBe(255);
      expect((insertedValue(insertCall, 'email') as string).length).toBe(255);
      expect((insertedValue(insertCall, 'note') as string).length).toBe(5000);
    });

    // The signature picture (schema v65) is a Cloudinary address, validated by
    // its SHAPE (isSignatureUrl) — never entity-escaped like a typed text.
    describe('signatureUrl', () => {
      const created = async (data: Parameters<typeof createSalesperson>[0]) => {
        vi.mocked(query)
          .mockResolvedValueOnce([{ affectedRows: 1 }] as never) // INSERT
          .mockResolvedValueOnce([[{ id: 'sp1' }]] as never); // getSalesperson
        await createSalesperson(data);
        return vi.mocked(query).mock.calls[0];
      };

      it('stores a valid address exactly as given', async () => {
        const call = await created({ name: 'สมชาย', signatureUrl: SIGNATURE });
        expect(String(call[0])).toContain('signatureUrl');
        expect(insertedValue(call, 'signatureUrl')).toBe(SIGNATURE);
      });

      it.each([['empty text', ''], ['null', null], ['left out', undefined]])('%s is stored as NULL', async (_label, value) => {
        const call = await created({ name: 'สมชาย', signatureUrl: value as string | null | undefined });
        expect(insertedValue(call, 'signatureUrl')).toBeNull();
      });

      it('an address that is not a signature picture never reaches the database', async () => {
        await expect(createSalesperson({ name: 'สมชาย', signatureUrl: 'https://example.com/a.png' })).rejects.toThrow();
        await expect(createSalesperson({ name: 'สมชาย', signatureUrl: SIGNATURE + '?x=1' })).rejects.toThrow();
        expect(query).not.toHaveBeenCalled();
      });

      it("another cloud's signature picture never reaches the database, and neither does any when the cloud is unknown", async () => {
        await expect(createSalesperson({ name: 'สมชาย', signatureUrl: OTHER_CLOUD_SIGNATURE })).rejects.toThrow('รูปลายเซ็นไม่ถูกต้อง');
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
        await expect(createSalesperson({ name: 'สมชาย', signatureUrl: SIGNATURE })).rejects.toThrow('รูปลายเซ็นไม่ถูกต้อง');
        expect(query).not.toHaveBeenCalled();
      });

      it('a picture on our cloud is stored — the cloud is read when asked, so a change of environment counts', async () => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'someone-else');
        const call = await created({ name: 'สมชาย', signatureUrl: OTHER_CLOUD_SIGNATURE });
        expect(insertedValue(call, 'signatureUrl')).toBe(OTHER_CLOUD_SIGNATURE);
      });
    });
  });

  describe('updateSalesperson', () => {
    it('truncates an oversized field on update too', async () => {
      vi.mocked(query)
        .mockResolvedValueOnce([{ affectedRows: 1 }] as any) // UPDATE
        .mockResolvedValueOnce([[{ id: 'sp1' }]] as any); // getSalesperson

      await updateSalesperson('sp1', { name: 'B'.repeat(400) });

      const updateCall = vi.mocked(query).mock.calls[0];
      expect(updateCall[0]).toContain('UPDATE salespeople SET');
      const values = updateCall[1] as unknown[];
      expect((values[0] as string).length).toBe(255);
    });

    describe('signatureUrl', () => {
      const updated = async (data: Parameters<typeof updateSalesperson>[1]) => {
        vi.mocked(query)
          .mockResolvedValueOnce([{ affectedRows: 1 }] as never) // UPDATE
          .mockResolvedValueOnce([[{ id: 'sp1' }]] as never); // getSalesperson
        await updateSalesperson('sp1', data);
        return vi.mocked(query).mock.calls[0];
      };

      it('stores a valid address exactly as given', async () => {
        const call = await updated({ signatureUrl: SIGNATURE });
        expect(updatedValue(call, 'signatureUrl')).toBe(SIGNATURE);
        expect((call[1] as unknown[]).at(-1)).toBe('sp1');
      });

      it.each([['empty text', ''], ['null', null]])('%s clears it: stored as NULL', async (_label, value) => {
        const call = await updated({ signatureUrl: value as string | null });
        expect(String(call[0])).toContain('signatureUrl = ?');
        expect(updatedValue(call, 'signatureUrl')).toBeNull();
      });

      it('leaves the column alone when the field is not sent — an edit of the name must not erase the picture', async () => {
        const call = await updated({ name: 'สมชาย' });
        expect(String(call[0])).not.toContain('signatureUrl');
      });

      it('changes only the picture when only the picture is sent', async () => {
        const call = await updated({ signatureUrl: SIGNATURE });
        expect(String(call[0]).replace(/\s+/g, ' ')).toBe('UPDATE salespeople SET signatureUrl = ? WHERE id = ?');
      });

      it('an address that is not a signature picture never reaches the database', async () => {
        await expect(updateSalesperson('sp1', { signatureUrl: 'http://res.cloudinary.com/demo/image/upload/samples/mycom/signatures/a.png' })).rejects.toThrow();
        expect(query).not.toHaveBeenCalled();
      });

      it("another cloud's signature picture never reaches the database, and neither does any when the cloud is unknown", async () => {
        await expect(updateSalesperson('sp1', { signatureUrl: OTHER_CLOUD_SIGNATURE })).rejects.toThrow('รูปลายเซ็นไม่ถูกต้อง');
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
        await expect(updateSalesperson('sp1', { signatureUrl: SIGNATURE })).rejects.toThrow('รูปลายเซ็นไม่ถูกต้อง');
        expect(query).not.toHaveBeenCalled();
      });

      it('clearing it needs no cloud at all: empty text and null are stored as NULL even when the cloud is unknown', async () => {
        vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
        const call = await updated({ signatureUrl: '' });
        expect(updatedValue(call, 'signatureUrl')).toBeNull();
      });
    });
  });

  describe('getAllSalespeople / getSalesperson / deleteSalesperson', () => {
    it('getAllSalespeople returns the raw row list', async () => {
      vi.mocked(query).mockResolvedValueOnce([[{ id: 'sp1' }, { id: 'sp2' }]] as any);
      expect(await getAllSalespeople()).toHaveLength(2);
    });

    it('getSalesperson returns null when not found', async () => {
      vi.mocked(query).mockResolvedValueOnce([[]] as any);
      expect(await getSalesperson('missing')).toBeNull();
    });

    it('deleteSalesperson reports success/failure by affected rows', async () => {
      conn.query.mockResolvedValue([{ affectedRows: 1 }]);
      expect(await deleteSalesperson('sp1')).toBe(true);
      conn.query.mockResolvedValue([{ affectedRows: 0 }]);
      expect(await deleteSalesperson('missing')).toBe(false);
    });

    it('deleteSalesperson leaves the companies they looked after with nobody, in the same transaction', async () => {
      conn.query.mockResolvedValue([{ affectedRows: 1 }]);
      await deleteSalesperson('sp1');
      const sql = conn.query.mock.calls.map(([s]) => String(s).replace(/\s+/g, ' '));
      expect(sql[0]).toBe('UPDATE companies SET salespersonId = NULL WHERE salespersonId = ?');
      expect(conn.query.mock.calls[0][1]).toEqual(['sp1']);
      expect(sql[2]).toBe('DELETE FROM salespeople WHERE id = ?');
      expect(query).not.toHaveBeenCalled();
    });

    // A deleted default approver must leave NO default, not a dangling id that
    // names nobody — in the same transaction as the delete, so the two cannot
    // be separated, and only when the setting named THIS salesperson.
    it('deleteSalesperson clears the default approver when it was this salesperson — same transaction, same connection, only that id', async () => {
      conn.query.mockResolvedValue([{ affectedRows: 1 }]);
      await deleteSalesperson('sp1');
      expect(withTransaction).toHaveBeenCalledTimes(1);
      const calls = conn.query.mock.calls;
      const settingsCall = calls.find(([sql]) => String(sql).includes('settings'))!;
      expect(settingsCall).toBeDefined();
      expect(String(settingsCall[0]).replace(/\s+/g, ' ')).toBe("UPDATE settings SET value = '' WHERE name = ? AND value = ?");
      expect(settingsCall[1]).toEqual([DEFAULT_APPROVER_SETTING, 'sp1']);
      expect(DEFAULT_APPROVER_SETTING).toBe('quotation_default_approver');
      // Before the DELETE, all three through the transaction's own connection.
      expect(calls.map(([sql]) => String(sql).split(' ').slice(0, 2).join(' '))).toEqual(['UPDATE companies', 'UPDATE settings', 'DELETE FROM']);
      expect(query).not.toHaveBeenCalled();
      expect(setSetting).not.toHaveBeenCalled();
    });

    it('deleteSalesperson still reports by the DELETE\'s affected rows, whatever the settings update touched', async () => {
      conn.query.mockImplementation(async (sql: string) => [{ affectedRows: String(sql).startsWith('DELETE') ? 0 : 1 }]);
      expect(await deleteSalesperson('missing')).toBe(false);
    });
  });

  describe('salespersonInputError — signatureUrl', () => {
    it('may be left out, null or empty', () => {
      expect(salespersonInputError({ name: 'สมชาย' }, true)).toBeNull();
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: null }, true)).toBeNull();
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: '' }, true)).toBeNull();
      expect(salespersonInputError({ signatureUrl: '' }, false)).toBeNull();
    });

    it('a valid signature address passes', () => {
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: SIGNATURE }, true)).toBeNull();
      expect(salespersonInputError({ signatureUrl: SIGNATURE }, false)).toBeNull();
    });

    it('a string that is not a signature address is "รูปลายเซ็นไม่ถูกต้อง"', () => {
      for (const url of [
        'not a url',
        'https://example.com/a.png',
        'https://res.cloudinary.com/demo/image/upload/v1/samples/mycom/product.png',
        SIGNATURE + '?x=1',
        ' ' + SIGNATURE,
      ]) {
        expect(salespersonInputError({ name: 'สมชาย', signatureUrl: url }, true), url).toBe('รูปลายเซ็นไม่ถูกต้อง');
      }
    });

    it('something that is not text is "ข้อมูลไม่ถูกต้อง"', () => {
      for (const value of [5, true, {}, [], [SIGNATURE]]) {
        expect(salespersonInputError({ name: 'สมชาย', signatureUrl: value }, true), JSON.stringify(value)).toBe('ข้อมูลไม่ถูกต้อง');
      }
    });

    // The shape check (isSignatureUrl) takes any cloud name — the browser cannot
    // know ours. The server does: an address on another cloud is not ours to print.
    it("another cloud's picture is \"รูปลายเซ็นไม่ถูกต้อง\" — in a create and in an edit", () => {
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: OTHER_CLOUD_SIGNATURE }, true)).toBe('รูปลายเซ็นไม่ถูกต้อง');
      expect(salespersonInputError({ signatureUrl: OTHER_CLOUD_SIGNATURE }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
    });

    it('a cloud that merely starts like ours is not ours', () => {
      expect(salespersonInputError({ signatureUrl: SIGNATURE.replace('/demo/', '/demo-2/') }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
      expect(salespersonInputError({ signatureUrl: SIGNATURE.replace('/demo/', '/dem/') }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
    });

    it.each([['empty', ''], ['unset', undefined]])('with the cloud name %s, no address is accepted — but none at all still is', (_label, value) => {
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', value);
      expect(salespersonInputError({ signatureUrl: SIGNATURE }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
      expect(salespersonInputError({ signatureUrl: OTHER_CLOUD_SIGNATURE }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: '' }, true)).toBeNull();
      expect(salespersonInputError({ name: 'สมชาย', signatureUrl: null }, true)).toBeNull();
      expect(salespersonInputError({ name: 'สมชาย' }, true)).toBeNull();
    });

    it('the cloud is read when asked, not when the store is loaded', () => {
      expect(salespersonInputError({ signatureUrl: OTHER_CLOUD_SIGNATURE }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
      vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'someone-else');
      expect(salespersonInputError({ signatureUrl: OTHER_CLOUD_SIGNATURE }, false)).toBeNull();
      expect(salespersonInputError({ signatureUrl: SIGNATURE }, false)).toBe('รูปลายเซ็นไม่ถูกต้อง');
    });
  });

  describe('the default approver (quotation_default_approver)', () => {
    it('is stored in the settings table under that name', () => {
      expect(DEFAULT_APPROVER_SETTING).toBe('quotation_default_approver');
    });

    it('getDefaultApproverId: nothing stored → null, and no salesperson is looked up', async () => {
      vi.mocked(getSetting).mockResolvedValue(null);
      expect(await getDefaultApproverId()).toBeNull();
      expect(getSetting).toHaveBeenCalledWith(DEFAULT_APPROVER_SETTING);
      expect(query).not.toHaveBeenCalled();
    });

    it('getDefaultApproverId: an empty value → null', async () => {
      vi.mocked(getSetting).mockResolvedValue('');
      expect(await getDefaultApproverId()).toBeNull();
      expect(query).not.toHaveBeenCalled();
    });

    it('getDefaultApproverId: an id that names no salesperson any more → null', async () => {
      vi.mocked(getSetting).mockResolvedValue('sp-gone');
      vi.mocked(query).mockResolvedValueOnce([[]] as never); // getSalesperson: none
      expect(await getDefaultApproverId()).toBeNull();
      expect(vi.mocked(query).mock.calls[0][1]).toEqual(['sp-gone']);
    });

    it('getDefaultApproverId: an id that names a salesperson → that id', async () => {
      vi.mocked(getSetting).mockResolvedValue('sp1');
      vi.mocked(query).mockResolvedValueOnce([[{ id: 'sp1', name: 'สมชาย' }]] as never);
      expect(await getDefaultApproverId()).toBe('sp1');
    });

    it('setDefaultApproverId: an id is stored as is', async () => {
      await setDefaultApproverId('sp1');
      expect(setSetting).toHaveBeenCalledWith(DEFAULT_APPROVER_SETTING, 'sp1');
    });

    it.each([['null', null], ['empty text', '']])('setDefaultApproverId: %s stores an empty value (no default)', async (_label, id) => {
      await setDefaultApproverId(id);
      expect(setSetting).toHaveBeenCalledTimes(1);
      expect(setSetting).toHaveBeenCalledWith(DEFAULT_APPROVER_SETTING, '');
    });

    it('there is ONE default: setting another replaces it (one row, written, never appended)', async () => {
      await setDefaultApproverId('sp1');
      await setDefaultApproverId('sp2');
      expect(vi.mocked(setSetting).mock.calls).toEqual([
        [DEFAULT_APPROVER_SETTING, 'sp1'],
        [DEFAULT_APPROVER_SETTING, 'sp2'],
      ]);
    });
  });
});

// Step 5.2: the quotation save (api/quotations) uses the same check on the
// signature pictures kept in a quotation, so it is exported, not private.
describe('isOurSignatureUrl', () => {
  it('accepts an address in our signatures folder on our cloud', () => {
    expect(isOurSignatureUrl(SIGNATURE)).toBe(true);
    expect(isOurSignatureUrl(SIGNATURE.replace('v1700000000/', ''))).toBe(true);
  });

  it('refuses another cloud, another folder, another host and anything that is not text', () => {
    expect(isOurSignatureUrl(OTHER_CLOUD_SIGNATURE)).toBe(false);
    expect(isOurSignatureUrl(SIGNATURE.replace('/signatures/', '/products/'))).toBe(false);
    expect(isOurSignatureUrl('https://evil.example.com/samples/mycom/signatures/x.png')).toBe(false);
    for (const bad of [undefined, null, '', 42, true, {}, [SIGNATURE]]) expect(isOurSignatureUrl(bad)).toBe(false);
  });

  it('accepts nothing while the cloud name is not set — it is read when asked, not when the file is loaded', () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', '');
    expect(isOurSignatureUrl(SIGNATURE)).toBe(false);
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'demo');
    expect(isOurSignatureUrl(SIGNATURE)).toBe(true);
  });
});
