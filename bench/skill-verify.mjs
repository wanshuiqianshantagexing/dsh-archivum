// 外部技能卡复现验证：跑 N 次任务，计算成功率并给出可回填的证据。
// 用法: node bench/skill-verify.mjs --task "题目" --expect "正则" [--runs 5] [--profile bench2] [--card id]
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
const args = process.argv.slice(2)
const opt = (name, fallback) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : fallback }
const task = opt('task', '')
const expect = opt('expect', '')
const runs = Math.max(1, Math.min(10, Number(opt('runs', '5')) || 5))
const profile = opt('profile', 'bench2')
const card = opt('card', '')
if (task === '' || expect === '') { console.error('需要 --task 和 --expect'); process.exit(2) }
const results = []
for (let i = 1; i <= runs; i += 1) {
  const started = Date.now()
  let out = ''
  try { out = execFileSync('dsh', ['--profile', profile, task], { encoding: 'utf8', timeout: 420000, env: { ...process.env } }) } catch (error) { out = String(error?.stdout ?? '') }
  const ok = new RegExp(expect).test(out)
  results.push({ run: i, ok, ms: Date.now() - started, chars: out.length })
  console.log(`run${i} ${ok ? 'OK' : 'FAIL'} ${(Date.now() - started) / 1000}s ${out.length}ch`)
}
const okCount = results.filter((r) => r.ok).length
const avg = Math.round(results.reduce((sum, r) => sum + r.ms, 0) / results.length)
console.log(`evidence=${okCount}/${runs} avg=${(avg / 1000).toFixed(0)}s card=${card || '-'}`)
const skillRoot = process.env.DSH_ARCHIVUM_ROOT || '/root/.dsh/archivum'
const envHash = createHash('sha1').update(String(skillRoot) + '|' + process.version + '|' + String(process.env.DSH_WM_CAP ?? '4') + '|' + (process.env.DSH_ARCHIVUM_TOOLS === 'full' ? 'full' : 'core')).digest('hex').slice(0, 12)
const record = { card, task, expect, runs, okCount, evidence: okCount + '/' + runs, avgMs: avg, envHash, at: Date.now(), results }
const path = '/root/.dsh/archivum/skill-evidence.jsonl'
try { fs.appendFileSync(path, JSON.stringify(record) + '\n') } catch {}
