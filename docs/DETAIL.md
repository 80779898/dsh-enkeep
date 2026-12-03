# Enkeep

A custom left column for the activity list, plus a chat-width control, for DSH Web with no dependency on other plugins.

## What it does

- **Chat width toggle** — switch between the native chat column (capped at 920px) and a wide layout that removes the cap and adapts to the available column (640px floor). Configured via `chatWidth` (`narrow` / `wide`).
- **Custom left column** — the activity list (conversations, workspaces, dispatch panel) takes over the sidebar's browsing area instead of a floating strip. Only the `sidebar.workspaces` seat is shadowed, so the official sidebar shell stays: its top collapse/widen control and its bottom settings entry are the native ones. Switch between **Enkeep** and **official** sidebar modes with the header button or the Enkeep settings page (`sidebarMode`, default: `enkeep`); official mode keeps a small footer action that switches back.

## Install

```sh
dsh plugin --profile web add github:80779898/dsh-enkeep#<commit-sha>
```

Plain JavaScript with no `prepare` script, so no build approval is needed.

## Settings

Open **Settings → Enkeep** to toggle:
- `Left column mode` (`sidebarMode`: Enkeep / official, default: Enkeep)
- `Wide chat column`

Settings are stored in the profile's plugin config as volatile fields and survive restarts.

## Compatibility

Requires DSH `^0.2.1-rc.2` (see `engines.dsh`).

## Limitations

- The wide layout overrides the internal CSS variable `--dsh-chat-content-width`. It works on 0.2.1-rc.2 but depends on an internal variable name; a future DSH release may rename it.
- In Enkeep sidebar mode the official panel rows are hidden, so the standalone scheduled-task manager panel has no sidebar entry; switch to official mode or use the per-session schedule control instead.
