/**
 * Fetching a git source: a tarball from GitHub, or an archive from `git`.
 *
 * Both end the same way, as the bytes of a tar archive and the full commit they
 * are of, so what follows is the pipeline every other source goes through: the
 * tar reader, the manifest checks, the store. Nothing here writes to the store
 * and nothing in what is fetched is run.
 */

import { CLIError } from '../../util/cli-error.js';
import { escapeControls } from '../../util/escape-controls.js';
import { which } from '../../which.js';
import { DOWNLOAD_MAX, readBody, redactGitUrl, redactUrl, timedFetch } from './download.js';
import { removeScratch } from './remove-scratch.js';
import type { ParsedSource } from './source.js';
import { hideScratch, makeScratch } from './store.js';
import { execFile } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** What a fetch of a git source hands on: a tar archive, and the commit it is of. */
export interface Fetched {
  /** A tar archive of the commit's tree, possibly gzipped. */
  readonly bytes: Buffer;
  /** The commit, as 40 hex digits (64 for a repository that uses SHA-256). */
  readonly commit: string;
}

/** GitHub's API. */
const GITHUB_API = 'https://api.github.com';

/** The one origin a token is sent to: a redirect to anywhere else, codeload included, is followed without it. */
const TOKEN_ORIGIN = 'https://api.github.com';

/** How many redirects one GitHub request follows when it is following them itself. */
const MAX_HOPS = 5;

/** The status codes that redirect, which `fetch` follows by itself unless it is told not to. */
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** The variables a GitHub token is read from, in the order they are tried. */
const TOKEN_VARIABLES = ['GITHUB_TOKEN', 'GH_TOKEN'] as const;

/** A token the caller has, and the name of the variable it came from -- the name is all that is ever shown. */
interface Token {
  readonly name: string;
  readonly value: string;
}

/** How long GitHub has to answer, or to send the tarball. */
const GITHUB_TIMEOUT = 120_000;

/** How long one `git` command may run: a fetch over a slow link is the long one. */
const GIT_TIMEOUT = 180_000;

/** What a full commit hash is, in either of git's two hash sizes. */
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** The directory `git archive` puts the tree under, which the tar reader strips as it does GitHub's `<owner>-<repo>-<sha>`. */
const PREFIX = 'repo';

/** The unbuilt-source sentence a refusal of a git package ends with. */
export const UNBUILT =
  ' This is a git source, installed as it is committed: nothing in it is built or run, so the repository has to commit the files the extension runs.';

/**
 * The token the caller has for GitHub, if any: `GITHUB_TOKEN`, then `GH_TOKEN`.
 *
 * Read when a fetch is made and not before, so a variable set after the process
 * began is seen. An empty or blank value is no token, as for any variable that was
 * only cleared. A value that cannot be a header is refused **by the variable's
 * name** and never by what it holds: a token is the one string this module must
 * not print, and what an engine says about a bad header value can quote it.
 *
 * @param env - Where to look. The process's own by default.
 * @returns The token and the variable it came from, or `undefined` when there is none.
 * @throws A `CLIError` naming a variable whose value is not a token.
 */
function githubToken(env: NodeJS.ProcessEnv = process.env): Token | undefined {
  for (const name of TOKEN_VARIABLES) {
    const value = env[name]?.trim();

    if (!value) {
      continue;
    }

    // visible ASCII and no space, which is what a GitHub token is made of and
    // what a header value may hold without being quoted back at the caller
    if (!/^[!-~]+$/.test(value)) {
      throw new CLIError(
        `${name} is set, but what it holds is not a GitHub token: it has a space, a control character or a character outside ASCII in it. Fix it or unset it.`
      );
    }

    return { name, value };
  }

  return undefined;
}

