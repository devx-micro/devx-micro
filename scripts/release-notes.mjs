// Print one version's section of CHANGELOG.md, for its GitHub Release: `node scripts/release-notes.mjs 0.5.0`.
//
// The changelog is written by hand (Keep a Changelog), and `scripts/release-prepare.mjs` renames `## [Unreleased]` to
// `## [0.5.0] - YYYY-MM-DD` in the release pull request. If there is no section for the version, or it is empty, this fails,
// so a release cannot go out with no notes.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The body of `version`'s section of `changelog`, or an error that says why there is none. */
export function releaseNotes(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (start === -1)
    throw new Error(`CHANGELOG.md has no "## [${version}]" section.`);
  const end = lines.findIndex(
    (line, index) => index > start && /^## \[/.test(line),
  );
  const body = lines
    .slice(start + 1, end === -1 ? undefined : end)
    .join('\n')
    .trim();
  if (body === '')
    throw new Error(`CHANGELOG.md's "## [${version}]" section is empty.`);
  return body;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = process.argv[2]?.replace(/^v/, '');
  if (!version) {
    console.error('usage: node scripts/release-notes.mjs <version>');
    process.exit(2);
  }
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  try {
    console.log(
      releaseNotes(
        readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8'),
        version,
      ),
    );
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
