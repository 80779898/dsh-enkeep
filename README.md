# dsh-enkeep

Enkeep extends the DeepSeek Harness (DSH) Web UI with a custom left column,
session/requirement tools, header controls, and small quality-of-life additions.
It is a plugin **bundle** for DSH 0.3.

## Features

- **Custom left column** — takes over the official sidebar's child seats and
  shows the activity list, conversation row actions, and workspace / prompts /
  skills tabs. A footer button (and the settings page) switches back to the
  official sidebar.
- **Chat width** — switch between the native narrow column and a wide,
  adaptive column.
- **Header** — workspace-prefixed title and a single-row header with tabs. These
  are layout takeovers of official DOM and therefore only apply in Enkeep
  sidebar mode (`sidebarMode: enkeep`); in official mode the native header is
  left untouched.
- **Stats row relocation (opt-in)** — `statsInHeader` pins the composer's stats
  row into the header band. It is **off by default**, so the row stays in its
  native place under the composer; turning it on also requires Enkeep sidebar
  mode, because it positions official DOM by measurement.
  the common-words / prompt / skill entry points.
- **Last-prompt bar** — above the composer, the current conversation's last
  instruction follows a subtly tinted metadata segment (working directory,
  conversation title, Git branch) in the same row; the two full-height segments
  are distinguished only by background colour (no colon, per-field labels or
  chips). Branch data comes from the optional Forge panel and is omitted when
  unavailable; metadata and instruction share the instruction text colour. The
  hover copy button still copies only the instruction.
- **Persistent requirements** — a conversation-scoped projection and a global
  list, editable from the composer and via the `requirement` model tool;
  carry the current conversation's requirements into a new conversation or
  copy them to the global list with duplicate skipping; each list row can
  also copy its requirement text to the clipboard.
- **Dark-text tone** — `default`, `soft`, and `dim` text colour levels for the
  plugin's own surfaces; light mode is unchanged.
- **Optional integrations** — git-panel split handle and Mermaid diagram fit
  (inert when those plugins are absent).
- **Settings** — a tabbed settings page and a center-column panel.

See [docs/DETAIL.md](docs/DETAIL.md) for user-facing behaviour and limitations.

## Install

```sh
dsh plugin --profile web add github:80779898/dsh-enkeep#<commit-sha>
```

Pin the commit you actually verified. The bare form
(`github:80779898/dsh-enkeep`) installs whatever is at the branch head, so two
installs of the same command can differ.

Verify the composed layer before starting:

```sh
dsh --profile web --dump-config
```

No build approval is needed: this is plain JavaScript with no `prepare` script.
After installing, refresh the web page. If the host part or a dependency changed
and the plugin has not been reloaded by the running DSH, follow the current DSH
reload/restart procedure.

The enabled profile is `web` by default; adjust `--profile` if you use a
different one.

## Compatibility

- DSH: `>=0.3.0-rc.2 <0.4.0-0` (see `engines.dsh`)
- Current compatibility baseline: DSH `0.3.0-rc.2`, Web profile
- Plugin version: `0.3.2`
- No required third-party plugins; git-panel and Mermaid integration are
  optional styling hooks.

Upgrade anchors, 0.3 contract changes, and the browser self-check are documented
in [docs/UPGRADE-ADAPTATION.md](docs/UPGRADE-ADAPTATION.md).

## Structure

```
dsh-enkeep/
├── package.json               # bundle manifest, engines, client entry
├── cordis.patch.yml           # inserts the enkeep plugin row
├── index.js                   # Host entry: Config, words/state/skills routes
├── requirements.js            # requirements: projection, files, tool, routes
├── state.js                   # embedded pinned-session state store
├── client.js                  # browser UI (styles, slots, components)
├── locale/                    # plugin metadata (en / zh)
├── test/                      # Node tests
├── docs/
│   ├── DETAIL.md              # plugin detail page
│   └── UPGRADE-ADAPTATION.md  # upgrade guide and self-check
├── icon.svg
└── .gitignore
```

`packages/orchestrate` is a separate sub-package and is not part of the root
bundle or its `files` list.

## Development

```sh
node --check index.js requirements.js client.js state.js
node --test test/requirements-section.test.mjs
npm pack --dry-run
git diff --check
```

For a local build, package with `npm pack` and install the resulting tarball;
do not copy `client.js` or other files into the profile's `node_modules` by
hand. Use a new version and tarball filename for each update to avoid pnpm
reusing a stale extraction.

Data written by the plugin lives under `$DSH_HOME` (`~/.dsh` by default):
`dsh-enkeep-words.json`, `dsh-enkeep-state.json`, and
`dsh-enkeep-requirements.json`. All management routes retain the host's default
authentication and require an owner Peer; they are not anonymous endpoints.

## Reference

- DSH repository: https://github.com/deepseek-ai/deepseek-harness
- DSH docs: https://deepseek-harness.github.io/deepseek-harness/
