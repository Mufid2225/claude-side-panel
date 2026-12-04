# Session Side Panel

A Claude Code plugin that opens a right-hand pane in terminal sessions. It shows the current session ID, completed-turn count, last-turn duration and model, accumulated input/output/cache-read tokens, cache-hit percentage, connected MCP servers, built-in tool count, agents, and workspace/repository names. Use `/sidepanel` to reopen it after closing.

## Install

Requires Claude Code with terminal side panes. From Claude Code, add the repository as a marketplace and install the plugin at user scope:

```sh
git clone https://github.com/Mufid2225/claude-side-panel.git
claude plugin marketplace add C:/path/to/session-side-panel
claude plugin install session-side-panel@session-side-panel-local --scope user
```

Then run `/reload-plugins`. The plugin opens its pane automatically when a new terminal session starts; narrow terminals keep the pane unplaced until there is enough room. It does not modify `~/.claude/settings.json` directly — the CLI records the plugin there when you install at user scope.

To undo the user-scope install:

```sh
claude plugin uninstall session-side-panel@session-side-panel-local
claude plugin marketplace remove session-side-panel-local
```

## Development

The pane is one hooks module, `hooks/register.tsx`, registered through `hooks/hooks.json`. It keeps session totals in the plugin-scoped atom `session-side-panel/stats` and re-renders on `ui.render` for the `Pane` component. The type contract for the atom lives in `types/index.d.ts`.

## License

MIT — see [LICENSE](LICENSE).

