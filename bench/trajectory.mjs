// 用 --json 事件流采集一次任务的轨迹，并生成经验卡草稿。
// 用法: node bench/trajectory.mjs <profile> "<task>"
import { execFileSync } from 'node:child_process'

const profile = process.argv[2] ?? 'headless'
const task = process.argv[3] ?? '读取 /tmp/diag/d2/lib/index.js 前 20 行，说明 apiToken 如何初始化'
const started = Date.now()
const raw = execFileSync('dsh', ['--profile', profile, '--json', task], { encoding: 'utf8', timeout: 420000 })
const events = raw.split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line) } catch { return undefined } }).filter(Boolean)
const calls = new Map()
const steps = []
for (const event of events) {
  if (event.type === 'tool_call') calls.set(event.callId, { tool: event.tool, input: event.input })
  if (event.type === 'tool_result') {
    const call = calls.get(event.callId) ?? {}
    steps.push({ tool: call.tool ?? '?', input: call.input ?? {}, status: event.status, result: String(event.result ?? '').slice(0, 160) })
  }
}
const usage = events.filter((e) => e.type === 'status' && e.usage).reduce((sum, e) => sum + (e.usage.totalTokens ?? 0), 0)
const ok = steps.filter((s) => s.status === 'ok' || s.status === 'completed')
const symptoms = steps.slice(0, 3).map((s) => `${s.tool}:${JSON.stringify(s.input).slice(0, 80)}`)
console.log(JSON.stringify({
  task,
  durationMs: Date.now() - started,
  tools: steps.length,
  okTools: ok.length,
  tokens: usage,
  steps,
  cardDraft: {
    symptom: task.slice(0, 100),
    steps: symptoms.length ? symptoms : ['无工具调用'],
    check: ok.length ? `${ok[0].tool} 成功返回（${ok[0].result.slice(0, 60)}）` : '未取得可复现判据',
    boundary: '同环境同版本',
    verdict: ok.length > 0 ? 'success' : 'failure',
  },
}, null, 2))
