# Releasing

How the `@devx-micro/*` packages are versioned, tagged and published to npm. Every package under `libs/` is released
together, at one version. The tool is **Nx release** (`nx release`): its config is the `release` block in `nx.json`.
The changelog stays hand-written ([CHANGELOG.md](../CHANGELOG.md), Keep a Changelog), so Nx's changelog generation is
off.

## How the version is chosen

From the commits since the last `v*` tag. Pull requests are merged with a merge commit, so every commit is read as it
was written, and the biggest change decides:

| Commit                                                      | Release                  | Changelog                    |
| ----------------------------------------------------------- | ------------------------ | ---------------------------- |
| a `!` after the type, or a `BREAKING CHANGE:` footer        | major (minor before 1.0) | Changed, marked **Breaking** |
| `feat`                                                      | minor (patch before 1.0) | Added                        |
| `fix`, `perf`                                               | patch                    | Fixed, Changed               |
| `revert`                                                    | patch                    | Changed                      |
| `docs`, `test`, `chore`, `ci`, `build`, `refactor`, `style` | no release               | not listed                   |

Before 1.0, Nx moves each bump down one place, as Semantic Versioning allows for 0.x versions: a breaking change is a
minor and a new feature a patch. From 1.0 the table's first column holds as written.

## What happens, and what is yours

1. **[`release-prepare.yml`](../.github/workflows/release-prepare.yml)** runs on every push to `main`. If the commits
   release anything, it force-pushes `release/next` and opens or updates one pull request, `chore(release): v<version>`.
   The branch holds two commits, both from [`scripts/release-prepare.mjs`](../scripts/release-prepare.mjs):
   `nx release version` (every package's version, the `@devx-micro/*` pins between them, and the lockfile), and the
   changelog, whose `## [Unreleased]` becomes the version's section. An `[Unreleased]` with entries is kept as written;
   an empty one is drafted from the commit subjects (`npm run release:prepare -- --draft` shows the draft). It also starts
   [`ci.yml`](../.github/workflows/ci.yml) and [`pr-title.yml`](../.github/workflows/pr-title.yml) on the branch.
2. **Read the changelog in that pull request, and edit it there** if it needs it: the draft is a list of subjects, not
   release notes. A branch with a commit that is not the bot's is left alone, so an edit is never overwritten. If the
   commits stop releasing anything, the pull request is closed.
3. **Merge it**, with a merge commit. **[`release-tag.yml`](../.github/workflows/release-tag.yml)** then tags the merge
   commit `v<version>` and starts `release.yml` on the tag.
4. **Approve the run** in the `npm` environment. [`release.yml`](../.github/workflows/release.yml) waits for approval
   before it runs anything. 🔴 Approving is the last decision: it then checks that the tag, every package's version and
   the changelog agree, runs the build, type-check, tests, lint, `docs:check` and the ESM check, publishes every package
   from `dist/` with provenance, and creates the GitHub Release from the changelog section, without asking again.

Nothing in the automation merges, publishes or approves. The job that runs `npm ci` can only read; the job that pushes
installs nothing, and the commits reach it as a git bundle.

To see what a release would do without doing it:

```bash
npm exec nx -- release version --dry-run      # the version, and the files it would change
npm exec nx -- release publish --dry-run      # each tarball, and where it would go
```

🔴 Run `nx release publish`, never a single project's `nx-release-publish` target: that target runs its dependencies'
publish targets first, without `--dry-run`.

## One-time setup

Only a maintainer can do these:

1. **Settings → Actions → General:** turn on _Allow GitHub Actions to create and approve pull requests_, or
   `release-prepare.yml` cannot open its pull request.
2. **Settings → Environments:** create `npm`, with yourself as a required reviewer, so that a publish waits for you.
3. **Trusted publishing** for each package that is already on npm. It takes npm 11.15 or later, `npm login` and a
   two-factor code:

   ```bash
   for p in app-cli app-http app-main app-observability app-repl app-runtime app-sidecar project-marker; do
     npm trust github "@devx-micro/$p" --file release.yml --repo devx-micro/devx-micro --env npm --allow-publish
   done
   ```

   On npmjs.com each package's trusted publisher must have **`npm publish` ticked** under its allowed actions, or the
   publish fails with `403 … OIDC permission denied`. npm says a new trusted publisher expires unless a publish uses it
   within 2 days, so set it up close to the first release by the workflow.

4. **A new package's first publish needs a token**, because npm only lets a package that exists have a trusted
   publisher. Create a granular access token with read and write access to the `@devx-micro` scope, "bypass two-factor
   authentication" and a short expiry, and save it in the `npm` environment, so only an approved run can read it:

   ```bash
   gh secret set NPM_TOKEN --env npm --repo devx-micro/devx-micro
   ```

   After that release, add the new package's trusted publisher (step 3), delete the secret and revoke the token.

## By hand

When you need a version the commits do not give (a release candidate, say), or the automation is off: on a branch, run
`npm exec nx -- release version <version>`, rename `## [Unreleased]` in CHANGELOG.md to `## [<version>] - YYYY-MM-DD`
with a new empty one above it, and open a pull request. When it is merged, `release-tag.yml` tags it as usual, because
Nx's commit is `chore(release): v<version>`.

A package published from a laptop has no provenance, because provenance is signed by the CI run.
