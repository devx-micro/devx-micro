import { ToolRuntimeError, type ToolOperationDescriptor } from './contracts';
import { CqrsToolRuntime } from './cqrs-tool-runtime';
import { defineOperation, defineSessionOperation } from './define-operation';
import { assertInputSchemaAgreesWithValidate } from './operation-input-schema.contract';

const find = defineOperation({
  name: 'note.find',
  kind: 'query',
  summary: 'Find notes',
  properties: {
    text: { type: 'string', minLength: 1 },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    order: { type: 'string', enum: ['new', 'old'] },
    tags: { type: 'array', items: { type: 'string' } },
    exact: { type: 'boolean' },
  },
  required: ['text'],
  create: (input) => ({
    type: 'find',
    text: input['text'],
    limit: input['limit'],
  }),
});

const validate = (
  descriptor: ToolOperationDescriptor,
  input: Record<string, unknown>,
) => {
  if (!descriptor.validate)
    throw new Error(`${descriptor.name} has no validate`);
  return descriptor.validate(input);
};

const refusal = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    if (error instanceof ToolRuntimeError && error.code === 'INVALID_INPUT')
      return error.message;
    throw error;
  }
  throw new Error('nothing was refused');
};

describe('defineOperation', () => {
  it('declares its properties as the input schema', () => {
    expect(find.inputSchema).toEqual({
      type: 'object',
      properties: find.inputSchema?.properties,
      required: ['text'],
    });
    expect(
      defineOperation({
        name: 'x',
        kind: 'query',
        summary: 'x',
        create: () => ({}),
      }).inputSchema,
    ).toEqual({
      type: 'object',
      properties: {},
    });
  });

  it('agrees with its own validate by construction', () => {
    assertInputSchemaAgreesWithValidate(find, {
      text: 'a',
      limit: 2,
      order: 'new',
      tags: ['x'],
      exact: true,
    });
  });

  it('builds the request from the input', () => {
    const validated = validate(find, { text: 'a', limit: 3 });
    expect(find.createRequest(validated)).toEqual({
      type: 'find',
      text: 'a',
      limit: 3,
    });
  });

  it.each([
    [{}, "note.find needs 'text'."],
    [{ text: 3 }, "note.find's 'text' must be text, not a number."],
    [{ text: '' }, "note.find's 'text' must not be empty."],
    [{ text: 'a', limit: 1.5 }, "note.find's 'limit' must be a whole number."],
    [
      { text: 'a', limit: '2' },
      "note.find's 'limit' must be a whole number, not a string.",
    ],
    [{ text: 'a', limit: 0 }, "note.find's 'limit' must be at least 1."],
    [{ text: 'a', limit: 51 }, "note.find's 'limit' must be at most 50."],
    [
      { text: 'a', order: 'sideways' },
      "note.find's 'order' must be one of new, old.",
    ],
    [
      { text: 'a', tags: 'x' },
      "note.find's 'tags' must be a list, not a string.",
    ],
    [
      { text: 'a', exact: 'yes' },
      "note.find's 'exact' must be true or false, not a string.",
    ],
  ])('refuses %j', (input, message) => {
    expect(refusal(() => validate(find, input))).toBe(message);
  });

  it('refuses a key it does not declare, through the runtime', async () => {
    const runtime = new CqrsToolRuntime({
      commandBus: { execute: async () => undefined },
      queryBus: { execute: async (request) => request },
      operations: [find],
    });
    expect((await runtime.dispatch('note.find', { text: 'a' })).data).toEqual({
      type: 'find',
      text: 'a',
    });
    expect(
      (await runtime.dispatch('note.find', { text: 'a', colour: 'red' })).error
        ?.code,
    ).toBe('INVALID_INPUT');
  });

  it('throws when it requires a property it does not declare', () => {
    expect(() =>
      defineOperation({
        name: 'x',
        kind: 'query',
        summary: 'x',
        required: ['id'],
        create: () => ({}),
      }),
    ).toThrow("x requires 'id', which it does not declare.");
  });
});

describe('defineSessionOperation', () => {
  it('takes a session id, required and not empty', () => {
    const close = defineSessionOperation(
      'session.close',
      'command',
      'Close it',
      (session) => ({
        close: session,
      }),
    );
    expect(close.inputSchema).toEqual({
      type: 'object',
      properties: { session: { type: 'string', minLength: 1 } },
      required: ['session'],
    });
    expect(close.createRequest(validate(close, { session: 's1' }))).toEqual({
      close: 's1',
    });
    expect(refusal(() => validate(close, { session: '' }))).toBe(
      "session.close's 'session' must not be empty.",
    );
    assertInputSchemaAgreesWithValidate(close, { session: 's1' });
  });
});
