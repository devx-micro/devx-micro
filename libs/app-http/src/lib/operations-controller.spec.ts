import 'reflect-metadata';

import { HttpException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';

import { CqrsToolRuntime, type ToolBus } from '@devx-micro/app-runtime';

import {
  TOOL_RUNTIME,
  createOperationsController,
} from './operations-controller';

const bus: ToolBus = {
  execute: async (request) => ({
    echoed: (request as { value?: unknown }).value ?? null,
  }),
};

const runtime = new CqrsToolRuntime({
  commandBus: bus,
  queryBus: bus,
  operations: [
    {
      name: 'note.echo',
      summary: 'Echo a value',
      kind: 'query',
      createRequest: (input) => ({ value: input['value'] }),
    },
  ],
});

describe('createOperationsController', () => {
  const Controller = createOperationsController('notes');
  const controller = new Controller(runtime);

  it('is a controller at the given path, injecting the runtime by its token', () => {
    expect(Reflect.getMetadata(PATH_METADATA, Controller)).toBe('notes');
    expect(Reflect.getMetadata('self:paramtypes', Controller)).toEqual([
      { index: 0, param: TOOL_RUNTIME },
    ]);
  });

  it('lists the operations for help', () => {
    expect(controller.help()).toEqual({
      operations: [
        { name: 'note.echo', kind: 'query', summary: 'Echo a value' },
      ],
    });
  });

  it('runs an operation with the body as input', async () => {
    await expect(
      controller.dispatch('note.echo', { value: 'hi' }),
    ).resolves.toEqual({
      echoed: 'hi',
    });
  });

  it('runs a body that is not an object as no input', async () => {
    await expect(controller.dispatch('note.echo', ['hi'])).resolves.toEqual({
      echoed: null,
    });
    await expect(controller.dispatch('note.echo', undefined)).resolves.toEqual({
      echoed: null,
    });
  });

  it('answers an unknown operation with a 404', async () => {
    const error = await controller
      .dispatch('note.nothing', {})
      .catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(404);
  });
});