/**
 * Fetches a GitHub repository as a tarball, with no `git`.
 *
 * Two requests, and the second is made **by the commit the first named**. The
 * commits endpoint with the `sha` media type answers the ref -- a branch, a tag,
 * a short hash, or `HEAD` for the default branch -- with one full commit hash, and
 * the tarball is then asked for by that hash. So the version a record keeps is
 * the commit of the bytes it holds, and a push between the two requests cannot
 * make them two different commits. (A tarball's own pax header carries the commit
 * as well, and `git get-tar-commit-id` reads it; that is one request fewer and
 * rests on GitHub building the archive the way it does today, where this rests
 * on a documented API.)
 *
 * **A token is sent when the caller has one** (`GITHUB_TOKEN`, then `GH_TOKEN`),
 * which is what reads a private repository and what lifts the limit of 60 an hour.
 * It goes in an `Authorization` header to `https://api.github.com` and to nothing
 * else: with a token the redirects are followed here, one at a time, and the
 * header is put on a request only when its origin is that one, so the tarball's
 * redirect to a signed `codeload.github.com` address -- and anything a redirect
 * could name -- gets none. It is never recorded, printed or put in an error: a
 * message names the variable and not what it holds.
 *
 * @param source - The repository, and a ref when one was typed.
 * @returns The tarball and the commit.
 * @throws A `CLIError` for a repository or a ref GitHub does not have, a token it
 *   refuses, a rate limit, or a network that cannot be reached.
 */
export async function fetchGitHub(
  source: Extract<ParsedSource, { kind: 'github' }>
): Promise<Fetched> {
  const token = githubToken();
  const sha = await resolveGitHub(source, token);

  return {
    bytes: await githubGet(
      `${githubBase(source)}/tarball/${sha}`,
      'application/vnd.github+json',
      source,
      token
    ),
    commit: sha,
  };
}

/**
 * The commit GitHub names a source's ref now: the first of the two requests a fetch makes, and
 * the only one an upgrade that is asked what it would do makes (SIG-1057).
 *
 * @param source - The repository, and a ref when one was typed.
 * @param token - The token to send, which is {@link githubToken}'s answer by default.
 * @returns The full commit hash.
 * @throws A `CLIError` for a repository or a ref GitHub does not have, a rate limit, or a
 *   network that cannot be reached.
 */
export async function resolveGitHub(
  source: Extract<ParsedSource, { kind: 'github' }>,
  token: Token | undefined = githubToken()
): Promise<string> {
  const sha = (
    await githubGet(
      `${githubBase(source)}/commits/${(source.ref ?? 'HEAD').split('/').map(encodeURIComponent).join('/')}`,
      'application/vnd.github.sha',
      source,
      token
    )
  )
    .toString('utf-8')
    .trim();

  if (!COMMIT.test(sha)) {
    throw new CLIError(
      `GitHub answered ${escapeControls(source.shown)} with something that is not a commit hash.`
    );
  }

  return sha;
}

function githubBase({ owner, repo }: { owner: string; repo: string }): string {
  return `${GITHUB_API}/repos/${owner}/${repo}`;
}

/**
 * One GitHub request, redirects included, and the token on the ones that may carry it.
 *
 * With no token this is a plain `follow`. With one, each hop is asked for by
 * itself, because what `fetch` does with a header on a redirect is the runtime's
 * rule and a secret should not depend on it: the header is built **per address**,
 * from that address's origin -- and **once a hop has left that origin the token
 * is not put back**, so a chain that goes elsewhere and returns is no way to have
 * an authenticated request steered by a host that is not GitHub. A failure is
 * said of the address that failed, and in no words of the engine's own.
 */
