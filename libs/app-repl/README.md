# @devx-micro/app-repl

The interactive transport for a [`@devx-micro/app-runtime`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-runtime) application: a prompt with tab completion, `help [operation]`, and optional session variables.

## Install

```bash
npm install @devx-micro/app-repl
```

It depends on [`@devx-micro/app-runtime`](https://github.com/devx-micro/devx-micro/tree/main/libs/app-runtime), which provides the `CqrsToolRuntime` it drives.

## Usage

```ts
import { runInteractiveRepl } from '@devx-micro/app-repl';

// node main.js --repl
await runInteractiveRepl(runtime); // or (runtime, input, output) to drive it from streams
```

An interactive prompt with tab completion, `help [operation]`, and `exit` / `quit`. Each line may be
flags (`note.get --id 42`) or a JSON request. Every line is dispatched with the correlation id
`<sessionId>.<n>`, so one sitting can be grouped.

If you bind a `SessionBoardPort` (see the runtime's `sessionBoard` option), the REPL also supports
**session variables**:

```
tool> set $n = note.get --id 42
tool> note.update --id $n.id --title "renamed"
tool> vars
tool> board save my-session
```

References are `$name`, `$name.field`, `$name[0]`; write `$$` for a literal `$`. A resolved value is
substituted as exactly one argument (or one JSON value), after tokenising, so it can never be
re-parsed into extra flags. Without a board, operations still run and the variable commands say
plainly that none is bound.

The line language is exported for reuse and testing: `parseReplCommand`, `bindOperationLine`,
`referenceOf`, `followPath`, `tokenise`. `formatReplResponse`, `formatReplHelp` and
`completeReplWithVariables` are exported too.

## A REPL for a language: `runStatementRepl`

When an application runs a language (a script, a query language) rather than being driven by operation names,
its REPL reads statements. `runStatementRepl` opens one session for the sitting, runs each statement in it after
those before, through the same operations every other transport uses, and closes it when the input ends or
`.exit` is typed.

```ts
import { runStatementRepl } from '@devx-micro/app-repl';

await runStatementRepl(runtime, process.stdin, process.stdout, {
  banner: 'Notes. .help for help, .exit to leave.',
  help: 'Write a note. A line ending in ":" starts a block, which ends at an empty line.\n  .count   how many\n  .help    this text\n  .exit    leave',
  startsBlock: (line) => /:\s*$/.test(line),
  render: (answer: RunAnswer) => answer.printed,
  openInput: { folder: process.cwd() },
  commands: {
    '.count': async (_argument, { session, ask, say }) => {
      const count = await ask<number>('note.count', { session });
      if (count !== undefined) say(`${count} notes`);
    },
  },
  prompts: Boolean(process.stdin.isTTY),
});
```

- It calls `session.open` (with `openInput`, answering `{ id }`), `session.run` (`{ session, statements }`) and
  `session.close` (`{ session }`), unless `operations` names others.
- A line for which `startsBlock` is true starts a block, which ends at an empty line and runs as one. Other
  lines run alone; a line starting with `.` is a command. `.help` and `.exit` are built in.
- An operation's error is said and the REPL goes on. Input is read as lines arrive, so piped input is not lost.
