import{t as e}from"./debug-2103cbb3.mjs";import{n as t}from"./mkdir-owner-sync-35928986.mjs";import{c as n,o,s as i,t as a}from"./checker-c7d0a0af.mjs";import{n as r,t as s}from"./host-ea20e329.mjs";import{closeSync as c,constants as l,fstatSync as u,openSync as d,readSync as f,renameSync as p,unlinkSync as m,writeFileSync as h}from"node:fs";import{basename as g,dirname as _,join as v}from"node:path";function y(e,t,n=Date.now()){return typeof e==`number`&&e<=n+6e4&&e+t>=n}const b=[`-`],x=[10,20,40,80,160];function S(e,t){for(let n=0;;n++)try{p(e,t);return}catch(e){let t=x[n],o=e.code??``;if(t===void 0||process.platform!==`win32`||![`EACCES`,`EBUSY`,`EPERM`].includes(o))throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,t)}}function C(e,t,n=!1){let o=n&&process.getuid?.()===0,i=o?`.`:_(e),{randomBytes:a}=process.getBuiltinModule(`node:crypto`),r=v(i,`.${a(8).toString(`hex`)}.tmp`),s=v(i,g(e)),c=JSON.stringify({ts:Date.now(),body:t});if(Buffer.byteLength(c)>16778240)throw Error(`Update check cache exceeded 16778240 bytes`);o&&process.chdir(_(e));try{h(r,c,{flag:`wx`}),S(r,s)}catch(e){try{m(r)}catch{}throw e}}const{log:w}=e(`sigil:updates`);async function T(e){if(!e||typeof e!=`object`)throw TypeError(`Update check options must be an object`);let{cacheDir:i,checkInterval:c=864e5,distTag:l=`latest`,force:u=!1,linger:d=!1,packageName:f,packageVersion:p,timeout:m=5e3,wait:h=!1}=e;if(!f||typeof f!=`string`)throw TypeError(`Update check package name must be a non-empty string`);if(!p||typeof p!=`string`)throw TypeError(`Update check package version must be a non-empty string`);if(!l||typeof l!=`string`)throw TypeError(`Update check dist tag must be a non-empty string`);let g=await r(),b=function(e,t,n){if(e.checker)return a(e.checker);let i=s();if(i&&`checker`in i)return i.checker?a(i.checker):void 0;if(!t)return o({distTag:n,packageName:e.packageName,registryURL:e.registryURL})}(e,g,l);if(!b)return w(g?`Compiled app with no update checker declared; skipping the check`:`Update check disabled`),{current:p,latest:void 0};let x=i?v(i,n(f,l)):void 0,S;x&&(w(`Cache file: ${x}`),S=E(x));let C=y(S?.ts,c)&&D(S,b)!==void 0;(u||!C)&&(x&&t(_(x)),S=g?await k({cache:S,cacheFile:x,checker:b,linger:d,timeout:m,wait:h}):await O({cache:S,cacheFile:x,checker:b,timeout:m,wait:h}));let T=D(S,b);return w(`Current=${p} Latest=${T} (${b.type})`),{current:p,latest:T}}function E(e){try{let t=d(e,l.O_RDONLY|(l.O_NONBLOCK??0));try{if(!u(t).isFile())return;let e=Buffer.allocUnsafe(65536),n=[],o=0,i;for(;(i=f(t,e,0,e.length,null))>0;){if((o+=i)>16778240)return;n.push(Buffer.from(e.subarray(0,i)))}return JSON.parse(Buffer.concat(n).toString(`utf8`))}finally{c(t)}}catch{}}function D(e,t){return e?.body===void 0?void 0:i(e.body,t)}async function O(e){let{cacheFile:t,checker:n,timeout:o,wait:i}=e,{cache:a}=e,{NODE_OPTIONS:r,...s}=process.env,c={...s,CACHE_FILE:t,CHECK_HEADERS:JSON.stringify(n.headers??{}),CHECK_URL:n.url,REQUEST_TIMEOUT:String(o)};w(`Spawning update worker (${n.type})...`);let{spawn:l}=process.getBuiltinModule(`node:child_process`),u=l(process.execPath,[...b],{env:c,stdio:[`pipe`,`pipe`,`pipe`]});for(let e of[u.stdin,u.stdout,u.stderr])e.on(`error`,e=>w(`Update worker pipe failed: ${e.message}`));u.stdin.write(`// The fetch, in the one place both paths reach it.
//
// This module is used two ways and that is deliberate. \`check()\` **imports**
// it when the app is a single-file executable, because such an app has no
// separate runtime to spawn -- \`process.execPath\` is the app's own binary, so
// the ordinary path would re-execute the CLI. And \`workerSource()\` reads this
// file as **text** and pipes it into \`node -\` on every other path, which is
// what keeps the default check in a process that outlives the CLI.
//
// Being both is what stops there being two fetchers that come to disagree.
// It costs two rules, and neither is this module's invention:
//
// - It imports \`node:\` builtins and **types** and nothing else. A piped script
//   cannot resolve a relative import, so a value import of a sibling would
//   work in process and fail the moment it was spawned. An \`import type\` is
//   the exception, because it erases -- verified piped on both runtimes.
// - It is TypeScript piped into a runtime that strips types on its way in.
//   Every runtime this package supports does -- \`engines\` says node >=22.19.0
//   and stripping has been on by default since 22.18, and \`bun -\` reads it
//   natively -- which is the same guarantee that lets a command module be a
//   \`.ts\`. Verified on both for \`import type\`, top-level \`await\` and an
//   appended call.
//
// Nothing in here decides anything. Which URL, which headers and where the
// version sits in the answer are all the parent's, and the response is cached
// **verbatim**: what a worker works out for itself is what nothing else can
// check, and this one is now left with no judgement to make.

import { renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * What the runtime is told, which is nothing but "read a module from stdin".
 *
 * \`['--input-type', 'module']\` is a spelling only node accepts: bun reads the
 * space-separated form as a script path and fails with
 * \`Script not found "module"\`, and \`bun --input-type=module\` with a script on
 * stdin prints its usage text instead -- so the default update check could not
 * run at all on one of the two runtimes this framework packages apps with. A
 * bare \`-\` reads a module from stdin on both, with imports, env, top-level
 * \`await\` and the inherited \`cwd\` all intact, measured on node 26.10 and bun
 * 1.4.4.
 *
 * It is a constant so that the test asserting the spelling and the call using
 * it cannot come apart, which a test grepping the source for a flag could not
 * promise -- the first one matched the comment explaining the flag.
 *
 * It lives here rather than beside \`workerSource()\` because it is half of
 * the protocol between the parent and this file, and because that module is
 * replaced whole by the build and can hold nothing but the text.
 */
export const WORKER_ARGV: readonly string[] = ['-'];

/**
 * The call appended to the source to make a module that exports into a script
 * that runs. The in-process path imports the same file, which is what stops
 * there being two fetchers; piped, this line is the whole of the entry point.
 */
export const WORKER_ENTRY = '\\nawait main(process.env);\\n';

/** What a cache file holds. */
export interface UpdateCache {
  /** The response, exactly as it came back. */
  body?: unknown;
  /** When it came back. */
  ts?: number;
}

/**
 * The most a response body may be, in bytes, before the fetch gives up on it.
 *
 * An npm dist-tags answer is a few hundred bytes and a GitHub release a few
 * hundred kilobytes with every asset listed, so this is generous for any
 * document a checker should be pointed at -- an abbreviated packument for a
 * package with thousands of versions still fits -- and it is a bound. Without
 * one, a registry that answers with an endless body grew a string until the
 * runtime ran out of memory, in a process nobody is watching.
 */
export const MAX_BODY_BYTES: number = 16 * 1024 * 1024;

/**
 * The most a cache file may hold, in bytes: the largest body and the stamp
 * around it. The writer refuses to write more and the parent to read more, so
 * no cache is written that would be fetched again on every run for its size.
 */
export const MAX_CACHE_BYTES: number = MAX_BODY_BYTES + 1024;

/** What \`fetchJSON()\` is given. */
export interface FetchJSONOptions {
  /** Request headers. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Inactivity timeout in milliseconds; \`0\` opts out. */
  readonly timeout: number;
  /**
   * Whether to let the process exit with the request still in flight.
   *
   * The in-process path's default. Spawned, the worker **is** the process and
   * unreffing its own socket would end the check it exists to perform.
   */
  readonly unref?: boolean;
  /** The URL to GET. */
  readonly url: string;
}

/**
 * GETs a URL and parses the answer as JSON.
 *
 * @param opts - The request.
 * @returns The parsed body.
 * @throws If the request fails, times out, answers more than \`MAX_BODY_BYTES\`,
 * answers a status of 300 or above, or the answer is not JSON.
 */
export function fetchJSON(opts: FetchJSONOptions): Promise<unknown> {
  const { headers = {}, timeout, unref, url } = opts;

  // asked for rather than imported, so the parent can import this module
  // without loading tls; src/updates/AGENTS.md has the measurement. SIG-328
  const https = process.getBuiltinModule('node:https');

  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers }, (res) => {
      // kept as bytes and decoded once at the end, because a chunk boundary can
      // fall inside a multi-byte character and decoding each chunk on its own
      // would turn both halves into replacement characters
      const chunks: Buffer[] = [];
      let size = 0;
      let over = false;
      // a connection that drops part way through a body is the other way a
      // fetch never ends, and the timeout below does not cover it: the socket
      // is gone, so the inactivity timer went with it, while \`end\` never comes
      // because the response did not finish. Without this listener nothing
      // settles the promise and the worker waits forever -- measured, and it
      // is not an uncaught exception, which is why it reads as the process
      // simply never exiting
      res.on('error', reject);
      res.on('data', (chunk: Buffer) => {
        if (over) {
          return;
        }
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          // rejected before the request is destroyed, so the reason is this
          // rather than whatever the torn-down socket reports after it
          over = true;
          chunks.length = 0;
          reject(new Error(\`Update check response exceeded \${MAX_BODY_BYTES} bytes\`));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (over) {
          return;
        }
        try {
          // a redirect is a failure too, and is not followed: see src/updates/AGENTS.md
          if (res.statusCode && res.statusCode >= 300) {
            throw new Error(\`Update check failed \${res.statusCode} \${res.statusMessage}\`);
          }
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (err) {
          reject(err);
        }
      });
    });

    // the socket is the handle that holds the event loop open, so this is what
    // makes an in-process check cost the run nothing -- and it is why the
    // in-process path can be best-effort at all. \`fetch()\` has no handle to
    // reach, which is the whole reason this is \`node:https\`
    if (unref) {
      req.on('socket', (socket) => socket.unref());
    }

    // \`https.get()\` has no timeout of its own, so a registry that accepts the
    // connection and then says nothing leaves this running forever -- and on
    // the default fire-and-forget path the parent has unreffed its own timer,
    // so nothing else is coming to end it. An inactivity timeout is the one
    // that covers a stall partway through a response as well as a first byte
    // that never arrives; destroying the request surfaces as the \`error\`
    // below. A timeout of \`0\` is the caller opting out, the same way the
    // parent skips its own timer
    if (timeout) {
      req.setTimeout(timeout, () => {
        req.destroy(new Error(\`Update check timed out after \${timeout}ms\`));
      });
    }

    req.on('error', reject);
    req.end();
  });
}

/**
 * Waits before each retry of a rename Windows refused, in milliseconds: it does
 * so while another process has the target open, or is renaming over it too.
 * \`renameWithRetrySync()\` in \`config/atomic.ts\` is out of a piped script's reach.
 */
const RENAME_BACKOFF_MS: readonly number[] = [10, 20, 40, 80, 160];

function replace(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (err) {
      const wait = RENAME_BACKOFF_MS[attempt];
      const code = (err as { code?: string }).code ?? '';
      if (
        wait === undefined ||
        process.platform !== 'win32' ||
        !['EACCES', 'EBUSY', 'EPERM'].includes(code)
      ) {
        throw err;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
    }
  }
}

/**
 * Writes a response into the cache file.
 *
 * A new file is written beside it and renamed over it, so a link planted at the
 * cache's name is replaced and never written through: root running an app over
 * somebody else's cache directory is who that matters to (SIG-1416). Nothing of
 * the old file is carried over, neither its contents nor its mode nor its
 * owner. Each would be read by a path its directory's owner can swap before the
 * write, and root would then hand them a file they can write wherever they
 * pointed the directory. The same swap between two of the write's own lookups
 * would move their file there, so root in a process of the write's own enters
 * the directory first and names both files from inside it: node has no
 * \`openat\`. In the app's process the working directory is the app's, and that
 * swap is not closed.
 *
 * The directory is the caller's to create: a spawned worker cannot resolve a
 * relative import, so \`mkdirOwnerSync()\` is out of its reach and \`check()\`
 * makes the directory before it spawns.
 *
 * @param cacheFile - Where the cache lives.
 * @param body - The response, as it came back.
 * @param ownsProcess - Whether this process does nothing but the write, so its
 * working directory may be moved, and is left there. Only the spawned worker.
 * @throws If the cache would be over \`MAX_CACHE_BYTES\`, which a body within
 * \`MAX_BODY_BYTES\` can be once written out again (\`1e20\` comes back as 21
 * digits).
 */
export function cacheResponse(cacheFile: string, body: unknown, ownsProcess = false): void {
  const enter = ownsProcess && process.getuid?.() === 0;
  const dir = enter ? '.' : dirname(cacheFile);

  // random and opened \`wx\`, so nothing can be waiting at the name, and not built
  // from the cache's own name, which may be as long as a name can be
  const { randomBytes } = process.getBuiltinModule('node:crypto');
  const temp = join(dir, \`.\${randomBytes(8).toString('hex')}.tmp\`);
  const target = join(dir, basename(cacheFile));
  const cache: UpdateCache = { ts: Date.now(), body };
  const text = JSON.stringify(cache);
  if (Buffer.byteLength(text) > MAX_CACHE_BYTES) {
    throw new Error(\`Update check cache exceeded \${MAX_CACHE_BYTES} bytes\`);
  }

  if (enter) {
    process.chdir(dirname(cacheFile));
  }
  try {
    writeFileSync(temp, text, { flag: 'wx' });
    replace(temp, target);
  } catch (err) {
    try {
      unlinkSync(temp);
    } catch {}
    throw err;
  }
}

/**
 * Reads the timeout out of the environment.
 *
 * @param raw - What the variable held.
 * @returns The timeout in milliseconds.
 * @throws If it is there and is not a number.
 */
export function readTimeout(raw: string | undefined): number {
  // an empty variable is read as unset, the way the parser reads one -- but
  // whitespace is not empty, and \`Number(' ')\` is \`0\`, which is the one value
  // that means "no timeout at all". A variable nobody meant to set must not be
  // the way the timeout gets switched off
  if (!raw) {
    return 5000;
  }
  const timeout = raw.trim() ? Number(raw) : NaN;
  if (!Number.isFinite(timeout) || timeout < 0) {
    throw new Error(\`Invalid REQUEST_TIMEOUT: "\${raw}"\`);
  }
  return timeout;
}

/**
 * What the spawned worker runs.
 *
 * \`check()\` appends a call to this after the source it pipes, which is why
 * this file has exports at all: imported, nothing runs; piped, the appended
 * line is the whole of the entry point.
 *
 * @param env - The environment the parent built.
 */
export async function main(env: Record<string, string | undefined>): Promise<void> {
  try {
    const { CACHE_FILE: cacheFile, CHECK_HEADERS: rawHeaders, CHECK_URL: url } = env;

    if (!url) {
      throw new Error('CHECK_URL is not set');
    }

    if (!url.startsWith('https:')) {
      throw new Error('CHECK_URL must use https');
    }

    const body = await fetchJSON({
      headers: rawHeaders ? (JSON.parse(rawHeaders) as Record<string, string>) : {},
      timeout: readTimeout(env.REQUEST_TIMEOUT),
      url,
    });

    if (cacheFile) {
      cacheResponse(cacheFile, body, true);
    }

    process.stdout.write(JSON.stringify(body));
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

await main(process.env);
`),u.stdin.end();let d=``;u.stdout.on(`data`,e=>{d+=e.toString()});let f=``;u.stderr.on(`data`,e=>{f+=e.toString()});let p=new Promise((e,t)=>{let n;o&&(n=setTimeout(()=>{u.kill(),t(/* @__PURE__ */ Error(`Update worker timed out`))},o),i||n.unref()),u.on(`error`,e=>{clearTimeout(n),t(e)}),u.on(`close`,o=>{clearTimeout(n),o?t(/* @__PURE__ */ Error(`Update worker error (code ${o})
${f.trim()}`)):e()})});if(i)return await p,w(`Update worker finished successfully`),a=t?E(t)??a:{body:JSON.parse(d),ts:Date.now()};p.catch(e=>w(`Update worker failed: ${e.message}`)),u.unref();for(let e of[u.stdin,u.stdout,u.stderr])e.unref?.();return a}async function k(e){let{cacheFile:t,checker:n,linger:o,timeout:i,wait:a}=e;w(`Checking in process (${n.type})...`);let r=function(e){let{headers:t={},timeout:n,unref:o,url:i}=e,a=process.getBuiltinModule(`node:https`);return new Promise((e,r)=>{let s=a.get(i,{headers:t},t=>{let n=[],o=0,i=!1;t.on(`error`,r),t.on(`data`,e=>{i||((o+=e.length)>16777216?(i=!0,n.length=0,r(/* @__PURE__ */ Error(`Update check response exceeded 16777216 bytes`)),s.destroy()):n.push(e))}),t.on(`end`,()=>{if(!i)try{if(t.statusCode&&t.statusCode>=300)throw Error(`Update check failed ${t.statusCode} ${t.statusMessage}`);e(JSON.parse(Buffer.concat(n).toString(`utf8`)))}catch(e){r(e)}})});o&&s.on(`socket`,e=>e.unref()),n&&s.setTimeout(n,()=>{s.destroy(/* @__PURE__ */ Error(`Update check timed out after ${n}ms`))}),s.on(`error`,r),s.end()})}({headers:n.headers,timeout:i,unref:!a&&!o,url:n.url}).then(e=>(t&&C(t,e),e));return a?{body:await r,ts:Date.now()}:(r.catch(e=>w(`Update check failed: ${e.message}`)),e.cache)}export{y as n,T as t};