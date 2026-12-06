import { execFileSync } from 'node:child_process'
const q = '你可以读文件并调用工具。/tmp/diag/d2 仓库：每次重载后四个面板 403，根因+一行修复。'
function run(root) {
  const t0 = Date.now(); let raw = ''
  try { raw = execFileSync('dsh', ['--profile', 'bench2', '--json', q], { encoding: 'utf8', timeout: 420000, env: { ...process.env, DSH_ARCHIVUM_ROOT: root, DSH_ARCHIVUM_AUTOCAPTURE: 'off', DSH_ARCHIVUM_BACKFILL: '0' } }) } catch (e) { raw = String(e?.stdout ?? '') }
  const events = raw.split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l) } catch { return undefined } }).filter(Boolean)
  const calls = new Map(); let used = false
  for (const ev of events) {
    if (ev.type === 'tool_call') calls.set(ev.callId, ev.tool)
    if (ev.type === 'tool_result' && calls.get(ev.callId) === 'memory_recall' && /经验卡|403/.test(String(ev.result ?? ''))) used = true
  }
  return { ok: /token|持久化/.test(raw), used, ms: Date.now() - t0 }
}
let wins = 0
for (let i = 1; i <= 2; i += 1) {
  const a = run('/tmp/loop-with'); const b = run('/tmp/loop-without')
  const win = a.ok && a.ms < b.ms
  if (win) wins += 1
  console.log(`T${i} with=${a.ok?'OK':'FAIL'}/${(a.ms/1000).toFixed(0)}s recall=${a.used?'yes':'no'} without=${b.ok?'OK':'FAIL'}/${(b.ms/1000).toFixed(0)}s ${win?'WIN':'LOSE'}`)
}
console.log(`desc gate: ${wins}/2`)
