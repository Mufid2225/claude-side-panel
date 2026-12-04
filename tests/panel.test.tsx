import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'session-side-panel',
  component: 'Pane',
  requestId: 'session-side-panel',
  surface: 'terminal',
} as const

// Props the engine passes a docked pane; bodyColumns is the room it gets.
const props = (bodyColumns: number, bodyRows = 20) => ({
  title: 'Session',
  isFocused: false,
  bodyColumns,
  placement: 'dock',
  scroll: { offset: 0, bodyRows },
  view: {},
}) as const

type Stub = (event: string, answer: unknown) => void

// Every call the pane makes, answered as the engine would. Tests override what
// they care about; the rest stands in for an empty session.
function engine(on: Stub, overrides: Record<string, unknown> = {}) {
  const answers: Record<string, unknown> = {
    'command.register': { value: { command: 'sidepanel' } },
    'ui.open': { value: { isPlaced: true } },
    'tool.list': { value: [] },
    'agent.list': { value: [] },
    'session.cwd': { value: '/work/app' },
    'session.repo': { value: null },
    'session.id': { value: 'abcdef123456' },
    ...overrides,
  }
  for (const [event, answer] of Object.entries(answers)) on(event, () => answer)
}

test('a server name with underscores is found in an MCP tool name', async ($, on) => {
  engine(on, {
    'tool.list': { value: [{ name: 'mcp__my_server__get_issue', description: '', mcp: true }] },
  })

  const ui = await $.ui.mount({ ...PANE, props: props(44) })
  expect(((await ui.find({ type: 'Text', text: '• my_server' }))?.text) ?? '').toContain('• my_server')
  await ui.unmount()
})

test('long values are clipped to the pane width instead of wrapping', async ($, on) => {
  const long = 'x'.repeat(120)
  engine(on, {
    'session.cwd': { value: `/work/${long}` },
    'session.id': { value: long },
    'agent.list': { value: [{ id: 'a1', description: long, type: 'worker', status: 'running' }] },
    'tool.list': { value: [{ name: `mcp__${long}__tool`, description: '', mcp: true }] },
  })

  const width = 24
  const ui = await $.ui.mount({ ...PANE, props: props(width) })
  const texts = await ui.findAll({ type: 'Text' })
  for (const text of texts) {
    expect(typeof text.text === 'string' ? text.text.length : 0).toBeLessThanOrEqual(width)
  }
  await ui.unmount()
})

test('the "+N more" hint matches what bodyColumns leaves off', async ($, on) => {
  const servers = Array.from({ length: 10 }, (_, i) => ({ name: `mcp__s${i}__tool`, description: '', mcp: true }))
  engine(on, { 'tool.list': { value: servers } })

  // Narrow (30 > 40 is false): eight servers fit, two are left over.
  const ui = await $.ui.mount({ ...PANE, props: props(30) })
  expect(((await ui.find({ type: 'Text', text: '+2 more' }))?.text) ?? '').toContain('+2 more')
  await ui.unmount()
})

test('a failing probe leaves the pane drawn, not blank', async ($, on) => {
  engine(on, {
    'tool.list': { deny: 'boom' },
    'session.repo': { deny: 'boom' },
  })

  const ui = await $.ui.mount({ ...PANE, props: props(44) })
  expect(((await ui.find({ type: 'Text', text: 'Session' }))?.text) ?? '').toContain('Session')
  expect(((await ui.find({ type: 'Text', text: 'none connected' }))?.text) ?? '').toContain('none connected')
  await ui.unmount()
})

test('an empty cwd and session id read as a dash, not a blank row', async ($, on) => {
  engine(on, {
    'session.cwd': { value: '' },
    'session.id': { value: '' },
  })

  const ui = await $.ui.mount({ ...PANE, props: props(44) })
  const dashes = await ui.findAll({ type: 'Text', text: '-' })
  expect(dashes.length).toBeGreaterThanOrEqual(2)
  await ui.unmount()
})

test('cache creation counts as prompt input when the hit rate is read', async ($, on) => {
  engine(on)
  on('turn.complete', () => ({ text: '' }))

  // 100 uncached + 300 written-to-cache are all prompt input; 600 were served by it.
  await $.turn.complete({
    answer: '',
    durationMs: 1200,
    isAborted: false,
    turnId: 't1',
    reason: 'answer',
    usage: { model: 'claude-sonnet-5-5', input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 600, cache_creation_input_tokens: 300 },
  })

  const ui = await $.ui.mount({ ...PANE, props: props(44) })
  // 600 / (100 + 300 + 600) = 60%
  expect(((await ui.find({ type: 'Text', text: '60%' }))?.text) ?? '').toContain('60%')
  await ui.unmount()
})
