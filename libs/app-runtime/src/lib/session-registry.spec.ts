import { TOOL_EXIT_CODES, ToolRuntimeError } from './contracts';
import {
  SerialQueue,
  SessionRegistry,
  sessionNotFound,
} from './session-registry';

class Note {
  closed = 0;
  constructor(
    readonly id: string,
    readonly fail = false,
  ) {}
  async close(): Promise<void> {
    this.closed++;
    if (this.fail) throw new Error(`${this.id} would not close`);
  }
}

describe('SessionRegistry', () => {
  it('numbers sessions as it opens them, and lists them in that order', () => {
    const registry = new SessionRegistry<Note>();
    const first = registry.open((id) => new Note(id));
    const second = registry.open((id) => new Note(id));
    expect([first.id, second.id]).toEqual(['s1', 's2']);
    expect(registry.list()).toEqual([first, second]);
    expect(registry.get('s2')).toBe(second);
  });

  it('takes a prefix', () => {
    expect(
      new SessionRegistry<Note>({ prefix: 'doc-' }).open((id) => new Note(id))
        .id,
    ).toBe('doc-1');
  });

  it('refuses a session that calls itself something else', () => {
    const registry = new SessionRegistry<Note>();
    expect(() => registry.open(() => new Note('other'))).toThrow(
      "A session was opened as 's1' but calls itself 'other'.",
    );
    expect(registry.list()).toEqual([]);
  });

  it('answers an id it does not hold with SESSION_NOT_FOUND', async () => {
    const registry = new SessionRegistry<Note>();
    const error = (() => {
      try {
        registry.get('s9');
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })() as ToolRuntimeError;
    expect(error).toBeInstanceOf(ToolRuntimeError);
    expect(error.code).toBe('SESSION_NOT_FOUND');
    expect(error.exitCode).toBe(TOOL_EXIT_CODES.notFound);
    expect(error.message).toBe(sessionNotFound('s9').message);
    await expect(registry.close('s9')).rejects.toThrow(
      "There is no session 's9'.",
    );
  });

  it('closes a session, and forgets it even when its close fails', async () => {
    const registry = new SessionRegistry<Note>();
    const kept = registry.open((id) => new Note(id));
    const failing = registry.open((id) => new Note(id, true));
    await registry.close(kept.id);
    await expect(registry.close(failing.id)).rejects.toThrow(
      's2 would not close',
    );
    expect(kept.closed).toBe(1);
    expect(registry.list()).toEqual([]);
  });

  it('holds a session with no close', async () => {
    const registry = new SessionRegistry<{ id: string }>();
    const session = registry.open((id) => ({ id }));
    await registry.close(session.id);
    expect(registry.list()).toEqual([]);
  });

  it('closes every session at once, even past one that fails, and reports the failures together', async () => {
    const registry = new SessionRegistry<Note>();
    const sessions = [false, true, false].map((fail) =>
      registry.open((id) => new Note(id, fail)),
    );
    const error = await registry.closeAll().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).message).toBe(
      '1 of 3 sessions failed to close.',
    );
    expect(sessions.map((one) => one.closed)).toEqual([1, 1, 1]);
    expect(registry.list()).toEqual([]);
    await expect(registry.closeAll()).resolves.toBeUndefined();
  });
});

describe('SerialQueue', () => {
  it('runs work in order, one piece at a time, past a failure', async () => {
    const queue = new SerialQueue();
    const order: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const first = queue.run(async () => {
      order.push('first starts');
      await held;
      order.push('first ends');
      return 1;
    });
    const failing = queue.run(() => {
      order.push('second');
      throw new Error('no');
    });
    const third = queue.run(() => {
      order.push('third');
      return 3;
    });
    await Promise.resolve();
    expect(order).toEqual(['first starts']);
    release();
    await expect(first).resolves.toBe(1);
    await expect(failing).rejects.toThrow('no');
    await expect(third).resolves.toBe(3);
    expect(order).toEqual(['first starts', 'first ends', 'second', 'third']);
  });
});
