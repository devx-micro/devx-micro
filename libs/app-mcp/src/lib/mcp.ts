import type { Readable, Writable } from 'node:stream';

import type { CqrsToolRuntime, ToolEnvelope } from '@devx-micro/app-runtime';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from '@modelcontextprotocol/sdk/types.js';

/**
 * What a server lets an agent do.
 *
 * 🔴 **`read` offers the queries only, and is what a server should start as.** A query changes nothing,
 * so an agent can call one without a person watching; a command is offered only when whoever starts the
 * server says so (`write`).
 */
export type McpTier = 'read' | 'write';

/** How a server names itself to its client, and what it offers. */
export interface McpServerOptions {
  /** The server's name, as the client shows it. */
  readonly name: string;
  /** The server's version, as the client shows it. */
  readonly version: string;
  /** `read` (queries only) unless given. */
  readonly tier?: McpTier;
  /**
   * The sentence a refused command ends with, saying how to allow it, such as
   * `"Start the server with --mcp-write to allow it."`. Without it the refusal says only that the server
   * offers queries.
   */
  readonly writeHint?: string;
}

/** The part of a {@link CqrsToolRuntime} the server uses. */
export type McpRuntime = Pick<CqrsToolRuntime, 'listTools' | 'dispatch'>;

const textResult = (text: string, isError = false): CallToolResult => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError } : {}),
});

/**
 * An envelope as a tool's result: the data of a `success`, the status and data of an `incomplete` run
 * (so an agent can resume it), and the code and message of an `error`, which is marked as one.
 */
export function toolResult(envelope: ToolEnvelope): CallToolResult {
  switch (envelope.status) {
    case 'success':
      return textResult(JSON.stringify(envelope.data ?? {}));
    case 'incomplete':
      return textResult(
        JSON.stringify({ status: 'incomplete', data: envelope.data ?? {} }),
      );
    default:
      return textResult(
        JSON.stringify({
          code: envelope.error?.code,
          message: envelope.error?.message,
        }),
        true,
      );
  }
}

/**
 * An MCP server whose tools are the runtime's operations: those {@link CqrsToolRuntime.listTools} lists,
 * which are the ones that declare an input schema.
 *
 * Each tool carries the operation's summary as its description, its schema, and `readOnlyHint` for a
 * query. Under the `read` tier a command is neither listed nor run: calling one is answered with a
 * refusal, not an error of the protocol, so the agent can tell the person what to change.
 */
export function createMcpServer(
  runtime: McpRuntime,
  options: McpServerOptions,
): Server {
  const tier = options.tier ?? 'read';
  const tools = runtime.listTools();
  const offered = new Map(
    tools
      .filter((tool) => tier === 'write' || tool.kind === 'query')
      .map((tool) => [tool.name, tool]),
  );
  const server = new Server(
    { name: options.name, version: options.version },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...offered.values()].map((tool) => ({
      name: tool.name,
      description: tool.summary,
      inputSchema: tool.inputSchema as {
        type: 'object';
        properties?: Record<string, object>;
        required?: string[];
      },
      annotations: { readOnlyHint: tool.kind === 'query' },
    })),
  }));

  server.setRequestHandler(
    CallToolRequestSchema,
    async ({ params }): Promise<CallToolResult> => {
      const { name } = params;
      if (!offered.has(name)) {
        const known = tools.some((tool) => tool.name === name);
        const refusal = [
          `'${name}' changes things, and this server offers queries only.`,
          options.writeHint,
        ]
          .filter(Boolean)
          .join(' ');
        return textResult(
          known ? refusal : `There is no tool '${name}'.`,
          true,
        );
      }
      return toolResult(await runtime.dispatch(name, params.arguments ?? {}));
    },
  );

  return server;
}

/**
 * Serves {@link createMcpServer} over stdio until the input ends, then closes it.
 *
 * ⚠️ The output carries the protocol, so nothing else may be written to it while this runs: log to stderr.
 */
export async function serveMcp(
  runtime: McpRuntime,
  options: McpServerOptions,
  input: Readable = process.stdin,
  output: Writable = process.stdout,
): Promise<void> {
  const server = createMcpServer(runtime, options);
  const ended = new Promise<void>((resolve) => {
    input.once('end', resolve);
    input.once('close', resolve);
  });
  await server.connect(new StdioServerTransport(input, output));
  await ended;
  await server.close();
}
