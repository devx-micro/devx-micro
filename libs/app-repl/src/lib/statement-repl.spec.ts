import { PassThrough, Readable } from 'node:stream';

import {
  TOOL_ENVELOPE_VERSION,
  TOOL_EXIT_CODES,
  type ToolEnvelope,
} from '@devx-micro/app-runtime';

import { runStatementRepl, type StatementReplOptions } from './statement-repl';

type Answer = { lines: string[] };

/** A runtime that records each call and answers from `answer`. */
function fakeRuntime(
  answer: (operation: string, input: Record<string, unknown>) => unknown,
) {
  const calls: [string, Record<string, unknown>][] = [];
  const dispatch = async (
    operation: string,
    input: Record<string, unknown> = {},
  ): Promise<ToolEnvelope> => {
    calls.push([operation, input]);
    const base = {
      schemaVersion: TOOL_ENVELOPE_VERSION,
      correlationId: 'c',
      operation,
      kind: 'command' as const,
    };
    try {
      return {
        ...base,
        status: 'success',
        exitCode: TOOL_EXIT_CODES.success,
        data: answer(operation, input),
      };
    } catch (error) {
      return {
        ...base,
        status: 'error',
        exitCode: TOOL_EXIT_CODES.failure,
        error: { code: 'FAILED', message: (error as Error).message },
      };
    }
  };
  return { runtime: { dispatch }, calls };
}

const options: StatementReplOptions<Answer> = {
  banner: 'Notes. .help for help, .exit to leave.',
  help: 'Write notes.\n  .count   how many\n  .help    this\n  .exit    leave',
  startsBlock: (line) => line.endsWith(':'),
  render: (answer) => (answer.lines.length > 0 ? answer.lines : ['ok']),
  openInput: { folder: '/notes' },
  commands: {
    '.count': async (argument, { session, ask, say }) => {
      const count = await ask<number>('note.count', { session, tag: argument });
      if (count !== undefined) say(`${count} notes`);
    },
  },
};

async function repl(
  text: string,
  answer: (operation: string, input: Record<string, unknown>) => unknown,
  extra: Partial<StatementReplOptions<Answer>> = {},
) {
  const { runtime, calls } = fakeRuntime(answer);
  const output = new PassThrough();
  let written = '';
  output.on('data', (chunk) => (written += String(chunk)));
  await runStatementRepl(runtime, Readable.from([text]), output, {
    ...options,
    ...extra,
  });
  return { written, calls };
}

const answers = (operation: string, input: Record<string, unknown>) => {
  if (operation === 'session.open') return { id: 's1' };
  if (operation === 'session.run') {
    const statements = String(input['statements']);
    if (statements.includes('broken')) throw new Error("That isn't a note.");
    return {
      lines: statements.startsWith('Print') ? [statements.slice(6)] : [],
    };
  }
  if (operation === 'note.count') return 3;
  return {};
};

describe('runStatementRepl', () => {
  it('opens a session, runs each statement in it, and closes it at the end of the input', async () => {
    const { written, calls } = await repl('Print hello\nKeep this\n', answers);
    expect(written).toBe('hello\nok\n');
    expect(calls).toEqual([
      ['session.open', { folder: '/notes' }],
      ['session.run', { session: 's1', statements: 'Print hello' }],
      ['session.run', { session: 's1', statements: 'Keep this' }],
      ['session.close', { session: 's1' }],
    ]);
  });

  it('runs a block as one, ending at an empty line or the end of the input', async () => {
    const { calls } = await repl(
      'Note:\n  first\n  second\n\nNote:\n  last',
      answers,
    );
    const runs = calls
      .filter(([operation]) => operation === 'session.run')
      .map(([, input]) => input['statements']);
    expect(runs).toEqual(['Note:\n  first\n  second', 'Note:\n  last']);
  });

  it('says an error and goes on', async () => {
    const { written } = await repl('broken\nPrint after\n', answers);
    expect(written).toBe("That isn't a note.\nafter\n");
  });

  it('answers .help, a language command with its argument, and an unknown command', async () => {
    const { written, calls } = await repl(
      '.help\n.count  work \n.nope\n',
      answers,
    );
    expect(written).toBe(
      `${options.help}\n3 notes\nThere is no command '.nope'. Try .help.\n`,
    );
    expect(calls).toContainEqual([
      'note.count',
      { session: 's1', tag: 'work' },
    ]);
  });

  it('does not take an Object.prototype name for a command', async () => {
    const { written } = await repl('.toString\n', answers);
    expect(written).toBe("There is no command '.toString'. Try .help.\n");
  });

  it('stops at .exit, closing the session and running nothing after it', async () => {
    const { calls } = await repl('.exit\nPrint never\n', answers);
    expect(calls.map(([operation]) => operation)).toEqual([
      'session.open',
      'session.close',
    ]);
  });

  it('shows the banner and prompts only when asked, with a block prompt inside a block', async () => {
    const { written } = await repl('Note:\n  x\n\n', answers, {
      prompts: true,
    });
    expect(written).toBe(`${options.banner}\n> . . ok\n> `);
  });

  it('uses the operation names it is given', async () => {
    const { calls } = await repl(
      'x\n',
      (operation) => (operation === 'doc.open' ? { id: 'd1' } : { lines: [] }),
      {
        operations: { open: 'doc.open', run: 'doc.run', close: 'doc.close' },
      },
    );
    expect(calls.map(([operation]) => operation)).toEqual([
      'doc.open',
      'doc.run',
      'doc.close',
    ]);
  });

  it('says why when the session cannot be opened, and returns', async () => {
    const failing = await repl('Print x\n', () => {
      throw new Error('No folder.');
    });
    expect(failing.written).toBe('No folder.\n');
    expect(failing.calls).toHaveLength(1);

    const noId = await repl('Print x\n', () => ({}));
    expect(noId.written).toBe('session.open answered no session id.\n');
  });

  it('closes the session even when a command throws', async () => {
    const { runtime, calls } = fakeRuntime(answers);
    await expect(
      runStatementRepl(runtime, Readable.from(['.boom\n']), new PassThrough(), {
        ...options,
        commands: {
          '.boom': () => {
            throw new Error('boom');
          },
        },
      }),
    ).rejects.toThrow('boom');
    expect(calls.at(-1)).toEqual(['session.close', { session: 's1' }]);
  });
});
