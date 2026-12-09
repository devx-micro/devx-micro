import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  type Type,
} from '@nestjs/common';

import type { CqrsToolRuntime } from '@devx-micro/app-runtime';

import { unwrap } from './http';

/** The injection token an {@link createOperationsController} controller reads its runtime from. */
export const TOOL_RUNTIME = Symbol.for('@devx-micro/app-http.runtime');

/** The routes an operations controller serves. */
export interface OperationsController {
  /** `GET <path>/help`: every operation's name, kind and summary. */
  help(): { operations: ReturnType<CqrsToolRuntime['listOperations']> };
  /** `POST <path>/ops/:operation`: runs it with the JSON body as input, answered as {@link unwrap} says. */
  dispatch(operation: string, body: unknown): Promise<unknown>;
}

/**
 * A controller that serves every operation over one route, the HTTP counterpart of the CLI and the
 * sidecar: `GET <path>/help` and `POST <path>/ops/:operation`. It reads the runtime from
 * {@link TOOL_RUNTIME}, which the application's module provides.
 *
 * A body that is not a JSON object is run as no input, so the operation's own validation answers it.
 *
 * @param path The controller's path, usually the application's name.
 */
export function createOperationsController(
  path: string,
): Type<OperationsController> {
  @Controller(path)
  class ToolOperationsController implements OperationsController {
    // 🔴 Named with @Inject: a bundled build may carry no decorator metadata to infer it from.
    constructor(
      @Inject(TOOL_RUNTIME) private readonly runtime: CqrsToolRuntime,
    ) {}

    @Get('help')
    help() {
      return { operations: this.runtime.listOperations() };
    }

    @Post('ops/:operation')
    @HttpCode(200)
    async dispatch(
      @Param('operation') operation: string,
      @Body() body: unknown,
    ): Promise<unknown> {
      const input =
        body && typeof body === 'object' && !Array.isArray(body)
          ? (body as Record<string, unknown>)
          : {};
      return unwrap(await this.runtime.dispatch(operation, input));
    }
  }
  return ToolOperationsController;
}