async function githubRequest(
  url: string,
  accept: string,
  token: Token | undefined
): Promise<{
  /** The address that answered, as far as it is known. */
  readonly at: string;
  readonly response: Response;
  readonly sent: Token | undefined;
}> {
  let at = url;
  let carried = token;
  // one deadline for the chain, as `follow` has one signal for it, on a clock
  // that does not move when the machine's does
  const started = performance.now();

  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    if (new URL(at).origin !== TOKEN_ORIGIN) {
      carried = undefined;
    }

    const left = GITHUB_TIMEOUT - (performance.now() - started);

    if (left <= 0) {
      throw new CLIError(
        `GitHub took too long to answer ${escapeControls(redactUrl(url))}: it redirected until its time was up.`
      );
    }

    let response: Response;

    try {
      response = await timedFetch(at, {
        headers: {
          accept,
          ...(carried === undefined ? {} : { authorization: `Bearer ${carried.value}` }),
          'user-agent': 'sigil',
          'x-github-api-version': '2022-11-28',
        },
        redirect: token === undefined ? 'follow' : 'manual',
        timeout: Math.max(1, Math.floor(left)),
      });
    } catch (error) {
      throw unreached(at, error);
    }

    const location = response.headers?.get('location');

    // an empty `Location` is a reference to the same address, as it is to `fetch`
    if (token === undefined || !REDIRECTS.has(response.status) || location == null) {
      // with no token `fetch` followed them, and says where it ended
      return {
        at: token === undefined && response.url ? response.url : at,
        response,
        sent: carried,
      };
    }

    void response.body?.cancel().catch(() => undefined);

    try {
      at = new URL(location, at).href;
    } catch {
      // not echoed: it is whatever the server sent, and may hold a query
      throw new CLIError(
        `GitHub answered ${escapeControls(redactUrl(at))} with a redirect to something that is not an address.`
      );
    }
  }

  throw new CLIError(
    `GitHub redirected ${escapeControls(redactUrl(url))} more than ${MAX_HOPS} times.`
  );
}

/**
 * What a failed GitHub request says: the address that failed, redacted, and a
 * reason from a short closed vocabulary.
 *
 * Not `unreachable()`, which prints an engine's own words and keeps its error as
 * the `cause`. For a request that may carry a token, and that follows redirects to
 * addresses a server chose, what an engine writes about a failure can quote a
 * header, a signed query, or a path, in a spelling no replacement of the one
 * address would find -- and a `cause` is printed by anything that prints an error.
 * So the reason is the error's `code` when it has one (`ENOTFOUND`,
 * `ECONNREFUSED`, `CERT_HAS_EXPIRED`), a timeout when it was one, and otherwise
 * nothing more than that it failed. A `CLIError`, which this module and
 * `timedFetch()` wrote, passes through.
 */
function unreached(url: string, error: unknown): CLIError {
  if (error instanceof CLIError) {
    return error;
  }

  const code =
    (error as { cause?: { code?: unknown } }).cause?.code ?? (error as { code?: unknown }).code;
  const timedOut = (error as { name?: unknown }).name === 'TimeoutError';
  const reason = timedOut
    ? 'it took too long'
    : typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code)
      ? code
      : 'the request failed';

  return new CLIError(
    `Could not reach ${escapeControls(redactUrl(url))} (${reason}). Installing from GitHub needs the network.`
  );
}

