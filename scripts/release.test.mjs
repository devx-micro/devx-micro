// `npm run test:scripts`: the pure parts of scripts/release-prepare.mjs and scripts/release-notes.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { releaseNotes } from './release-notes.mjs';
import {
  draftChangelog,
  parseCommit,
  promoteUnreleased,
} from './release-prepare.mjs';

test('a Conventional Commit is its type, scope and description', () => {
  assert.deepEqual(parseCommit('feat(app-mcp): add a transport'), {
    type: 'feat',
    scope: 'app-mcp',
    description: 'add a transport',
    breaking: false,
  });
  assert.deepEqual(parseCommit('fix: a bug'), {
    type: 'fix',
    scope: undefined,
    description: 'a bug',
    breaking: false,
  });
});

test('a bang or a breaking-change footer makes a commit breaking, whatever its type', () => {
  assert.equal(parseCommit('feat(app-runtime)!: drop it')?.breaking, true);
  assert.equal(
    parseCommit(
      'refactor: tidy',
      'Details.\n\nBREAKING CHANGE: the export is gone',
    )?.breaking,
    true,
  );
  assert.equal(
    parseCommit('refactor: tidy', 'BREAKING-CHANGE: hyphenated')?.breaking,
    true,
  );
  assert.equal(
    parseCommit('fix: x', 'it mentions breaking change in passing')?.breaking,
    false,
  );
});

test('a merge or an unconventional subject is not a commit a release reads', () => {
  assert.equal(
    parseCommit('Merge pull request #1 from devx-micro/x'),
    undefined,
  );
  assert.equal(parseCommit('Update the readme'), undefined);
  assert.equal(parseCommit('feature: not a type'), undefined);
});

test('the draft lists what a user sees, by section, and marks a breaking change', () => {
  const draft = draftChangelog([
    parseCommit('feat(app-cli): a flag'),
    parseCommit('fix(app-runtime): a crash'),
    parseCommit('perf: faster'),
    parseCommit('revert: undo it'),
    parseCommit('refactor(app-runtime)!: rename an export'),
    parseCommit('docs: words'),
    parseCommit('test: a test'),
    parseCommit('chore: tidy'),
  ]);
  assert.equal(
    draft,
    [
      '### Added\n\n- **app-cli**: a flag',
      '### Changed\n\n- faster\n- undo it\n- **Breaking.** **app-runtime**: rename an export',
      '### Fixed\n\n- **app-runtime**: a crash',
    ].join('\n\n'),
  );
});

test('commits that change nothing a user sees draft nothing', () => {
  assert.equal(
    draftChangelog([
      parseCommit('docs: a'),
      parseCommit('ci: b'),
      parseCommit('style: c'),
    ]),
    '',
  );
});

const CHANGELOG = [
  '# Changelog',
  '',
  'Intro.',
  '',
  '## [Unreleased]',
  '',
  '## [0.4.1] - 2026-11-25',
  '',
  'Old.',
  '',
].join('\n');

test('an empty Unreleased takes the draft, and a new empty one stands above', () => {
  const next = promoteUnreleased(
    CHANGELOG,
    '0.4.2',
    '2026-12-10',
    '### Added\n- a thing',
  );
  assert.equal(
    next,
    [
      '# Changelog',
      '',
      'Intro.',
      '',
      '## [Unreleased]',
      '',
      '## [0.4.2] - 2026-12-10',
      '',
      '### Added',
      '- a thing',
      '',
      '## [0.4.1] - 2026-11-25',
      '',
      'Old.',
      '',
    ].join('\n'),
  );
});

test('an Unreleased with entries keeps them, and the draft is not used', () => {
  const written = CHANGELOG.replace(
    '## [Unreleased]\n',
    '## [Unreleased]\n\n### Fixed\n- by hand\n',
  );
  const next = promoteUnreleased(
    written,
    '0.4.2',
    '2026-12-10',
    '### Added\n- drafted',
  );
  assert.match(
    next,
    /## \[0\.4\.2\] - 2026-12-10\n\n### Fixed\n- by hand\n\n## \[0\.4\.1\]/,
  );
  assert.doesNotMatch(next, /drafted/);
});

test('a changelog with no Unreleased section is refused', () => {
  assert.throws(
    () => promoteUnreleased('# Changelog\n', '0.4.2', '2026-12-10'),
    /no "## \[Unreleased\]"/,
  );
});

test("the release notes are the version's section, and a missing or empty one is refused", () => {
  const promoted = promoteUnreleased(
    CHANGELOG,
    '0.4.2',
    '2026-12-10',
    '### Added\n- a thing',
  );
  assert.equal(releaseNotes(promoted, '0.4.2'), '### Added\n- a thing');
  assert.equal(releaseNotes(promoted, '0.4.1'), 'Old.');
  assert.throws(() => releaseNotes(promoted, '9.9.9'), /no "## \[9\.9\.9\]"/);
  assert.throws(
    () =>
      releaseNotes(
        promoteUnreleased(CHANGELOG, '0.4.2', '2026-12-10'),
        '0.4.2',
      ),
    /is empty/,
  );
});
