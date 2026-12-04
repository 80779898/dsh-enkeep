# Enkeep

A custom left column for the activity list, plus a chat-width control, for DSH Web with no dependency on other plugins.

## What it does

- **Chat width toggle** — switch between the native chat column (capped at 920px) and a wide layout that removes the cap and adapts to the available column (640px floor). Configured via `chatWidth` (`narrow` / `wide`).
- **Custom left column** — the activity list (conversations, their dispatched-session subtrees, workspaces) takes over the sidebar instead of a floating strip. Following ds-bot, the `sidebar` seat itself is never taken: we shadow its child seats — `sidebar.brand.mark`, `sidebar.brand.name` and `sidebar.workspaces` — so the whole column (logo, title, browsing area) is ours, while the official shell keeps drawing the frame and therefore keeps its native top collapse/widen control and its native bottom settings entry. Conversations stay on top; workspaces and skills share one tabbed area below it (tabs `工作区` / `技能`, workspaces selected by default, each tab labelled with its count, and the head's right-hand actions follow the active tab: new-workspace + settings, or refresh). The skills tab lists the skills the selected conversation can invoke (the same catalog the composer's `/` menu reads), with `全部 / 全局 / 当前项目` filter chips; clicking a skill inserts `/name` into the composer exactly like the slash menu does (two independent surfaces over the same official catalog). Skill rows that are backed by a file also carry three row actions on hover — copy the absolute path, view the rendered markdown, delete the skill behind a confirmation dialog that spells out whether it is a project-level or user-level skill; bundled platform skills have no file and therefore no actions. The viewer is not a dialog: it covers the chat column, the same surface the settings page takes over (measured from the layout's own centre column, so the sidebar stays usable and the box follows collapse/widen and window resizes). Its typography is taken from the app's own markdown design tokens (`--dsw-font-markdown-*`, `--dsw-alias-link`, `--dsw-alias-markdown-inline-code`), so headings, body text and inline code read exactly like a chat message; the text column is capped at 900px and centred inside the covered area, so a wide screen does not leave a narrow strip. The official new-session row is hidden and replaced by two of our own buttons (`助手对话` / `标准对话`). An assistant conversation shows its dispatched sessions as a subtree underneath it: selecting the row expands it, clicking that same row again collapses it (there is no separate caret), and clicking a dispatched session opens it while the parent row stays selected. One footer action, next to the settings entry, switches between **Enkeep** and **official** sidebar modes (`sidebarMode`, default: `enkeep`); in official mode the same button switches back.
- **Dark text tone** — in the dark theme the sidebar and the skill viewer would otherwise take DSH's near-white body colour (`#f9fafb`) on a near-black canvas, which reads harsher than the VS Code Dark Modern window next to it. `darkTextTone` (`default` / `soft` / `dim`) only changes the **text** colour of this plugin's own surfaces — `default` removes the override and inherits DSH's token, `soft` (the default) uses `#cccccc`, `dim` uses `#b9b9b9`. Backgrounds, hover, selection, borders, links, inline code and code blocks keep their design tokens, and the light theme is untouched. The value is written once to a `--enkeep-fg` root variable, so it reaches both the sidebar and the portalled viewer; a missing value falls back to `soft`.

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