/** One GitHub request, and what each way it can fail means for the person who typed the source. */
async function githubGet(
  url: string,
  accept: string,
  source: Extract<ParsedSource, { kind: 'github' }>,
  token: Token | undefined
): Promise<Buffer> {
  // not caught here: `githubRequest()` says which address failed
  const { at, response, sent } = await githubRequest(url, accept, token);

  if (response.ok) {
    try {
      return await readBody(response, DOWNLOAD_MAX, redactUrl(at));
    } catch (error) {
      throw unreached(at, error);
    }
  }

  void response.body?.cancel().catch(() => undefined);

  const { shown, ref } = source;
  const over = `git+https://github.com/${source.owner}/${source.repo}.git${ref ? `#${ref}` : ''}`;
  // whether the request that was answered carried the token, said by name, which
  // is the one thing about a token that is shown: an answer from the address a
  // redirect led to is not the token's
  const withToken = sent ? ` with the token in ${sent.name}` : '';

  // an answer from the address a redirect led to says nothing about the
  // repository, or about the API's limit: it is that address's own
  const fromApi = new URL(at).origin === TOKEN_ORIGIN;

  switch (fromApi ? response.status : 0) {
    case 401:
      if (sent === undefined) {
        throw new CLIError(`GitHub answered 401 for ${escapeControls(shown)}.`);
      }

      throw new CLIError(
        `GitHub did not accept the token in ${sent.name} (401): it is expired, revoked or mistyped. Fix ${sent.name} or unset it, and a public repository installs without one.`
      );

    case 404:
    case 422:
      throw new CLIError(
        `GitHub has no ${ref ? `ref "${escapeControls(ref)}" in ` : ''}${escapeControls(shown.replace(/^github:/, ''))}, or it is private${
          sent
            ? ` and the token in ${sent.name} cannot read it`
            : token
              ? ''
              : ', which this cannot read without a token (set GITHUB_TOKEN)'
        }. ${
          source.bare
            ? `A directory is written ./${escapeControls(shown.replace(/^github:/, ''))}. `
            : ''
        }A private repository can also be installed over git: ${escapeControls(over)}.`
      );

    case 403:
    case 429:
      throw new CLIError(
        sent
          ? `GitHub refused the request${withToken} (${response.status}): the token may not be allowed to read ${escapeControls(shown.replace(/^github:/, ''))}, or its rate limit is used up. Wait, or install over git: ${escapeControls(over)}.`
          : token
            ? `GitHub refused the request (${response.status}). Wait, or install over git: ${escapeControls(over)}.`
            : `GitHub refused the request (${response.status}), most likely its limit of 60 an hour for requests with no token. Set GITHUB_TOKEN, wait, or install over git, which is not limited that way: ${escapeControls(over)}.`
      );

    default:
      throw new CLIError(`GitHub answered ${response.status} for ${escapeControls(shown)}.`);
  }
}

/**
 * Fetches a git repository's tree with `git`, at one commit.
 *
 * Not `git clone`: nothing is checked out, so nothing a repository holds is ever
 * written to the disk as a file or a link, and no working tree is there for a
 * hook or a checkout to act on. (`git archive` still runs the **caller's own**
 * smudge and `eol` configuration over the files it writes, and git does not let
 * that be switched off for it: a machine with `git-lfs` installed globally runs
 * it on a repository that marks files `filter=lfs`. It is the caller's config and
 * not the repository's code, and `core.autocrlf` is set off so that the same
 * commit is the same bytes on Windows, where it is on by default.) An empty
 * repository is made in a scratch directory, the commit is fetched into it
 * with `--depth 1`, and `git archive` writes its tree as a tar -- which is then
 * read by the tar reader every other source goes through, and so refused the same
 * things: a symbolic link, a `..`, a name Windows will not write. `git archive`
 * honours the repository's `export-ignore`, which is the author's own word for
 * what is not part of a release, as GitHub's tarball does.
 *
 * `git` is never allowed to ask a question. `GIT_TERMINAL_PROMPT=0` ends a
 * password prompt on the terminal, and an ssh run with `BatchMode=yes` fails
 * rather than asking for a passphrase or whether to trust a host: a credential
 * helper or an agent that is already set up still answers, which is what a
 * private repository needs. What the caller chose for ssh is left as it is:
 * `GIT_SSH_COMMAND` and `GIT_SSH` in the environment, and `core.sshCommand` in
 * their git configuration -- the usual place to pick a key, which the
 * environment variable this sets for the default would otherwise outrank. A
 * configured command that is `ssh` is run with `-o BatchMode=yes` after it.
 *
 * The archive is read **from `git`'s standard output as it is written**, with the
 * limit on how much of it is kept: the child is stopped the moment it has written
 * one byte more than `limit`, so a repository of any size costs a small multiple of `limit`
 * bytes of memory (the chunks, and the buffer they are joined into) and the time to
 * write them, and not a file of whatever size its tree is.
 *
 * @param source - The address, and a ref when one was typed.
 * @param root - A directory to make a scratch directory in, which is removed.
 * @param limit - The most of the archive to accept, in bytes. {@link DOWNLOAD_MAX}
 *   by default; a parameter so that a test need not write 128 MiB.
 * @returns The archive and the commit it is of.
 * @throws A `CLIError` when `git` is not installed, when it fails, or when the
 *   tree is larger than `limit`.
 */
