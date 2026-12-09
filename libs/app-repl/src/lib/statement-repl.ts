import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import type { CqrsToolRuntime } from '@devx-micro/app-runtime';

/** What a dot-command is given: the session the REPL opened, and ways to answer and to ask. */
export interface StatementReplContext {
  /** The id the open operation answered with. */
  readonly session: string;
  /** Writes one line of output. */
  readonly say: (text: string) => void;
  /**
   * Runs an operation and resolves to its data, or says its error's message and resolves to
   * `undefined`.
   */
  readonly ask: <T>(
    operation: string,
    input: Record<string, unknown>,
  ) => Promise<T | undefined>;
}

/** A dot-command beyond `.help` and `.exit`, given the rest of its line, trimmed. */
export type StatementReplCommand = (
  argument: string,
  context: StatementReplContext,
) => Promise<void> | void;

/** The operations a statement REPL calls. Each defaults to the name shown. */
export interface StatementReplOperations {
  /** Answers `{ id }`. Default `session.open`. */
  readonly open?: string;
  /** Given `{ session, statements }`. Default `session.run`. */
  readonly run?: string;
  /** Given `{ session }` when the input ends or `.exit` is typed. Default `session.close`. */
  readonly close?: string;
}

/** What a language's REPL says, how it reads statements, and how it shows what they did. */
export interface StatementReplOptions<Answer> {
  /** The first line, shown only with prompts: `Notes. .help for help, .exit to leave.` */
  readonly banner: string;
  /** What `.help` says: how to write a statement, and every command, `.help` and `.exit` included. */
  readonly help: string;
  /**
   * Whether a line starts a block, which goes on until an empty line and is run as one. Any other line
   * that is not blank and does not start with `.` is run alone.
   */
  readonly startsBlock: (line: string) => boolean;
  /** The lines that say what a run did. `statements` is what was run, one line or a block. */
  readonly render: (answer: Answer, statements: string) => readonly string[];
  /** The input of the open operation, such as `{ folder }`. */
  readonly openInput?: Record<string, unknown>;
  /** Dot-commands by name, with the dot: `{ '.names': … }`. */
  readonly commands?: Readonly<Record<`.${string}`, StatementReplCommand>>;
  readonly operations?: StatementReplOperations;
  /** Writes the banner and a prompt (`> `, or `. ` inside a block). Usually `Boolean(input.isTTY)`. */
  readonly prompts?: boolean;
}

/**
 * A REPL for a language rather than for operation names: what is typed is statements, run in one session
 * opened for the sitting, each after those before it, through the same operations every other transport
 * uses. `.`-lines are commands; `.help` and `.exit` are built in, and a language adds its own.
 *
 * - A line for which `startsBlock` is true starts a block, which ends at an empty line (or the end of the
 *   input) and is run as one.
 * - An operation's error is said, and the REPL goes on. If the session cannot be opened, it says why and
 *   returns.
 * - The input is read as lines arrive, so piped input is never lost, and the session is closed when the
 *   input ends or `.exit` is typed, whatever happened before.
 *
 * Compare `runInteractiveRepl`, whose lines are operations and their flags.
 */
export async function runStatementRepl<Answer>(
  runtime: Pick<CqrsToolRuntime, 'dispatch'>,
  input: Readable,
  output: Writable,
  options: StatementReplOptions<Answer>,
): Promise<void> {
  const names = {
    open: options.operations?.open ?? 'session.open',
    run: options.operations?.run ?? 'session.run',
    close: options.operations?.close ?? 'session.close',
  };
  const say = (text: string) => {
    output.write(`${text}\n`);
  };
  const ask = async <T>(
    operation: string,
    request: Record<string, unknown>,
  ): Promise<T | undefined> => {
    const envelope = await runtime.dispatch(operation, request);
    if (envelope.status === 'success') return envelope.data as T;
    say(envelope.error?.message ?? `${operation} did not finish.`);
    return undefined;
  };

  const opened = await ask<{ id?: unknown }>(
    names.open,
    options.openInput ?? {},
  );
  if (!opened) return;
  if (typeof opened.id !== 'string') {
    say(`${names.open} answered no session id.`);
    return;
  }
  const session = opened.id;
  const context: StatementReplContext = { session, say, ask };
  let block: string[] = [];
  const prompt = () => {
    if (options.prompts) output.write(block.length > 0 ? '. ' : '> ');
  };

  const run = async (statements: string) => {
    const answer = await ask<Answer>(names.run, { session, statements });
    if (answer !== undefined) {
      for (const line of options.render(answer, statements)) say(line);
    }
  };

  /** Runs a command line; false for `.exit`. */
  const command = async (line: string): Promise<boolean> => {
    const [word = '', ...rest] = line.split(/\s+/);
    if (word === '.exit') return false;
    if (word === '.help') {
      say(options.help);
      return true;
    }
    const handler = Object.hasOwn(options.commands ?? {}, word)
      ? options.commands?.[word as `.${string}`]
      : undefined;
    if (handler) await handler(rest.join(' '), context);
    else say(`There is no command '${line}'. Try .help.`);
    return true;
  };

  if (options.prompts) say(options.banner);
  const lines = createInterface({
    input,
    crlfDelay: Number.POSITIVE_INFINITY,
  });
  prompt();
  try {
    for await (const line of lines) {
      if (block.length > 0) {
        if (line.trim()) block.push(line);
        else {
          const statements = block.join('\n');
          block = [];
          await run(statements);
        }
      } else if (line.trimStart().startsWith('.')) {
        if (!(await command(line.trim()))) break;
      } else if (options.startsBlock(line)) {
        block = [line];
      } else if (line.trim()) {
        await run(line);
      }
      prompt();
    }
    if (block.length > 0) await run(block.join('\n'));
  } finally {
    lines.close();
    await ask(names.close, { session });
  }
}
