import { PassThrough } from 'node:stream';

import { CqrsToolRuntime, type ToolBus } from '@devx-micro/app-runtime';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import { createMcpServer, serveMcp, type McpServerOptions } from './mcp';

const bus = (
  answer: (request: {
    type: string;
    input: Record<string, unknown>;
  }) => unknown,
): ToolBus => ({
  execute: async (request) =>
    answer(request as { type: string; input: Record<string, unknown> }),
});

const runtime = () =>
  new CqrsToolRuntime({
    commandBus: bus(({ input }) => ({ saved: input['value'] })),
    queryBus: bus(({ type, input }) => {
      if (type === 'fail')
        throw Object.assign(new Error('Nothing is there.'), {
          code: 'NOT_FOUND',
        });
      return { echoed: input['value'] };
    }),
    operations: [
      {
        name: 'note.echo',
        summary: 'Echo a value',
        kind: 'query',
        inputSchema: {
          type: 'object',
          properties: { value: { type: 'string' } },
        },
        createRequest: (input) => ({ type: 'echo', input }),
      },
      {
        name: 'note.fail',
        summary: 'Fail',
        kind: 'query',
        inputSchema: { type: 'object' },
        createRequest: (input) => ({ type: 'fail', input }),
      },
      {
        name: 'note.save',
        summary: 'Save a value',
        kind: 'command',
        inputSchema: {
          type: 'object',
          properties: { value: { type: 'string' } },
        },
        createRequest: (input) => ({ type: 'save', input }),
      },
      {
        name: 'note.hidden',
        summary: 'No schema, so no tool',
        kind: 'query',
        createRequest: (input) => ({ type: 'echo', input }),
      },
    ],
  });

async function connect(options: McpServerOptions) {
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  await createMcpServer(runtime(), options).connect(theirs);
  const client = new Client({ name: 'spec', version: '1' });
  await client.connect(ours);
  return client;
}

const text = (result: unknown) =>
  (result as { content: { text: string }[] }).content[0]?.text;

describe('createMcpServer', () => {
  it('offers the queries with a schema, as read-only tools, unless writes are allowed', async () => {
    const client = await connect({ name: 'notes', version: '1.0.0' });
    expect(client.getServerVersion()).toMatchObject({
      name: 'notes',
      version: '1.0.0',
    });
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(['note.echo', 'note.fail']);
    expect(tools[0]).toMatchObject({
      description: 'Echo a value',
      inputSchema: {
        type: 'object',
        properties: { value: { type: 'string' } },
      },
      annotations: { readOnlyHint: true },
    });
    await client.close();
  });

  it('runs a query and answers with its data', async () => {
    const client = await connect({ name: 'notes', version: '1' });
    const result = await client.callTool({
      name: 'note.echo',
      arguments: { value: 'hi' },
    });
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(text(result))).toEqual({ echoed: 'hi' });
    await client.close();
  });

  it('answers a failed operation with its code and message, marked as an error', async () => {
    const client = await connect({ name: 'notes', version: '1' });
    const result = await client.callTool({ name: 'note.fail', arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.parse(text(result))).toMatchObject({
      code: 'NOT_FOUND',
      message: 'Nothing is there.',
    });
    await client.close();
  });

  it('refuses a command under the read tier, with the hint, and says when there is no such tool', async () => {
    const client = await connect({
      name: 'notes',
      version: '1',
      writeHint: 'Start it with --write to allow it.',
    });
    const refused = await client.callTool({
      name: 'note.save',
      arguments: { value: 'x' },
    });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toBe(
      "'note.save' changes things, and this server offers queries only. Start it with --write to allow it.",
    );
    const missing = await client.callTool({
      name: 'note.hidden',
      arguments: {},
    });
    expect(text(missing)).toBe("There is no tool 'note.hidden'.");
    await client.close();
  });

  it('offers and runs commands under the write tier', async () => {
    const client = await connect({
      name: 'notes',
      version: '1',
      tier: 'write',
    });
    const { tools } = await client.listTools();
    expect(
      tools.find((tool) => tool.name === 'note.save')?.annotations
        ?.readOnlyHint,
    ).toBe(false);
    const result = await client.callTool({
      name: 'note.save',
      arguments: { value: 'x' },
    });
    expect(JSON.parse(text(result))).toEqual({ saved: 'x' });
    await client.close();
  });
});

describe('serveMcp', () => {
  it('serves until the input ends', async () => {
    const input = new PassThrough();
    const served = serveMcp(
      runtime(),
      { name: 'notes', version: '1' },
      input,
      new PassThrough(),
    );
    input.end();
    await expect(served).resolves.toBeUndefined();
  });
});
