// 工具注册回归：防止"某个工具悄悄没注册"这类线上事故（2026-11-30 新会话自测抓到过）。
import { pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const tools = []
const ctx = {
  tools: { register(def) { tools.push(def.name); return () => {} } },
  systemPrompt: { section() { return () => {} } },
  on() { return () => {} },
  effect(fn) { fn(); return () => {} },
  inject() { return () => {} },
}
const mod = await import(pathToFileURL(join(here, '../lib/index.js')).href + '?t=' + Math.random())
mod.apply(ctx, { root: join(here, '.tools-root'), backfillSessions: 0, encode: false, autoCapture: false })

const expected = [
  'memory_save', 'memory_recall', 'memory_consolidate', 'tuning_report', 'memory_reflect', 'memory_stats', 'memory_forget',
  'group_post', 'group_read', 'group_list', 'group_intent', 'group_intents', 'group_done',
  'group_role', 'bot_register', 'bot_list', 'bot_remove', 'group_tune',
  'expert_rebuild', 'expert_list', 'expert_route', 'expert_stats', 'brain_mode',
  'plan_submit', 'plan_read', 'plan_vote', 'plan_directive', 'plan_aggregate',
  'protocol_list', 'protocol_request', 'protocol_read',
]
if (process.env.DSH_ARCHIVUM_TOOLS !== 'full') {
  const core = ['memory_save', 'memory_recall', 'expert_route', 'group_post', 'group_read', 'plan_read', 'brain_mode']
  expected.splice(0, expected.length, ...core)
}
const missing = expected.filter((name) => !tools.includes(name))
if (missing.length > 0) {
  console.error('缺少工具: ' + missing.join(', '))
  process.exit(1)
}
console.log('工具注册 OK：' + tools.length + ' 个（期望至少 ' + expected.length + ' 个）')
