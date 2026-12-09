// Prepare the next release from the Conventional Commits since the last one: `npm run release:prepare`.
//
// Nx release decides the version (nx.json: `feat` is a minor, `fix` and `perf` a patch, `!` or a breaking-change footer a major,
// and `docs`, `test`, `chore`, `ci`, `build`, `refactor` and `style` change nothing that ships, so they release nothing). While
// the version is below 1.0.0, Nx moves each bump down one place, as Semantic Versioning allows for 0.x: a breaking change is a
// minor and a `feat` a patch. Nx sets the version in every package, the `@devx-micro/*` pins between them and the lockfile, and
// commits `chore(release): v<version>`. This script then, in a second commit, turns `## [Unreleased]` in CHANGELOG.md into
// `## [<version>] - <date>` with a new empty one above it. The changelog is written by hand (Keep a Changelog), so an
// `[Unreleased]` that has entries is kept as it is; an empty one is drafted from the commits, for the release pull request to be
// edited.
//
// It never tags and never publishes: the release pull request is merged by a maintainer, `release-tag.yml` tags it, and
// `release.yml` waits for approval in the `npm` environment. docs/releasing.md has the whole of it.
//
//   node scripts/release-prepare.mjs           run it: the exit is 0 either way, and `released=true|false` goes to $GITHUB_OUTPUT
//   node scripts/release-prepare.mjs --draft   print the changelog draft for the commits since the last release, and stop
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** The package whose version is the release's: every package has the same one. */
export const VERSION_SOURCE = 'libs/app-runtime/package.json';

const TYPES = 'feat|fix|perf|revert|refactor|docs|test|build|ci|chore|style';
const SUBJECT = new RegExp(`^(${TYPES})(?:\\(([^()]+)\\))?(!)?: (.+)$`);

/** A commit's subject and body as a release sees it, or `undefined` for one that is not a Conventional Commit (a merge, say). */
export function parseCommit(subject, body = '') {
  const match = SUBJECT.exec(subject.trim());
  if (match === null) return undefined;
  const [, type, scope, bang, description] = match;
  const breaking = bang === '!' || /^BREAKING[ -]CHANGE: /m.test(body);
  return { type, scope, description, breaking };
}

/** The changelog section a commit belongs in, or `undefined` for one that changes nothing a user sees. */
const sectionOf = (commit) => {
  if (commit.breaking) return 'Changed';
  if (commit.type === 'feat') return 'Added';
  if (commit.type === 'fix') return 'Fixed';
  if (commit.type === 'perf' || commit.type === 'revert') return 'Changed';
  return undefined;
};

/** A draft `Added`, `Changed` and `Fixed` list for commits, a breaking one marked **Breaking**. Empty when nothing is user-facing. */
export function draftChangelog(commits) {
  const sections = new Map([
    ['Added', []],
    ['Changed', []],
    ['Fixed', []],
  ]);
  for (const commit of commits) {
    const section = sectionOf(commit);
    if (section === undefined) continue;
    const where = commit.scope === undefined ? '' : `**${commit.scope}**: `;
    const text = `${commit.breaking ? '**Breaking.** ' : ''}${where}${commit.description}`;
    sections.get(section).push(`- ${text}`);
  }
  return [...sections]
    .filter(([, lines]) => lines.length > 0)
    .map(([title, lines]) => `### ${title}\n\n${lines.join('\n')}`)
    .join('\n\n');
}

/**
 * `## [Unreleased]` renamed to the version and date, with a new empty one above it. An `[Unreleased]` with no entries takes
 * `whenEmpty` as its body, or stays empty when that is `undefined`.
 */
export function promoteUnreleased(changelog, version, date, whenEmpty) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith('## [Unreleased]'));
  if (start === -1)
    throw new Error('The changelog has no "## [Unreleased]" section.');
  const end = lines.findIndex(
    (line, index) => index > start && /^## \[/.test(line),
  );
  const stop = end === -1 ? lines.length : end;
  const body = lines
    .slice(start + 1, stop)
    .join('\n')
    .trim();
  const kept = body === '' && whenEmpty !== undefined ? whenEmpty : body;
  const next = [
    ...lines.slice(0, start),
    '## [Unreleased]',
    '',
    `## [${version}] - ${date}`,
    '',
  ];
  if (kept !== '') next.push(...kept.split('\n'), '');
  next.push(...lines.slice(stop));
  return next
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n*$/, '\n');
}

const git = (...args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();

/** The Conventional Commits between `tag` and `until`, oldest first, merge commits and unconventional ones left out. */
export function commitsSince(tag, until = 'HEAD') {
  const log = git(
    'log',
    '--reverse',
    '--format=%s%x1f%b%x1e',
    `${tag}..${until}`,
  );
  return log
    .split('\x1e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [subject, body] = entry.split('\x1f');
      return parseCommit(subject ?? '', body ?? '');
    })
    .filter((commit) => commit !== undefined);
}

const lastTag = () =>
  git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const write = (path, text) => writeFileSync(resolve(ROOT, path), text);

function main() {
  const tag = lastTag();
  if (process.argv.includes('--draft')) {
    console.log(
      draftChangelog(commitsSince(tag)) || `Nothing user-facing since ${tag}.`,
    );
    return;
  }
  const output = (released) =>
    process.env.GITHUB_OUTPUT &&
    appendFileSync(process.env.GITHUB_OUTPUT, `released=${released}\n`);

  const before = git('rev-parse', 'HEAD');
  execFileSync('npm', ['exec', 'nx', '--', 'release', 'version'], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (git('rev-parse', 'HEAD') === before) {
    console.log(`Nothing to release since ${tag}.`);
    output(false);
    return;
  }

  const version = JSON.parse(read(VERSION_SOURCE)).version;
  const date = new Date().toISOString().slice(0, 10);
  // The commits are read up to the release commit Nx has just made, which holds only version numbers.
  const drafted = draftChangelog(commitsSince(tag, 'HEAD~1'));
  write(
    'CHANGELOG.md',
    promoteUnreleased(
      read('CHANGELOG.md'),
      version,
      date,
      drafted === '' ? undefined : drafted,
    ),
  );

  git('add', 'CHANGELOG.md');
  git('commit', '-m', `chore(release): set the changelog to ${version}`);
  console.log(`Prepared ${version}.`);
  output(true);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
