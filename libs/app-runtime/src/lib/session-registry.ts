import { TOOL_EXIT_CODES, ToolRuntimeError } from './contracts';

/** What a {@link SessionRegistry} holds: anything with an id, and optionally a way to release it. */
export interface RegisteredSession {
  readonly id: string;
  /** Releases what the session holds (a store, a file, a child process). Awaited when it is closed. */
  close?(): unknown;
}

/** The error for a session id the registry does not hold: `SESSION_NOT_FOUND`, exit code `notFound`. */
export const sessionNotFound = (id: string): ToolRuntimeError =>
  new ToolRuntimeError(
    'SESSION_NOT_FOUND',
    `There is no session '${id}'.`,
    TOOL_EXIT_CODES.notFound,
  );

/** How a {@link SessionRegistry} names its sessions. */
export interface SessionRegistryOptions {
  /** Put before each session's number: `s1`, `s2`, … unless given. */
  readonly prefix?: string;
}

/**
 * The sessions an application holds, by id, for as long as the process runs: what a tool whose operations
 * work on an open document, a loaded script or a connection keeps between requests.
 *
 * It is Nest-free like the rest of the runtime: provide one instance (`useValue` or `useFactory`), and close
 * every session at shutdown with {@link SessionRegistry.closeAll}, for instance from a provider's
 * `onApplicationShutdown`.
 *
 * ⚠️ **It does not order a session's work.** A session that a request may close while another is still
 * running in it should close inside its own {@link SerialQueue}, so the close waits for the run.
 *
 * @example
 * ```ts
 * const registry = new SessionRegistry<ScriptSession>();
 * const session = registry.open((id) => new ScriptSession(id, folder));
 * registry.get(session.id); // throws SESSION_NOT_FOUND for an id it does not hold
 * await registry.close(session.id);
 * ```
 */
export class SessionRegistry<Session extends RegisteredSession> {
  private readonly sessions = new Map<string, Session>();
  private count = 0;

  constructor(private readonly options: SessionRegistryOptions = {}) {}

  /**
   * Makes a session with the next id and holds it.
   *
   * @throws when `create` gives a session whose id is not the one it was given, which would leave it held
   * under an id nobody can ask for.
   */
  open(create: (id: string) => Session): Session {
    const id = `${this.options.prefix ?? 's'}${++this.count}`;
    const session = create(id);
    if (session.id !== id) {
      throw new Error(
        `A session was opened as '${id}' but calls itself '${session.id}'.`,
      );
    }
    this.sessions.set(id, session);
    return session;
  }

  /** The session with that id. @throws {@link sessionNotFound} when there is none. */
  get(id: string): Session {
    const session = this.sessions.get(id);
    if (!session) throw sessionNotFound(id);
    return session;
  }

  /** Every session, in the order they were opened. */
  list(): Session[] {
    return [...this.sessions.values()];
  }

  /**
   * Stops holding the session, then releases it. It is gone even when its `close` fails, and that failure
   * is rethrown. @throws {@link sessionNotFound} when there is none.
   */
  async close(id: string): Promise<void> {
    const session = this.get(id);
    this.sessions.delete(id);
    await session.close?.();
  }

  /**
   * Closes every session. Each is closed even when another's `close` fails; the failures are rethrown
   * together afterwards, as one `AggregateError`.
   */
  async closeAll(): Promise<void> {
    const sessions = this.list();
    this.sessions.clear();
    const failures: unknown[] = [];
    for (const session of sessions) {
      try {
        await session.close?.();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) {
      throw new AggregateError(
        failures,
        `${failures.length} of ${sessions.length} sessions failed to close.`,
      );
    }
  }
}

/**
 * Runs work one piece at a time, in the order it was given: a session's guard against two requests (a run
 * and a close, or two runs) working on its state at once.
 *
 * A piece that fails does not stop the ones after it; its caller gets the failure.
 */
export class SerialQueue {
  private pending: Promise<unknown> = Promise.resolve();

  /** Runs `work` once everything given before it has finished, and resolves or rejects as it does. */
  run<T>(work: () => Promise<T> | T): Promise<T> {
    const result = this.pending.then(work);
    this.pending = result.catch(() => undefined);
    return result;
  }
}
