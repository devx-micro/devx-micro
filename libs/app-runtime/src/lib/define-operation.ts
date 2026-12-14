import type {
  OperationInputSchema,
  ToolOperationDescriptor,
  ToolOperationKind,
} from './contracts';
import { describeValue, invalidInput } from './input';

/** One operation, declared once: its input's properties are both its tool schema and what it accepts. */
export interface OperationDefinition {
  readonly name: string;
  readonly kind: ToolOperationKind;
  readonly summary: string;
  /** Each input property's schema. None for an operation that takes no input. */
  readonly properties?: { readonly [name: string]: OperationInputSchema };
  /** The properties that must be given. */
  readonly required?: readonly string[];
  /**
   * Builds the command or query from input whose declared properties have been checked: every required
   * one is there, and each one given has its declared type, and keeps to its `enum`, length and range.
   * Throw with `invalidInput` for anything more (one of two properties, a pattern).
   *
   * ⚠️ Read the properties by name. Spreading or copying the input (`{ ...input }`) reads every key it
   * holds, so a key nobody declared would pass the runtime's unknown-key refusal.
   */
  readonly create: (input: Record<string, unknown>) => unknown;
}

const TYPE_WORDS: Record<OperationInputSchema['type'], string> = {
  string: 'text',
  number: 'a number',
  integer: 'a whole number',
  boolean: 'true or false',
  array: 'a list',
  object: 'an object',
};

const hasType = (
  value: unknown,
  type: OperationInputSchema['type'],
): boolean => {
  switch (type) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return (
        typeof value === 'object' && value !== null && !Array.isArray(value)
      );
  }
};

/**
 * A descriptor whose `inputSchema` and `validate` cannot drift apart, because both come from one
 * declaration.
 *
 * - **The schema is the vocabulary.** Every declared property is read, so the runtime accepts exactly the
 *   declared keys and refuses any other, and `assertInputSchemaAgreesWithValidate` holds by construction.
 * - **The schema's top level is checked**: a missing required property, a value of another type, one
 *   outside the `enum`, or text or a number outside its length or range, is refused with `INVALID_INPUT` naming the operation and the property, before
 *   `create` runs. Nested schemas are not checked here: `create` checks what it relies on.
 * - **`create` runs in `validate`**, so a refusal it throws is an input error, and the request it builds
 *   is what the bus is given.
 *
 * @example
 * ```ts
 * defineOperation({
 *   name: 'note.get',
 *   kind: 'query',
 *   summary: 'A note, by its id.',
 *   properties: { id: { type: 'string', minLength: 1 } },
 *   required: ['id'],
 *   create: (input) => new GetNoteQuery(input['id'] as string),
 * });
 * ```
 */
export function defineOperation(
  definition: OperationDefinition,
): ToolOperationDescriptor {
  const { name, kind, summary, properties = {}, required = [] } = definition;
  for (const key of required) {
    if (!(key in properties)) {
      throw new Error(`${name} requires '${key}', which it does not declare.`);
    }
  }
  const inputSchema: OperationInputSchema = {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
  return {
    name,
    kind,
    summary,
    inputSchema,
    validate: (input) => {
      for (const [key, schema] of Object.entries(properties)) {
        const value = input[key];
        if (value === undefined) {
          if (required.includes(key)) invalidInput(`${name} needs '${key}'.`);
          continue;
        }
        if (!hasType(value, schema.type)) {
          // A fraction for a whole number is a number all the same, so saying "not a number" misleads.
          invalidInput(
            schema.type === 'integer' && typeof value === 'number'
              ? `${name}'s '${key}' must be a whole number.`
              : `${name}'s '${key}' must be ${TYPE_WORDS[schema.type]}, not ${describeValue(value)}.`,
          );
        }
        if (
          typeof value === 'string' &&
          schema.minLength !== undefined &&
          value.length < schema.minLength
        ) {
          invalidInput(
            schema.minLength === 1
              ? `${name}'s '${key}' must not be empty.`
              : `${name}'s '${key}' must be at least ${schema.minLength} characters.`,
          );
        }
        if (
          typeof value === 'string' &&
          schema.maxLength !== undefined &&
          value.length > schema.maxLength
        ) {
          invalidInput(
            `${name}'s '${key}' must be at most ${schema.maxLength} characters.`,
          );
        }
        if (
          typeof value === 'number' &&
          schema.minimum !== undefined &&
          value < schema.minimum
        ) {
          invalidInput(
            `${name}'s '${key}' must be at least ${schema.minimum}.`,
          );
        }
        if (
          typeof value === 'number' &&
          schema.maximum !== undefined &&
          value > schema.maximum
        ) {
          invalidInput(`${name}'s '${key}' must be at most ${schema.maximum}.`);
        }
        if (schema.enum && !schema.enum.includes(value as string | number)) {
          invalidInput(
            // Names the choices, not the value: the value already has the right type, and is not echoed.
            `${name}'s '${key}' must be one of ${schema.enum.join(', ')}.`,
          );
        }
      }
      return { request: definition.create(input) };
    },
    // Built in `validate`, so a refusal from `create` is an input error; carried to here as `request`.
    createRequest: (validated) => validated['request'],
  };
}

/**
 * An operation on one open session, taking only its id: `{ session: string }`, required. The commonest
 * shape in a tool that keeps sessions (close, get, restart, list what is in it).
 */
export function defineSessionOperation(
  name: string,
  kind: ToolOperationKind,
  summary: string,
  create: (session: string) => unknown,
): ToolOperationDescriptor {
  return defineOperation({
    name,
    kind,
    summary,
    properties: { session: { type: 'string', minLength: 1 } },
    required: ['session'],
    create: (input) => create(input['session'] as string),
  });
}
