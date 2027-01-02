// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { jobFileBase, sheetContacts } from '@/app/service-job/jobSheetShared';

describe('sheetContacts', () => {
  const people = [
    { id: 'a', name: 'คุณเอ', phone: '1' },
    { id: 'b', name: 'คุณบี' },
    { id: 'c', name: 'คุณซี', phone: '3' },
  ];

  it('the main contact first, then the others in their order, nobody twice', () => {
    expect(sheetContacts('b', ['c', 'b', 'a', 'c'], people)).toEqual([
      { name: 'คุณบี', phone: '' },
      { name: 'คุณซี', phone: '3' },
      { name: 'คุณเอ', phone: '1' },
    ]);
  });

  it('skips a blank id and one that is not in the list', () => {
    expect(sheetContacts('', ['x', 'a'], people)).toEqual([{ name: 'คุณเอ', phone: '1' }]);
  });
});

describe('jobFileBase', () => {
  it('names the sheet after its number, made safe for a file system', () => {
    expect(jobFileBase('120926-22')).toBe('ServiceJob-120926-22');
    expect(jobFileBase('JOB 12/09')).toBe('ServiceJob-JOB_12_09');
    expect(jobFileBase('')).toBe('ServiceJob-document');
  });
});
