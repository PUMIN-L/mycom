import '@testing-library/jest-dom'
import { afterEach, vi } from 'vitest'

process.env.SESSION_SECRET = 'test-secret-key-12345678901234567890';

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter() {
    return {
      push: vi.fn(),
      replace: vi.fn(),
      prefetch: vi.fn(),
      back: vi.fn()
    }
  },
  usePathname() {
    return ''
  },
  useSearchParams() {
    return new URLSearchParams()
  },
  notFound: vi.fn(),
  redirect: vi.fn()
}))

// Mock next/headers
vi.mock('next/headers', () => ({
  cookies: vi.fn(() => ({
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn()
  })),
  headers: vi.fn(() => new Headers()),
  // Draft mode: off unless a test turns it on (session.ts enables it for a
  // logged-in admin; the showcase page reads it).
  draftMode: vi.fn(async () => ({ isEnabled: false, enable: vi.fn(), disable: vi.fn() })),
}))

// Mock server-only
vi.mock('server-only', () => ({}))

// jsdom keeps ONE address for a whole test file. Some pages write their state
// into it (/dashboard: ?period=&value=&tab=, round 2 step 3), and the next test
// would then open on that state — so every test starts from a bare address.
afterEach(() => {
  if (typeof window !== 'undefined') window.history.replaceState(null, '', '/')
})