export async function fetchGit(
  source: Extract<ParsedSource, { kind: 'git' }>,
  root: string,
  limit: number = DOWNLOAD_MAX
): Promise<Fetched> {
  return fetchedGit(source, root, limit);
}

/**
 * The commit a git source's ref names now, and nothing built from it (SIG-1057).
 *
 * The fetch {@link fetchGit} makes, to its `rev-parse` and no further: the scratch repository is
 * made, the commit is fetched into it with `--depth 1` and named, and no archive is written.
 * Asking `git ls-remote` instead would be cheaper and would answer by other rules -- it
 * matches a name by its tail, and a fetch resolves one in a fixed order -- so an upgrade that
 * said "would upgrade" could then do something else. What it costs is the one shallow fetch,
 * into a scratch directory that is removed.
 *
 * @param source - The address, and a ref when one was typed.
 * @param root - A directory to make a scratch directory in, which is removed.
 * @returns The full commit hash.
 * @throws A `CLIError` when `git` is not installed, or when it fails.
 */
export async function resolveGit(
  source: Extract<ParsedSource, { kind: 'git' }>,
  root: string
): Promise<string> {
  return (await fetchedGit(source, root, undefined)).commit;
}

/**
 * The body of {@link fetchGit} and {@link resolveGit}. The overloads say that `bytes` is there
 * when a `limit` was, and with none the archive is not written, so neither caller has to be
 * told so by a cast.
 */
async function fetchedGit(
  source: Extract<ParsedSource, { kind: 'git' }>,
  root: string,
  limit: number
): Promise<Fetched>;
async function fetchedGit(
  source: Extract<ParsedSource, { kind: 'git' }>,
  root: string,
  limit: undefined
): Promise<{ commit: string }>;
async function fetchedGit(
  source: Extract<ParsedSource, { kind: 'git' }>,
  root: string,
  limit: number | undefined
): Promise<{ bytes?: Buffer; commit: string }> {
  const git = await which('git');

  if (git === undefined) {
    throw new CLIError(
      'Installing from a git address needs git, and it is not on your PATH. Install git, or for a repository on GitHub use github:user/repo, which does not need it.'
    );
  }

  const scratch = makeScratch(root);
  const repo = join(scratch, 'repo');
  let env = gitEnvironment();
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(source.url)?.[1]?.toLowerCase() ?? 'ssh';

  // only the transport the address named, so a redirect cannot move the fetch
  // to another one
  const allow = ['-c', 'protocol.allow=never', '-c', `protocol.${scheme}.allow=always`];

  const run = async (args: readonly string[], cwd: string, what: string): Promise<string> =>
    (await runGit(git, args, { cwd, env, source, what })).toString('utf-8');

  try {
    mkdirSync(repo);
    await run(['init', '--quiet'], repo, 'init');

    // read here and not before: it is the scratch repository's own view of the
    // configuration, which is the one the fetch is run in
    env = gitEnvironment(
      await run(['config', '--get', 'core.sshCommand'], repo, 'config').catch(() => '')
    );
    await run(
      [
        ...allow,
        'fetch',
        '--quiet',
        '--depth=1',
        '--no-tags',
        '--no-recurse-submodules',
        '--',
        source.url,
        source.ref ?? 'HEAD',
      ],
      repo,
      'fetch'
    );

    const commit = (
      await run(['rev-parse', '--verify', '--quiet', 'FETCH_HEAD^{commit}'], repo, 'rev-parse')
    ).trim();

    if (!COMMIT.test(commit)) {
      throw new CLIError(`git did not name a commit for ${escapeControls(source.shown)}.`);
    }

    if (limit === undefined) {
      return { commit };
    }

    // under a directory of its own, as GitHub's tarball is, so a repository whose
    // only top-level entry is a directory is read the same way by both halves
    const bytes = await runGit(
      git,
      ['-c', 'core.autocrlf=false', 'archive', '--format=tar', `--prefix=${PREFIX}/`, commit],
      { cwd: repo, env, limit, source, what: 'archive' }
    );

    return { bytes, commit };
  } catch (error) {
    // what git prints can quote the repository it was run in, which is the scratch one
    throw hideScratch(hideScratch(error, repo, 'the repository'), scratch, 'the repository');
  } finally {
    // a directory that will not go never fails the fetch, and is the sweep's (SIG-1124)
    rmSync(scratch, { force: true, maxRetries: 5, recursive: true, retryDelay: 100 });
  }
}

