import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { SessionStats } from '../types'

const PANE = 'session-side-panel'
const stats = atom({ plugin: 'session-side-panel', key: 'stats' } as const, {} as SessionStats, {
  shape: 'stats-1',
})

const MAX_MCP_WIDE = 12
const MAX_MCP_NARROW = 8
const MAX_AGENTS = 4

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`
  return String(n)
}

function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes >= 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  if (minutes >= 1) return `${minutes}m`
  return `${Math.floor(ms / 1000)}s`
}

/** Cuts to `max` cells by code point, marking it with an ellipsis. */
function clip(text: string, max: number): string {
  if (max <= 0) return ''
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, Math.max(1, max - 1)).join('')}…`
}

/** `mcp__my_server__get_issue` → `my_server`; server names take underscores, tool names rarely do. */
function mcpServerOf(name: string): string | undefined {
  if (!name.startsWith('mcp__')) return undefined
  const end = name.lastIndexOf('__')
  return end > 5 ? name.slice(5, end) : undefined
}

/** A failed call must not take the pane down with it. */
function settle<T>(promise: Promise<T>, empty: T): Promise<T> {
  return promise.catch(() => empty)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'sidepanel',
      description: 'Open the session side panel (stats, MCP servers, agents)',
    })

    if (e.surface === 'terminal') {
      const opened = await $.ui.open({ id: PANE, title: 'Session', columns: 44 })
      if (!opened.isPlaced) $.ui.log(`session-side-panel: ${opened.reason}`)
    }

    return next(e)
  })

  on('command.run', { command: 'sidepanel' }, async ($, e, next) => {
    await $.ui.open({ id: PANE, title: 'Session', columns: 44 })
    return { text: 'Side panel opened.' }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const ran = await next(e)

    try {
      const usage = e.usage
      if (usage) {
        await update($, stats, s => ({
          ...s,
          inputTokens: (s.inputTokens ?? 0) + usage.input_tokens,
          outputTokens: (s.outputTokens ?? 0) + usage.output_tokens,
          cacheReadTokens: (s.cacheReadTokens ?? 0) + usage.cache_read_input_tokens,
          cacheCreationTokens: (s.cacheCreationTokens ?? 0) + usage.cache_creation_input_tokens,
          lastModel: usage.model,
        }))
      }
      await update($, stats, s => ({ ...s, turns: (s.turns ?? 0) + 1, lastDurationMs: e.durationMs }))
    } catch {
      // A denied or failed state write costs the counts, never the turn.
    }
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const body = e.props.bodyColumns
    const inner = Math.max(8, body - 2)
    const [saved, tools, agents, cwd, repo, sessionId] = await Promise.all([
      settle(read($, stats), {} as SessionStats),
      settle($.tool.list(), []),
      settle($.agent.list(), []),
      settle($.session.cwd(), ''),
      settle($.session.repo(), null),
      settle($.session.id(), ''),
    ])

    const servers = [...new Set(tools.map(t => mcpServerOf(t.name)).filter(Boolean))] as string[]
    const builtins = tools.filter(t => !t.mcp).length
    const inTokens = saved.inputTokens ?? 0
    const outTokens = saved.outputTokens ?? 0
    const cacheTokens = saved.cacheReadTokens ?? 0
    const cacheWritten = saved.cacheCreationTokens ?? 0
    // Every prompt token is uncached input, cache writes, or cache reads.
    const promptTokens = inTokens + cacheWritten + cacheTokens
    const cacheHit = promptTokens > 0 ? Math.round((cacheTokens / promptTokens) * 100) : undefined
    const shownServers = servers.slice(0, body > 40 ? MAX_MCP_WIDE : MAX_MCP_NARROW)
    const shownAgents = agents.slice(0, MAX_AGENTS)

    const INK = '#c0caf5'
    const HEAD = '#7aa2f7'
    const LABEL = '#565f89'
    const GOOD = '#9ece6a'
    const head = (text: string) => <Text bold color={HEAD}>{clip(text, inner)}</Text>
    const dim = (text: string) => <Text dimColor color={LABEL}>{clip(text, inner)}</Text>
    const row = (label: string, value: string) => {
      const l = clip(label, inner)
      const v = clip(value, Math.max(1, inner - l.length - 1))
      return (
        <Box flexDirection="row" justifyContent="space-between">
          <Text color={LABEL}>{l}</Text>
          <Text color={INK}>{v}</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" paddingX={1} width={body} minHeight={e.props.scroll.bodyRows} overflow="hidden" backgroundColor="#1a1b26">
        {head('Session')}
        {row('turns', String(saved.turns ?? 0))}
        {row('id', sessionId.slice(-8) || '-')}
        {row('last turn', saved.lastDurationMs != null ? formatDuration(saved.lastDurationMs) : '-')}
        {row('model', saved.lastModel || '-')}
        {dim('')}
        {head('Tokens this session')}
        {row('in', formatTokens(inTokens))}
        {row('out', formatTokens(outTokens))}
        {row('cache read', formatTokens(cacheTokens))}
        {cacheHit !== undefined && row('cache hit', `${cacheHit}%`)}
        {dim('')}
        {head(`MCP servers (${servers.length})`)}
        {servers.length === 0 && dim('none connected')}
        {shownServers.map(server => (
          <Text key={server} color={GOOD}>{clip(`• ${server}`, inner)}</Text>
        ))}
        {servers.length > shownServers.length && dim(`+${servers.length - shownServers.length} more`)}
        {row('built-in tools', String(builtins))}
        {dim('')}
        {head(`Agents (${agents.length})`)}
        {agents.length === 0 && dim('none this session')}
        {shownAgents.map(agent => (
          <Text key={agent.id} color={INK}>{clip(agent.description || agent.id, inner)}</Text>
        ))}
        {dim('')}
        {head('Workspace')}
        {row('cwd', cwd.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '-')}
        {row('repo', repo ? (repo.name || repo.root.replace(/\\/g, '/').split('/').filter(Boolean).pop() || '-') : 'not a repo')}
        {dim('')}
        <Box flexGrow={1} />
        {dim('ctrl+x x closes • /sidepanel reopens')}
      </Box>
    )
  })
}
