/**
 * Checks every link in the built site (SIG-271), so that a moved guide or a
 * renamed component page fails CI rather than answering 404 to a reader.
 *
 *   pnpm --filter website build
 *   node scripts/check-links.ts
 *
 * It serves `.next/` itself with `next start`, asks for every page the build
 * prerendered, and follows each address the page names: links, scripts, styles,
 * images, the canonical and the social card. An address on `SITE_URL` is one of
 * ours, and it is asked of the local server. Any other origin is skipped, since
 * another site being down is not something a pull request broke. A `#fragment`
 * has to be the id of something on the page it points at.
 *
 * Requests carry the production `Host`, because the sitemap answers no other.
 *
 * It exits 1 on any finding.
 */
import { SITE_URL } from '../src/lib/site.ts';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { Agent, get } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

/** How many requests are in flight at once. */
const CONCURRENCY = 16;

/** How long the server has to start, in milliseconds. */
const START_TIMEOUT = 30_000;

/** How long one request has, in milliseconds. */
const REQUEST_TIMEOUT = 30_000;

interface Answer {
  status: number;
  location: string | undefined;
  html: string | undefined;
}

const agent = new Agent({ keepAlive: true, maxSockets: CONCURRENCY });

function request(port: number, path: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = get(
      { agent, host: '127.0.0.1', port, path, headers: { host: new URL(SITE_URL).host } },
      (res) => {
        const isHtml = res.headers['content-type']?.startsWith('text/html') ?? false;
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          if (isHtml) chunks.push(chunk);
        });
        res.on('error', reject);
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location,
            html: isHtml ? Buffer.concat(chunks).toString('utf8') : undefined,
          })
        );
      }
    );
    req.setTimeout(REQUEST_TIMEOUT, () => req.destroy(new Error(`${path} did not answer`)));
    req.on('error', reject);
  });
}

function decode(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The values of `name="..."` in the page's tags. Text in a page has its quotes escaped. */
function attributes(html: string, name: string): string[] {
  return [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((m) => decode(m[1]!));
}

/** The page with the bodies of its scripts gone, which hold the page a second time as data. */
function markup(html: string): string {
  return html.replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/g, '$1');
}

/** Every address of ours that a page names, resolved against the page. */
function addresses(html: string, page: string): URL[] {
  const found = [
    ...attributes(html, 'href'),
    ...attributes(html, 'src'),
    ...attributes(html, 'content').filter((value) => value.startsWith(SITE_URL)),
  ];
  return found
    .filter((value) => URL.canParse(value, SITE_URL + page))
    .map((value) => new URL(value, SITE_URL + page))
    .filter((url) => url.origin === SITE_URL);
}

/**
 * Every page `next build` prerendered. A Markdown copy is built at `/md/<path>`,
 * which `src/proxy.ts` refuses, and is served at `<path>.md`.
 */
function prerendered(): string[] {
  const manifest = join(root, '.next', 'prerender-manifest.json');
  const { routes } = JSON.parse(readFileSync(manifest, 'utf8')) as {
    routes: Record<string, unknown>;
  };
  return Object.keys(routes)
    .filter((route) => !route.startsWith('/_'))
    .map((route) => route.replace(/^\/md(\/.+)$/, '$1.md'));
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

async function inParallel<T>(items: T[], work: (item: T) => Promise<void>): Promise<void> {
  const queue = items.values();
  const worker = async () => {
    for (const item of queue) await work(item);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

async function check(port: number): Promise<string[]> {
  const answers = new Map<string, Promise<Answer>>();
  const ids = new Map<string, Set<string>>();

  /** What an address answers after any redirect of ours. Each is asked for once. */
  const visit = async (path: string, hops = 0): Promise<Answer & { path: string }> => {
    let answer = answers.get(path);
    if (!answer) {
      answer = request(port, path);
      answers.set(path, answer);
    }
    const { status, location, html } = await answer;
    if (status >= 300 && status < 400 && location && hops < 5) {
      const next = new URL(location, SITE_URL + path);
      if (next.origin === SITE_URL) return visit(next.pathname + next.search, hops + 1);
    }
    return { path, status, location, html };
  };

  const findings: string[] = [];
  const links = new Map<string, { url: URL; from: string }>();
  let pages = 0;

  await inParallel(prerendered(), async (page) => {
    const { status, html } = await visit(page);
    if (status !== 200) findings.push(`${page} answered ${status}`);
    if (status !== 200 || html === undefined) return;
    pages++;
    for (const url of addresses(markup(html), page)) {
      if (!links.has(url.href)) links.set(url.href, { url, from: page });
    }
  });

  await inParallel([...links.values()], async ({ url, from }) => {
    const { path, status, html } = await visit(url.pathname + url.search);
    const shown = url.href.slice(SITE_URL.length);
    if (status !== 200) {
      findings.push(`${shown} answered ${status}, linked from ${from}`);
    } else if (url.hash && html !== undefined) {
      let known = ids.get(path);
      if (!known) {
        known = new Set(attributes(markup(html), 'id'));
        ids.set(path, known);
      }
      if (!known.has(decodeURIComponent(url.hash.slice(1)))) {
        findings.push(`${shown} names no id on that page, linked from ${from}`);
      }
    }
  });

  // An empty site has no broken links either.
  if (pages === 0 || links.size === 0) findings.push('found no pages or no links to check');
  console.log(`Checked ${links.size} addresses on ${pages} pages.`);
  return findings.sort();
}

async function main(): Promise<void> {
  const port = await freePort();
  const next = join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
  const server = spawn(process.execPath, [next, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const exited = once(server, 'exit');

  let findings: string[];
  try {
    const deadline = Date.now() + START_TIMEOUT;
    while (!(await request(port, '/robots.txt').catch(() => undefined))) {
      if (server.exitCode !== null) throw new Error('The server exited before it answered');
      if (Date.now() > deadline) throw new Error('The server did not start');
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    findings = await check(port);
  } finally {
    agent.destroy();
    server.kill();
    await exited;
  }

  for (const finding of findings) console.error(finding);
  if (findings.length) {
    console.error(`\n${findings.length} finding(s).`);
    process.exitCode = 1;
  }
}

await main();
