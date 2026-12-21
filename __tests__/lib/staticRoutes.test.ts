// @vitest-environment node
/**
 * A STATIC route handler (`force-static`, `error`, or any `revalidate`) must not
 * hand its request to `withRoute`.
 *
 * For a static route Next does not pass the real request: it passes a Proxy whose
 * `get` calls `Reflect.get(target, prop, receiver)` with the proxy as the receiver
 * (route-modules/app-route/module.js, `forceStaticRequestHandlers`). On the newer
 * Node that Vercel runs, `Request` keeps its data in private fields, so reading
 * `method` or `headers` through that receiver throws "Cannot read private member
 * #state…". `withRoute` reads `req.method` (the same-origin guard) and `req.json`
 * before its own `try`, so the throw is not caught: it fails the prerender and
 * with it the whole deployment. Nothing noticed on a PC with an older Node.
 *
 * So a static route writes `const answer = withRoute(…)` and
 * `export function GET() { return answer(); }` — no request is read or passed on.
 * This test walks every `route.ts` under app/ and fails on a static one that does
 * otherwise.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const APP = path.join(ROOT, 'app');

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function routeFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return routeFiles(p);
    return /^route\.(?:ts|tsx|js|jsx|mjs)$/.test(e.name) ? [p] : [];
  });
}

/** `export const dynamic = "force-static" | "error"`, or any `export const revalidate`. */
function isStaticRoute(src: string): boolean {
  return (
    /^[ \t]*export\s+const\s+dynamic\s*=\s*["'](?:force-static|error)["']/m.test(src) ||
    /^[ \t]*export\s+const\s+revalidate\b/m.test(src)
  );
}

/** What is wrong with a route's source, as sentences; [] for a dynamic route or a good static one. */
function staticRouteProblems(src: string): string[] {
  if (!isStaticRoute(src)) return [];
  const problems: string[] = [];

  for (const method of METHODS) {
    const handedToWithRoute = new RegExp(
      `^[ \\t]*export\\s+const\\s+${method}\\b[^=\\n]*=\\s*withRoute\\s*(?:<[^>]*>)?\\s*\\(`,
      'm'
    );
    if (handedToWithRoute.test(src)) {
      problems.push(`${method} is exported straight from withRoute(…), which would be handed Next's request proxy`);
    }
  }

  const declaresGet = /^[ \t]*export\s+(?:async\s+)?function\s+GET\b|^[ \t]*export\s+const\s+GET\b/m.test(src);
  if (declaresGet) {
    const noParameter = [
      /^[ \t]*export\s+(?:async\s+)?function\s+GET\s*(?:<[^>]*>)?\(\s*\)/m,
      /^[ \t]*export\s+const\s+GET\s*(?::[^=]+)?=\s*(?:async\s*)?\(\s*\)\s*(?::[^=]+)?=>/m,
      /^[ \t]*export\s+const\s+GET\s*(?::[^=]+)?=\s*(?:async\s+)?function\s*\(\s*\)/m,
    ].some((re) => re.test(src));
    if (!noParameter) problems.push('GET must be a function that takes no parameter (it is given a proxy, not a request)');
  }

  return problems;
}

describe('staticRouteProblems — the rule itself', () => {
  const STATIC = 'export const dynamic = "force-static";\nexport const revalidate = 60;\n';

  it('catches a static route whose GET is withRoute(…)', () => {
    const src = `${STATIC}export const GET = withRoute("x", async () => NextResponse.json({}));\n`;
    expect(staticRouteProblems(src).join('\n')).toContain('GET is exported straight from withRoute');
  });

  it('catches withRoute with a type argument, and a typed const, and another method', () => {
    expect(staticRouteProblems(`${STATIC}export const GET = withRoute<[]>("x", async () => r);\n`)).not.toEqual([]);
    expect(staticRouteProblems(`${STATIC}export const GET: Handler = withRoute("x", async () => r);\n`)).not.toEqual([]);
    expect(staticRouteProblems(`${STATIC}export const POST = withRoute("x", async (req) => r);\n`)).not.toEqual([]);
  });

  it('catches every way of making a static route static', () => {
    const bad = 'export const GET = withRoute("x", async () => r);\n';
    expect(staticRouteProblems(`export const dynamic = "force-static";\n${bad}`)).not.toEqual([]);
    expect(staticRouteProblems(`export const dynamic = 'error';\n${bad}`)).not.toEqual([]);
    expect(staticRouteProblems(`export const revalidate = 3600;\n${bad}`)).not.toEqual([]);
    expect(staticRouteProblems(`export const revalidate = false;\n${bad}`)).not.toEqual([]);
  });

  it('catches a GET that takes a parameter', () => {
    const forms = [
      'export function GET(request: Request) { return answer(); }',
      'export async function GET(_req) { return answer(); }',
      'export const GET = (request: Request) => answer();',
      'export const GET = async (...args: unknown[]) => answer();',
      'export const GET = async function (req) { return answer(); };',
    ];
    for (const form of forms) {
      expect(staticRouteProblems(`${STATIC}${form}\n`), form).toEqual([
        'GET must be a function that takes no parameter (it is given a proxy, not a request)',
      ]);
    }
  });

  it('passes a static route whose GET takes no parameter and calls the wrapped answer', () => {
    const forms = [
      'const answer = withRoute("x", async () => r);\nexport function GET() {\n  return answer();\n}',
      'const answer = withRoute("x", async () => r);\nexport async function GET(): Promise<Response> {\n  return answer();\n}',
      'const answer = withRoute("x", async () => r);\nexport const GET = () => answer();',
      'const answer = withRoute("x", async () => r);\nexport const GET = async (): Promise<Response> => answer();',
      'const answer = withRoute("x", async () => r);\nexport const GET = async function () { return answer(); };',
    ];
    for (const form of forms) {
      expect(staticRouteProblems(`${STATIC}${form}\n`), form).toEqual([]);
    }
  });

  it('passes a dynamic route that uses withRoute, as every other route does', () => {
    expect(staticRouteProblems('export const POST = withRoute("x", async (req) => r);\n')).toEqual([]);
    expect(
      staticRouteProblems('export const dynamic = "force-dynamic";\nexport const GET = withRoute("x", async (req) => r);\n')
    ).toEqual([]);
  });

  it('does not count a commented-out line', () => {
    const src = '// export const dynamic = "force-static";\nexport const GET = withRoute("x", async (req) => r);\n';
    expect(staticRouteProblems(src)).toEqual([]);
    const commentedHandler = `${STATIC}// export const GET = withRoute("x", async () => r);\nexport function GET() { return answer(); }\n`;
    expect(staticRouteProblems(commentedHandler)).toEqual([]);
  });
});

describe('every static route handler under app/', () => {
  const files = routeFiles(APP);
  const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

  it('finds the route files, so the walk cannot pass by finding nothing', () => {
    const found = files.map(rel);
    expect(found.length).toBeGreaterThan(50);
    expect(found).toContain('app/api/catalog-search/route.ts');
    expect(found).toContain('app/api/health/route.ts');
  });

  it('finds at least the one static route we know of, and does not take a dynamic one for static', () => {
    const staticOnes = files.filter((f) => isStaticRoute(fs.readFileSync(f, 'utf8'))).map(rel);
    expect(staticOnes).toContain('app/api/catalog-search/route.ts');
    expect(staticOnes).not.toContain('app/api/health/route.ts'); // force-dynamic
  });

  it('none hands its request to withRoute or takes a request parameter', () => {
    const offenders: string[] = [];
    for (const file of files) {
      for (const problem of staticRouteProblems(fs.readFileSync(file, 'utf8'))) {
        offenders.push(`${rel(file)}: ${problem}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
