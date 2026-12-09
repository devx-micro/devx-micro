# @devx-micro/app-main

The process entry point for a [`@devx-micro/app-runtime`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-runtime) application. Every such application starts the same few ways — a one-shot CLI, a REPL, a JSON-lines sidecar, an HTTP API and, when it serves agents, MCP — and chooses between them from `argv`. `defineApp` builds those entry points and that choice, so an application's `main.ts` states only what is its own.

## Install

```bash
npm install @devx-micro/app-main
```

It composes [`app-cli`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-cli), [`app-repl`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-repl) , [`app-sidecar`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-sidecar) and [`app-mcp`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-mcp). It is not a transport itself, so those packages still do not depend on each other. It needs `@nestjs/common` for `INestApplication` and `Logger`; it never creates the Nest application, so it does not need `@nestjs/core`.

## Usage

```ts
import { defineApp } from '@devx-micro/app-main';

const app = defineApp({
  name: 'schedule',
  createTool: createScheduleTool, // (options?) => Promise<{ runtime, close }>
  http: {
    createApp: createScheduleHttp, // (options, { port }) => Promise<INestApplication>, not yet listening
    portEnv: 'SCHEDULE_PORT',
    defaultPort: 3401,
  },
  mcp: { version: '1.4.0' }, // optional: --mcp and --mcp-write
  isOperatorError: (error) => error instanceof WorkspaceError,
});

// The in-process entry points, for tests and for other code that embeds the app.
export const { runCli, runRepl, runSidecar, runMcp, runApi } = app;

if (require.main === module) {
  // An error that is not an operator error is rethrown from the long-running modes, as a bug should
  // be. Without this catch it becomes an unhandled rejection: Node prints the stack and exits 1.
  app.main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
```

### What `main` does

| `argv`                        | Mode                              |
| ----------------------------- | --------------------------------- |
| an unrecognised flag first    | refused by name, exit code 2      |
| contains `--repl`             | REPL                              |
| contains `--sidecar`          | JSON-lines sidecar                |
| contains `--mcp` (with `mcp`) | MCP over stdio                    |
| `--mcp-write` without `--mcp` | refused, exit code 2              |
| contains an extra mode's flag | that mode                         |
| empty                         | HTTP API (the help text if none)  |
| anything else                 | one-shot CLI (`--cli` is ignored) |

Only the first argument is checked: an unrecognised flag later in `argv` is passed on to the operation parser, which reports it. An unrecognised leading flag is refused rather than falling through — `--repel` and `-x` alike — because otherwise a typo would reach the "no arguments" case and start a web server, or be run as an operation called `-x`. An operation name never starts with `-`, so nothing legitimate is refused. The standard flags `--cli`, `--help` and `-h` are accepted and run as a one-shot request.

`main` sets `process.exitCode` and never calls `process.exit`, so a running server keeps the process alive and open handles drain.

### Operator errors

`isOperatorError` marks failures that are the operator's to fix (a missing workspace, a bad config). They print their message alone and exit 1. Any other error prints `<name> failed:` with a stack in one-shot mode, and is rethrown by the long-running modes so it is not swallowed.

### HTTP

`http.createApp(options, { port })` builds the Nest application, because only the application knows its module and `NestFactory` options. The port (`process.env[portEnv] || defaultPort`) is resolved first and handed to `createApp` and `configure`, for an application that needs it before it starts, such as to build its own public URL. `defineApp` then sets the global prefix (`api` unless `globalPrefix` says otherwise), runs `http.configure(app, options, { port })` for CORS, body parsers and workers, and listens.

`http.hostname` is the address to listen on; without it Node listens on every interface. A tool that must answer this machine only gives `LOOPBACK_HOST` from [`@devx-micro/app-http`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-http), and adds its `loopbackOnly` middleware in `configure`.

If `configure` or `listen` throws, the application is closed and the original error is rethrown, so a half-started app does not keep timers or sockets alive.

### MCP

With `mcp: { version }`, `--mcp` serves the operations that declare an `inputSchema` as MCP tools over stdio, under the app's name and that version, until the input ends. It offers the queries only; `--mcp --mcp-write` offers the commands too, and a command called without it is refused with that hint. `--mcp-write` alone is refused with exit code 2, since it only says what `--mcp` may do. Without `mcp`, both flags are unknown modes and free for an extra mode. See [`@devx-micro/app-mcp`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-mcp).

### Extra modes

```ts
defineApp({
  // …
  extraModes: [{ flag: '--hub', run: (options, argv) => startHub(options, argv) }],
});
```

An extra mode receives the options and the full `argv`, so it can parse flags of its own. It is named in the unknown-mode message and handled like the REPL and the sidecar: an operator error prints its message and exits 1, anything else is rethrown. A mode that needs another exit code sets `process.exitCode` itself. A flag that repeats a standard flag, or another extra mode's, makes `defineApp` throw when the app is defined.

When `configure` or `listen` fails, `defineApp` closes the application. Nest's `close()` runs every provider's `onModuleDestroy` (and the shutdown hooks), including for providers whose `onModuleInit` never ran, and then disposes the HTTP adapter. That is Nest's own behaviour, and the alternative is leaking the application. If one of those `onModuleDestroy` hooks throws — typically because it touches state its `onModuleInit` would have set — `close()` rejects before disposing, and the application leaks. That can follow a `configure` failure as well as a `listen` failure. `defineApp` then writes a warning to stderr (`<name>: warning: closing the application failed …`) and still reports the original error. The warning goes to stderr, not Nest's `Logger`, so it is not silenced by `logger: false`.
