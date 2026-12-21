// @vitest-environment node
/**
 * next.config.ts redirects for the two addresses that moved: the admin hub
 * (/adminpanel → /lol) and the login page (/login → /loginlol). Redirects run
 * BEFORE the proxy (node_modules/next/dist/docs/01-app/03-api-reference/
 * 03-file-conventions/proxy.md, "Execution order"), and they are the same for
 * everybody — a logged-out visitor included. Which is why they must not name
 * the hub's address.
 */
import { describe, it, expect } from 'vitest';
import nextConfig from '../next.config';
import { LOGIN_PATH } from '@/app/lib/loginPath';

async function redirects() {
  return nextConfig.redirects!();
}

describe('/showcase — the old home of the admin hub', () => {
  it('goes to /adminpanel (exact path only), which the proxy then handles', async () => {
    const list = await redirects();
    const entry = list.find((r) => r.source === '/showcase');
    expect(entry).toMatchObject({ destination: '/adminpanel', permanent: false });
    // Only the exact path: /showcase/{id} content pages are public.
    expect(list.some((r) => r.source.startsWith('/showcase/'))).toBe(false);
  });

  it('no redirect goes straight to /lol — it would name the hub to anybody who asked', async () => {
    for (const r of await redirects()) {
      expect(r.destination, r.source).not.toMatch(/^\/lol(\/|\?|$)/);
    }
  });
});

describe('/login — the login page moved to /loginlol', () => {
  it('/login (exact) redirects to the login page, not permanently', async () => {
    const entry = (await redirects()).find((r) => r.source === '/login');
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({ destination: '/loginlol', permanent: false });
    // The destination is the shared constant's value, written out once more here.
    expect(entry!.destination).toBe(LOGIN_PATH);
  });

  it('is the exact path only: no catch-all, no condition, no query in the destination', async () => {
    const entry = (await redirects()).find((r) => r.source === '/login')!;
    expect(entry.source).not.toContain(':');
    expect(entry.source).not.toContain('*');
    // Next passes the request's query through to the destination of a redirect
    // (redirects.md); a destination of its own would not need one.
    expect(entry.destination).not.toContain('?');
    expect((entry as { has?: unknown }).has).toBeUndefined();
    expect((entry as { missing?: unknown }).missing).toBeUndefined();
  });
});
