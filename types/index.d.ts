export type SessionStats = {
  turns?: number
  lastDurationMs?: number
  lastModel?: string
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheCreationTokens?: number
}

declare module 'claude-code' {
  interface PluginState {
    'session-side-panel': { stats: Shaped<SessionStats> }
  }
}
