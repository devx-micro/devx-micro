# @devx-micro/app-mcp

The [Model Context Protocol](https://modelcontextprotocol.io) transport for a [`@devx-micro/app-runtime`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-runtime) application: its operations as tools an agent can call.

## Install

```bash
npm install @devx-micro/app-mcp
```

It depends on [`@devx-micro/app-runtime`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-runtime), which provides the `CqrsToolRuntime` it serves, and on `@modelcontextprotocol/sdk`.

## Usage

### `serveMcp(runtime, options, input?, output?)`

Serves over stdio until the input ends.

```ts
import { serveMcp } from '@devx-micro/app-mcp';

// node main.js --mcp
await serveMcp(runtime, { name: 'notes', version: '1.2.0' });

// node main.js --mcp --mcp-write
await serveMcp(runtime, {
  name: 'notes',
  version: '1.2.0',
  tier: 'write',
});
```

The output carries the protocol, so nothing else may be written to stdout while it runs: log to stderr.

### `createMcpServer(runtime, options)`

The same server, unconnected, for another transport or a test (`InMemoryTransport` from the SDK).

## What is offered

- **An operation is a tool only if it declares an `inputSchema`.** The tools are what `runtime.listTools()` lists:
  each carries the operation's summary as its description, its schema, and `readOnlyHint` for a query. A tool with
  no declared input would read to an agent as one that takes nothing.
- **`tier: 'read'`, the default, offers the queries only.** Calling a command is answered with a refusal (an error
  result, not an error of the protocol), ending with `writeHint` when given, so the agent can tell the person how to
  allow it. `tier: 'write'` offers the commands too.
- **A result is the envelope's data**, as JSON text. An `incomplete` run answers
  `{"status":"incomplete","data":…}`, so an agent can resume it, and an `error` answers `{"code":…,"message":…}`
  marked as an error.
