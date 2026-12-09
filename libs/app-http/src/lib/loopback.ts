import { ForbiddenException } from '@nestjs/common';

/**
 * The address a local tool's HTTP API should listen on: this machine only. Give it as `http.hostname` to
 * `defineApp`, or to `app.listen(port, LOOPBACK_HOST)`.
 */
export const LOOPBACK_HOST = '127.0.0.1';

const PEERS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const NAMES = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** The parts of an incoming request {@link isLoopbackRequest} reads: Node's and Express's requests both have them. */
export interface PeerRequest {
  readonly socket: { readonly remoteAddress?: string | undefined };
  readonly headers: {
    readonly host?: string | undefined;
    readonly origin?: string | undefined;
  };
}

const originIsLocal = (origin: string): boolean => {
  try {
    return NAMES.has(new URL(origin).hostname.toLowerCase());
  } catch {
    return false;
  }
};

/**
 * Whether a request came from this machine, was addressed to this machine, and was not sent by a page
 * served from elsewhere.
 *
 * 🔴 **Listening on loopback is not enough.** A web page open in the user's browser can send a request
 * to `127.0.0.1`, or point a name it controls at it (DNS rebinding). A local tool's operations read
 * files and change things with no authentication, so the peer address, `Host` and `Origin` are all
 * checked: a request with an `Origin` must come from a loopback origin, and one without (a CLI, a test,
 * an editor) passes on the other two.
 */
export function isLoopbackRequest({ socket, headers }: PeerRequest): boolean {
  return (
    PEERS.has(socket.remoteAddress ?? '') &&
    HOST.test(headers.host ?? '') &&
    (headers.origin === undefined || originIsLocal(headers.origin))
  );
}

/**
 * Middleware (`app.use(loopbackOnly('notes'))`) that refuses every request {@link isLoopbackRequest}
 * does not accept, with a 403 naming the app.
 */
export function loopbackOnly(
  name: string,
): (
  request: PeerRequest,
  response: unknown,
  next: (error?: unknown) => void,
) => void {
  return (request, _response, next) =>
    next(
      isLoopbackRequest(request)
        ? undefined
        : new ForbiddenException(
            `${name} answers requests from this machine only.`,
          ),
    );
}
