/**
 * Minimal browser half, hand-written in the exact shape the dsh client module
 * loader expects. Production plugins should generate this wrapper with
 * esbuild/tsdown instead of writing it by hand.
 *
 * Contract:
 *   - `id` MUST equal package.json `name`.
 *   - the factory returns the module exports (`inject`, `apply`).
 *   - only the platform module table is require-able (react, @deepseek-ai/*,
 *     dsh-client-*), everything else must be bundled in.
 *
 * Register this file as `exports["./client"]` and declare:
 *   "dsh": { "client": { "platform": "web", "inject": [...] } }
 */
window.__ModuleLoader__.load({
  id: 'dsh-hello-bundle',
  factory: (require) => {
    const React = require('react')
    const module = { exports: {} }
    module.exports.inject = ['slots']

    module.exports.apply = (ctx) => {
      // A slot must already be declared by a first-party package; wrap the
      // registration in slots.inject so it waits for that declaration.
      ctx.slots.inject('conversation.input.right', () =>
        ctx.slots.register({
          name: 'conversation.input.right',
          id: 'dsh-hello-bundle',
          order: 200,
          label: 'Hello bundle',
        }, (props) =>
          React.createElement('button', {
            type: 'button',
            title: 'Insert the hello_bundle example prompt',
            onClick: () => props.inputActions?.setDraft('Use the hello_bundle tool to greet Ada.'),
          }, 'Hello')))
    }

    return module.exports
  },
})
