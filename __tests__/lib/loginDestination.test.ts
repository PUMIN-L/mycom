// @vitest-environment node
/**
 * Where /loginlol sends someone once they are in (app/lib/loginDestination.ts):
 * the page they were sent away from — a sticker's QR, typically — when it is
 * a page of this site, and the admin hub (/lol) otherwise. `next` comes from
 * the address bar, so nothing may lead to another site.
 */
import { describe, it, expect } from 'vitest';
import { loginDestination } from '@/app/lib/loginDestination';

describe('loginDestination', () => {
  it('follows a page of this site, keeping its query and hash', () => {
    expect(loginDestination('/stock/item/abc-123')).toBe('/stock/item/abc-123');
    expect(loginDestination('/assets/labels?ids=a,b#top')).toBe('/assets/labels?ids=a,b#top');
  });

  it('nothing given: the admin hub', () => {
    expect(loginDestination(null)).toBe('/lol');
    expect(loginDestination('')).toBe('/lol');
  });

  it('follows the hub itself, and a page under it', () => {
    expect(loginDestination('/lol')).toBe('/lol');
    expect(loginDestination('/lol/x?y=1')).toBe('/lol/x?y=1');
  });

  // A bookmark or an open tab from before the move: proxy.ts logged the visitor
  // in with ?next=/adminpanel, and once they are in the proxy moves them on to
  // /lol — so the old address is still a fair destination.
  it('still accepts the hub\'s old address — the proxy moves it on once the visitor is in', () => {
    expect(loginDestination('/adminpanel')).toBe('/adminpanel');
    expect(loginDestination('/adminpanel/x?y=1')).toBe('/adminpanel/x?y=1');
  });

  it.each([
    '//evil.example/x',
    '/\\evil.example/x',
    '/\t/evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    'stock/item/abc',
  ])('never %s', (next) => {
    expect(loginDestination(next)).toBe('/lol');
  });

  // Back to the login page would only show the form again — the page's address
  // now (/loginlol) and the one it had before (/login, which redirects there).
  it.each([
    '/login',
    '/login?next=/stock',
    '/login/x',
    '/loginlol',
    '/loginlol?next=/stock',
    '/loginlol/x',
    '/loginlol#top',
  ])('never the login page itself: %s', (next) => {
    expect(loginDestination(next)).toBe('/lol');
  });

  it('…but a page that merely starts with the same letters is a page', () => {
    expect(loginDestination('/loginlolx')).toBe('/loginlolx');
    expect(loginDestination('/login-help')).toBe('/login-help');
  });
});