/**
 * The environment `git` runs in: the caller's, minus what points it at another repository, plus no questions.
 *
 * @param sshCommand - `core.sshCommand` as git reads it, when the caller has one.
 *   `GIT_SSH_COMMAND` outranks that key, so setting the batch-mode default
 *   without it would replace the command the caller chose.
 */
export function gitEnvironment(sshCommand = ''): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };

  // a program run from a git hook inherits these, and `git init` would then
  // initialize that repository instead of the scratch one
  for (const key of Object.keys(env)) {
    if (
      /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX|SHALLOW_FILE|GRAFT_FILE|CONFIG_PARAMETERS)$/i.test(
        key
      )
    ) {
      delete env[key];
    }
  }

  // whatever case the caller's own were in: on Windows a second spelling of one
  // name is passed on beside the first, and the first is what is read
  for (const key of Object.keys(env)) {
    if (/^(?:GIT_TERMINAL_PROMPT|GCM_INTERACTIVE)$/i.test(key)) {
      delete env[key];
    }
  }

  env.GIT_TERMINAL_PROMPT = '0';
  env.GCM_INTERACTIVE = 'never';

  // by name without regard to case, which is how Windows reads an environment
  // that was copied into an object whose keys no longer are
  const chosen = Object.keys(env).some((key) => /^GIT_SSH(?:_COMMAND)?$/i.test(key) && env[key]);

  if (!chosen) {
    env.GIT_SSH_COMMAND = batchSsh(sshCommand.trim());
  }

  return env;
}

/**
 * A configured ssh command, made to fail rather than ask.
 *
 * `-o BatchMode=yes` is put on the end, where git's own arguments follow, when
 * the command is `ssh` and ends in nothing a shell would read differently: a
 * `;`, `&`, `|`, a `#` or a line break would take the option for another command
 * or a comment, and a wrapper that is not `ssh` may not take `-o` at all. Any
 * other command is handed back exactly as written -- it is the caller's chosen
 * transport -- and an empty one is the plain default.
 */
