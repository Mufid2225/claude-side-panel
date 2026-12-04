import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { SessionStats } from '../types'

const PANE = 'session-side-panel'
const stats = atom({ plugin: 'session-side-panel', key: 'stats' } as const, {} as SessionStats, {
  shape: 'stats-1',
})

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

/** `mcp__firecrawl__firecrawl_scrape` → `firecrawl`; built-in tools aren't MCP servers. */
function mcpServerOf(name: string): string | undefined {
  const match = /^mcp__([^_]+)__/.exec(name)
  return match?.[1]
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

    if (e.usage) {
      await update($, stats, s => ({
        ...s,
        inputTokens: (s.inputTokens ?? 0) + e.usage!.input_tokens,
        outputTokens: (s.outputTokens ?? 0) + e.usage!.output_tokens,
        cacheReadTokens: (s.cacheReadTokens ?? 0) + e.usage!.cache_read_input_tokens,
        lastModel: e.usage!.model,
      }))
    }
    await update($, stats, s => ({ ...s, turns: (s.turns ?? 0) + 1, lastDurationMs: e.durationMs }))
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const body = e.props.bodyColumns
    const [saved, tools, agents, cwd, repo, sessions] = await Promise.all([
      read($, stats),
      $.tool.list(),
      $.agent.list(),
      $.session.cwd(),
      $.session.repo(),
      $.session.id(),
    ])

    const servers = [...new Set(tools.map(t => mcpServerOf(t.name)).filter(Boolean))] as string[]
    const builtins = tools.filter(t => !t.mcp).length
    const inTokens = saved.inputTokens ?? 0
    const outTokens = saved.outputTokens ?? 0
    const cacheTokens = saved.cacheReadTokens ?? 0
    const totalIn = inTokens + cacheTokens
    const cacheHit = totalIn > 0 ? Math.round((cacheTokens / totalIn) * 100) : undefined

    const INK = '#c0caf5'
    const HEAD = '#7aa2f7'
    const LABEL = '#565f89'
    const GOOD = '#9ece6a'
    const head = (text: string) => <Text bold color={HEAD}>{text}</Text>
    const dim = (text: string) => <Text dimColor color={LABEL}>{text}</Text>
    const row = (label: string, value: string) => (
      <Box flexDirection="row" justifyContent="space-between">
        <Text color={LABEL}>{label}</Text>
        <Text color={INK}>{value}</Text>
      </Box>
    )

    return (
      <Box flexDirection="column" paddingX={1} width={body} minHeight={e.props.scroll.bodyRows} overflow="hidden" backgroundColor="#1a1b26">
        {head('Session')}
        {row('turns', String(saved.turns ?? 0))}
        {row('id', sessions.slice(-8))}
        {row('last turn', saved.lastDurationMs ? formatDuration(saved.lastDurationMs) : '-')}
        {row('model', saved.lastModel ?? '-')}
        {dim('')}
        {head('Tokens this session')}
        {row('in', formatTokens(inTokens))}
        {row('out', formatTokens(outTokens))}
        {row('cache read', formatTokens(cacheTokens))}
        {cacheHit !== undefined && row('cache hit', `${cacheHit}%`)}
        {dim('')}
        {head(`MCP servers (${servers.length})`)}
        {servers.length === 0 && dim('none connected')}
        {servers.slice(0, body > 40 ? 12 : 8).map(server => (
          <Text key={server} color={GOOD}>• {server}</Text>
        ))}
        {servers.length > 12 && dim(`+${servers.length - 12} more`)}
        {row('built-in tools', String(builtins))}
        {dim('')}
        {head(`Agents (${agents.length})`)}
        {agents.length === 0 && dim('none this session')}
        {agents.slice(0, 4).map(agent => (
          <Text key={agent.id} color={INK}>{agent.description ? `${agent.description}` : agent.id}</Text>
        ))}
        {dim('')}
        {head('Workspace')}
        {row('cwd', cwd.replace(/\\/g, '/').split('/').pop() ?? cwd)}
        {row('repo', repo ? (repo.name ?? repo.root.replace(/\\/g, '/').split('/').pop() ?? '-') : 'not a repo')}
        {dim('')}
        <Box flexGrow={1} />
        {dim('ctrl+x x closes • /sidepanel reopens')}
      </Box>
    )
  })
}
