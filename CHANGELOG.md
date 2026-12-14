# Changelog

All notable changes to the `@devx-micro/*` packages are recorded here. Every package is released at the same
version. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the packages follow
[Semantic Versioning](https://semver.org): before 1.0 a minor version can include breaking changes, and from 1.0 a
breaking change needs a major version. Every breaking change is listed here.

`npm run release:prepare` turns `[Unreleased]` into the next version's section, drafting it from the commits if it
is empty ([Releasing](docs/releasing.md)). Write entries for what a user of the packages sees. Versions before
0.4.0 are recorded only in the git history and its `v*` tags.

## [Unreleased]

## [0.4.3] - 2026-12-14

### Fixed

- **app-runtime**: say what a refused choice or whole number should be

## [0.4.2] - 2026-12-14

### Added

- **app-runtime**: list the operations a tool transport may offer, with their input schemas
- **app-mcp**: the Model Context Protocol transport
- **app-main**: an MCP mode, --mcp and --mcp-write
- **app-http**: an operations controller, and guards that answer this machine only
- **app-main**: http.hostname, the address the API listens on
- **app-runtime**: declare an operation once, and keep sessions
- **app-repl**: a REPL for a language, runStatementRepl

## [0.4.1] - 2026-11-25

### Fixed

- The packages no longer ship source maps, which named files on the machine that built them.
- **project-marker**: never replaces a file at the destination on Windows.

## [0.4.0] - 2026-11-20

### Added

- **project-marker**: `@devx-micro/project-marker`, a new package.
