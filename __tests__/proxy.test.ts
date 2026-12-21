// @vitest-environment node
/**
 * proxy.ts — Next 16's `proxy` file convention (formerly middleware.ts,
 * which Next 16 deprecates). The page gate for the admin screens: no validly
 * signed session cookie → /loginlol. Run against tokens the app itself issues.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';

vi.mock('@/app/lib/settingsStore', () => ({ getSessionEpoch: vi.fn(async () => 0) }));

import { proxy, config } from '@/proxy';
import { encrypt } from '@/app/lib/session';
import { issueLoginDeviceToken } from '@/app/lib/loginDevice';

const root = path.resolve(__dirname, '..');

const visit = (pathname: string, session?: string) =>
  proxy(
    new NextRequest(`http://localhost:3000${pathname}`, {
      headers: session ? { cookie: `session=${session}` } : {},
    })
  );

const redirectedToLogin = (res: Response) =>
  res.status === 307 && new URL(res.headers.get('location')!).pathname === '/loginlol';
const passedThrough = (res: Response) => res.headers.get('x-middleware-next') === '1';

describe('proxy — the admin page gate', () => {
  it('sends a visitor with no session to /loginlol', async () => {
    expect(redirectedToLogin(await visit('/dashboard'))).toBe(true);
  });

  it('remembers where it was going, so the login can send it back — a sticker QR opens the piece', async () => {
    const res = await visit('/stock/item/abc-123?x=1');
    expect(redirectedToLogin(res)).toBe(true);
    expect(new URL(res.headers.get('location')!).searchParams.get('next')).toBe('/stock/item/abc-123?x=1');
  });

  // The stickers' QR codes (and any old e-mail link) hold /assets/… and
  // /stock/… — still gated, and still bounced to the login page's NEW address.
  it.each(['/assets/x', '/stock/x', '/assets/item/abc-123', '/stock/item/abc-123'])(
    'a sticker link %s with no session → /loginlol?next=…, to come back to it',
    async (pathname) => {
      const res = await visit(pathname);
      expect(res.status).toBe(307);
      const location = new URL(res.headers.get('location')!);
      expect(location.pathname + location.search).toBe(`/loginlol?next=${encodeURIComponent(pathname)}`);
    }
  );

  it('lets a session the app issued through', async () => {
    const token = await encrypt({ userId: '1', username: 'admin', expiresAt: new Date(Date.now() + 60_000) });
    expect(passedThrough(await visit('/dashboard', token))).toBe(true);
  });

  it('refuses a token signed with another key', async () => {
    const forged = await new SignJWT({ userId: '1', username: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('not-the-session-secret-at-all-0000'));
    expect(redirectedToLogin(await visit('/settings', forged))).toBe(true);
  });

  it('refuses an expired session', async () => {
    const expired = await new SignJWT({ userId: '1', username: 'admin' })
      .setProtectedHeader({ alg: 'HS256' })
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    expect(redirectedToLogin(await visit('/settings', expired))).toBe(true);
  });

  // The device cookie is a JWT too, signed with a key DERIVED from the session
  // secret precisely so that it is never accepted as a session here.
  it('refuses a login-device token as a session', async () => {
    const device = await issueLoginDeviceToken('admin', 0);
    expect(redirectedToLogin(await visit('/accounting', device))).toBe(true);
  });

  it('refuses garbage', async () => {
    expect(redirectedToLogin(await visit('/accounting', 'not.a.jwt'))).toBe(true);
  });
});

describe('proxy — the file convention', () => {
  it('is proxy.ts exporting `proxy`; a leftover middleware.ts is gone', async () => {
    expect(typeof proxy).toBe('function');
    const mod = (await import('@/proxy')) as Record<string, unknown>;
    expect(mod.middleware).toBeUndefined();
    // Next refuses to build with both files, and the old name is deprecated.
    for (const old of ['middleware.ts', 'middleware.js', 'src/middleware.ts']) {
      expect(fs.existsSync(path.join(root, old)), old).toBe(false);
    }
  });

  it('declares no `runtime` — Proxy is Node.js only, and the export is an error', async () => {
    const mod = (await import('@/proxy')) as Record<string, unknown>;
    expect(mod.runtime).toBeUndefined();
  });

  it('still gates every admin area, and never the public pages beside them', () => {
    const matcher = config.matcher as string[];
    for (const area of [
      // /lol is the admin hub; /adminpanel is its old address, kept so a
      // bookmark still gets sent on (to the login page, or to /lol).
      '/accounting', '/adminpanel', '/assets', '/create-content', '/create-product', '/crm', '/customers',
      '/dashboard', '/documents', '/edit-product', '/expenses', '/lol', '/product-specs',
      '/purchase-order', '/quotation', '/service-job', '/settings', '/stock', '/suppliers', '/tools',
    ]) {
      expect(matcher, area).toContain(area);
      expect(matcher, `${area}/:path*`).toContain(`${area}/:path*`);
    }
    // /showcase/{id}, /document/{id} (singular) and /catalog are customer-facing.
    // The login page is not gated either: it is where the gate sends people.
    for (const publicPath of [
      '/showcase', '/showcase/:path*', '/document', '/document/:path*', '/catalog', '/',
      '/login', '/loginlol', '/loginlol/:path*',
    ]) {
      expect(matcher).not.toContain(publicPath);
    }
  });
});

// The admin hub moved from /adminpanel to /lol, and the owner's rule is that a
// visitor who is not logged in is never told the new address by the server: the
// old one sends them to the login page (not on to /lol), and only a session
// that has passed the signature check is moved on.
describe('proxy — the admin hub at /lol, and the old address /adminpanel', () => {
  const session = () => encrypt({ userId: '1', username: 'admin', expiresAt: new Date(Date.now() + 60_000) });
  const locationOf = (res: Response) => new URL(res.headers.get('location')!);
  const setCookie = (res: Response) => res.headers.get('set-cookie') ?? '';

  describe('without a session', () => {
    it.each([
      ['/lol', '/lol'],
      ['/lol/x/y?a=1', '/lol/x/y?a=1'],
      ['/adminpanel', '/adminpanel'],
      ['/adminpanel/x/y?a=1&b=2', '/adminpanel/x/y?a=1&b=2'],
    ])('%s goes to the login page, with next = what was asked for', async (asked, next) => {
      const res = await visit(asked);
      expect(res.status).toBe(307);
      const location = locationOf(res);
      expect(location.pathname).toBe('/loginlol');
      expect(location.searchParams.get('next')).toBe(next);
    });

    it('the old address does not give the new one away — not in the redirect, not anywhere in the response', async () => {
      for (const asked of ['/adminpanel', '/adminpanel/', '/adminpanel/x?y=1']) {
        const res = await visit(asked);
        expect(redirectedToLogin(res), asked).toBe(true);
        expect(res.headers.get('location'), asked).not.toContain('/lol');
        expect([...res.headers.entries()].join('\n'), asked).not.toMatch(/\/lol(?![a-z])/);
      }
    });

    it('a signature that does not check out is a visitor with no session: the old address still does not name /lol', async () => {
      const forged = await new SignJWT({ userId: '1', username: 'admin' })
        .setProtectedHeader({ alg: 'HS256' })
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode('not-the-session-secret-at-all-0000'));
      const res = await visit('/adminpanel', forged);
      expect(locationOf(res).pathname).toBe('/loginlol');
      expect(locationOf(res).searchParams.get('next')).toBe('/adminpanel');
      expect(res.headers.get('location')).not.toContain('/lol');
    });
  });

  describe('with a valid session', () => {
    it('/lol passes straight through', async () => {
      const res = await visit('/lol', await session());
      expect(passedThrough(res)).toBe(true);
      expect(res.headers.get('location')).toBeNull();
    });

    it('/lol/… passes straight through', async () => {
      expect(passedThrough(await visit('/lol/x?y=1', await session()))).toBe(true);
    });

    it('/adminpanel is moved to /lol (307)', async () => {
      const res = await visit('/adminpanel', await session());
      expect(res.status).toBe(307);
      const location = locationOf(res);
      expect(location.origin).toBe('http://localhost:3000');
      expect(location.pathname).toBe('/lol');
      expect(location.search).toBe('');
    });

    it('a path under the old address keeps the rest of its path', async () => {
      const res = await visit('/adminpanel/x/y', await session());
      expect(res.status).toBe(307);
      expect(locationOf(res).pathname).toBe('/lol/x/y');
    });

    it('…and its query, untouched', async () => {
      const res = await visit('/adminpanel/x?a=1&b=two%20words&a=3', await session());
      expect(res.status).toBe(307);
      const location = locationOf(res);
      expect(location.pathname).toBe('/lol/x');
      expect(location.search).toBe('?a=1&b=two%20words&a=3');
      expect(locationOf(await visit('/adminpanel?z=9', await session())).search).toBe('?z=9');
    });

    // Whole path segments: "/adminpanelx" is some other page that happens to
    // start with the same letters, not the old hub.
    it('compares whole path segments: /adminpanelx is not the old address', async () => {
      const res = await visit('/adminpanelx', await session());
      expect(passedThrough(res)).toBe(true);
      expect(res.headers.get('location')).toBeNull();
      const under = await visit('/adminpanelx/y', await session());
      expect(passedThrough(under)).toBe(true);
    });

    it('…and /lolx is not the hub, so nothing is made of it either way', async () => {
      expect(passedThrough(await visit('/lolx', await session()))).toBe(true);
    });
  });

  // The hint cookie rule (proxy — the session hint for older sessions, below)
  // holds on the redirect to /lol as well: the browser lands on /lol with it.
  describe('the session hint on the redirect to /lol', () => {
    const visitWith = (pathname: string, cookie: string) =>
      proxy(new NextRequest(`http://localhost:3000${pathname}`, { headers: { cookie } }));

    it('a valid session without has_session gets it on the redirect, expiring with the session', async () => {
      const token = await session();
      const res = await visitWith('/adminpanel/x?y=1', `session=${token}`);
      expect(res.status).toBe(307);
      expect(locationOf(res).pathname).toBe('/lol/x');
      expect(setCookie(res)).toMatch(/has_session=1/);
      expect(setCookie(res)).not.toMatch(/HttpOnly/i);
      expect(setCookie(res)).toMatch(/Expires=/i);
    });

    it('a session that already has it is left alone', async () => {
      const token = await session();
      const res = await visitWith('/adminpanel', `session=${token}; has_session=1`);
      expect(res.status).toBe(307);
      expect(setCookie(res)).not.toMatch(/has_session/);
    });

    it('a visitor without a valid session never gets one — not on the old address either', async () => {
      const res = await visitWith('/adminpanel', 'session=not-a-token');
      expect(redirectedToLogin(res)).toBe(true);
      expect(setCookie(res)).not.toMatch(/has_session/);
    });
  });
});

// A session issued before the "a session exists" hint existed has none, and
// AuthContext would then never ask /api/auth/me for it. The admin page gate
// gives such a session its hint, expiring with the session.
describe('proxy — the session hint for older sessions', () => {
  const visitWith = (cookie: string) =>
    proxy(new NextRequest('http://localhost:3000/dashboard', { headers: { cookie } }));
  const setCookie = (res: Response) => res.headers.get('set-cookie') ?? '';

  it('adds has_session to a valid session that lacks it, expiring with the session', async () => {
    const token = await encrypt({ userId: '1', username: 'admin', expiresAt: new Date(Date.now() + 60_000) });
    const res = await visitWith(`session=${token}`);
    expect(passedThrough(res)).toBe(true);
    expect(setCookie(res)).toMatch(/has_session=1/);
    expect(setCookie(res)).not.toMatch(/HttpOnly/i);
    expect(setCookie(res)).toMatch(/Expires=/i);
  });

  it('leaves a session that already has it alone', async () => {
    const token = await encrypt({ userId: '1', username: 'admin', expiresAt: new Date(Date.now() + 60_000) });
    const res = await visitWith(`session=${token}; has_session=1`);
    expect(setCookie(res)).not.toMatch(/has_session/);
  });

  it('never gives one to a visitor without a valid session', async () => {
    const res = await visitWith('session=not-a-token');
    expect(redirectedToLogin(res)).toBe(true);
    expect(setCookie(res)).not.toMatch(/has_session/);
  });
});
