// @vitest-environment node
/**
 * LOGIN_PATH (app/lib/loginPath.ts) — the one place the login page's address
 * is written. Every link, router.replace and redirect to the login page reads
 * it; the page itself lives in app/loginlol/.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { LOGIN_PATH } from '@/app/lib/loginPath';

describe('LOGIN_PATH', () => {
  it('is /loginlol', () => {
    expect(LOGIN_PATH).toBe('/loginlol');
  });

  it('is the address of a page that exists, and the old folder is gone', () => {
    const app = path.resolve(__dirname, '..', '..', 'app');
    expect(fs.existsSync(path.join(app, LOGIN_PATH.slice(1), 'page.tsx'))).toBe(true);
    expect(fs.existsSync(path.join(app, 'login'))).toBe(false);
  });
});
