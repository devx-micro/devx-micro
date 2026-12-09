import { ForbiddenException } from '@nestjs/common';

import { isLoopbackRequest, loopbackOnly, type PeerRequest } from './loopback';

const request = (
  remoteAddress: string | undefined,
  host: string | undefined,
  origin?: string,
): PeerRequest => ({
  socket: { remoteAddress },
  headers: { host, ...(origin === undefined ? {} : { origin }) },
});

describe('isLoopbackRequest', () => {
  it.each([
    ['127.0.0.1', '127.0.0.1:3490'],
    ['::1', 'localhost:3490'],
    ['::ffff:127.0.0.1', '[::1]:3490'],
    ['127.0.0.1', 'LOCALHOST'],
  ])(
    'accepts a request from %s addressed to %s with no origin',
    (peer, host) => {
      expect(isLoopbackRequest(request(peer, host))).toBe(true);
    },
  );

  it('accepts a loopback origin', () => {
    expect(
      isLoopbackRequest(
        request('127.0.0.1', 'localhost:1', 'http://localhost:5173'),
      ),
    ).toBe(true);
  });

  it('refuses a peer from elsewhere, even addressed to loopback', () => {
    expect(isLoopbackRequest(request('192.168.1.4', '127.0.0.1:3490'))).toBe(
      false,
    );
    expect(isLoopbackRequest(request(undefined, '127.0.0.1:3490'))).toBe(false);
  });

  it('refuses a host name that is not loopback, which is how DNS rebinding arrives', () => {
    expect(isLoopbackRequest(request('127.0.0.1', 'evil.example:3490'))).toBe(
      false,
    );
    expect(isLoopbackRequest(request('127.0.0.1', undefined))).toBe(false);
  });

  it('refuses a page from elsewhere, and an origin that is not a URL', () => {
    expect(
      isLoopbackRequest(
        request('127.0.0.1', 'localhost', 'https://evil.example'),
      ),
    ).toBe(false);
    expect(isLoopbackRequest(request('127.0.0.1', 'localhost', 'null'))).toBe(
      false,
    );
  });
});

describe('loopbackOnly', () => {
  it('passes a loopback request on, and refuses any other with a 403 naming the app', () => {
    const next = vi.fn();
    const middleware = loopbackOnly('notes');

    middleware(request('127.0.0.1', 'localhost'), {}, next);
    middleware(request('10.0.0.2', 'localhost'), {}, next);

    expect(next.mock.calls[0]).toEqual([undefined]);
    const refusal = next.mock.calls[1]?.[0] as ForbiddenException;
    expect(refusal).toBeInstanceOf(ForbiddenException);
    expect(refusal.getStatus()).toBe(403);
    expect(refusal.message).toBe(
      'notes answers requests from this machine only.',
    );
  });
});
