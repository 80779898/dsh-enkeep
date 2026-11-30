/**
 * Minimal DSH bundle host half.
 *
 * A plugin is a module exporting `name`, optional `inject`, and `apply`.
 * Everything registered through `ctx` is an effect: it disappears when the
 * plugin unloads. Keep the tool body and its output contract honest — the
 * model sees `description` + `parameters`, and receives `output.render`.
 */

import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'dsh-hello-bundle'

/** Required services are ready before `apply` runs. */
export const inject = ['tools']

export function apply(ctx) {
  ctx.tools.register(defineTool({
    name: 'hello_bundle',
    description: 'Say hello from the dsh-hello-bundle example plugin.',
    parameters: {
      name: {
        type: 'string',
        required: true,
        description: 'Who to greet.',
      },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // Forward cancellation for anything that can wait.
      exec.signal.throwIfAborted()
      return `Hello, ${args.name}! (from dsh-hello-bundle)`
    },
  }))
}