function batchSsh(command: string): string {
  if (command === '') {
    return 'ssh -o BatchMode=yes';
  }

  const program = /^(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(command);
  const name = (program?.[1] ?? program?.[2] ?? program?.[3] ?? '').split(/[\\/]/).pop() ?? '';

  return /^ssh(?:\.exe)?$/i.test(name) && !/[\r\n;&|#]|\\$/.test(command)
    ? `${command} -o BatchMode=yes`
    : command;
}

/** `decodeURIComponent()`, or the text as it was when it is not valid. */
function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Runs one `git` command, with no shell, and says what failed in a `CLIError`.
 *
 * What it writes to standard output is handed back as bytes, and `limit` is how
 * many it may be: `execFile()` counts them as they arrive and kills the child at
 * the first one over, which is what stops `git archive` rather than noticing
 * afterwards. `what` of `archive` is the one whose output is data, so it is the
 * one that has a limit worth saying; everything else is a line or two.
 */
function runGit(
  git: string,
  args: readonly string[],
  context: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly limit?: number;
    readonly source: Extract<ParsedSource, { kind: 'git' }>;
    readonly what: string;
  }
): Promise<Buffer> {
  const { cwd, env, limit = 1024 * 1024, source, what } = context;
  const question = source.url.indexOf('?');
  const query = question === -1 ? '' : source.url.slice(question);

  // what git says quotes the address it was given, and not always as it was
  // given: a `file:` URL comes back as a path. So the query is taken out of
  // whatever git printed as well as the address being put back as it is shown
  const decoded = query.length > 1 ? safeDecode(query) : '';
  // by name without regard to case, as the environment is read on Windows, and
  // only a value long enough to be one: a one-letter value would mangle every word
  const tokens = Object.keys(env)
    .filter((key) => /^(?:GITHUB|GH)_TOKEN$/i.test(key))
    .map((key) => env[key]?.trim() ?? '')
    .filter((value) => value.length >= 8);
  const scrub = (text: string): string => {
    let shown = text.split(source.url).join(source.shown);

    for (const spelling of [query, decoded]) {
      shown = spelling.length > 1 ? shown.split(spelling).join('?…') : shown;
    }

    // git also prints addresses it was **sent** to -- where a redirect ended --
    // and those are not the one that was typed
    shown = shown.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, (url) => redactGitUrl(url));

    // a credential helper that fails may say what it was given
    for (const token of tokens) {
      shown = shown.split(token).join('…');
    }

    return shown;
  };

  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof execFile>;

    try {
      child = execFile(
        git,
        [...args],
        {
          cwd,
          encoding: 'buffer',
          env,
          maxBuffer: limit,
          timeout: GIT_TIMEOUT,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          if (!error) {
            resolve(stdout);

            return;
          }

          // the limit is the one thing about this failure that is not git's to say
          if (
            what === 'archive' &&
            (error as { code?: unknown }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' &&
            // the same code is raised for standard error, which is not the tree
            /stdout/.test(error.message)
          ) {
            reject(
              new CLIError(
                `Refusing ${escapeControls(source.shown)}: its tree is larger than ${Math.round(limit / (1024 * 1024))} MiB, which is more than an extension is.`
              )
            );

            return;
          }

          const said = scrub(String(stderr))
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(-6)
            .map((line) => escapeControls(line.length > 500 ? `${line.slice(0, 500)}…` : line))
            .join(' | ');
          // a `git.cmd` shim, which Windows refuses to run without a shell, can
          // arrive here as well as be thrown
          if ((error as { code?: unknown }).code === 'EINVAL') {
            reject(notAProgram(git));

            return;
          }

          const timedOut = (error as { killed?: boolean }).killed === true;
          const refHint =
            what === 'fetch' && source.ref !== undefined
              ? ` Is "${escapeControls(source.ref)}" a branch, a tag or a full commit hash the repository has? A short hash cannot be fetched.`
              : '';
          // `url.<base>.insteadOf` in the caller's config rewrites an address to
          // another transport, which the one this allows is not
          const rewritten = /transport '[^']*' not allowed/.test(String(stderr))
            ? ' A url.<base>.insteadOf in your git configuration may be rewriting this address to another transport: install from the address it becomes.'
            : '';

          reject(
            new CLIError(
              `git ${what} failed for ${escapeControls(source.shown)}${timedOut ? ' (it took too long)' : ''}: ${said || escapeControls(scrub(error.message))}.${refHint}${rewritten}`
            )
          );
        }
      );
    } catch (error) {
      reject(error instanceof CLIError ? error : notAProgram(git));

      return;
    }

    // nothing is typed to git: a helper that reads stdin gets the end of it
    child.stdin?.end();
  });
}

/** What a `git` that is a script and not a program says: Windows will not run one without a shell, and none is used. */
function notAProgram(git: string): CLIError {
  return new CLIError(
    `Could not run git: "${escapeControls(git)}" is a script rather than a program, which is not run without a shell. Put a git.exe ahead of it on your PATH.`
  );
}
