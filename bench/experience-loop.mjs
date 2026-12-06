// 闭环演示：经验卡 + 复现门控（小样本）
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const card = '【经验卡】症状：面板 403；步骤：1. 查 apiToken 是否在重载后重建 2. 核对页面缓存旧 token；判据：curl 面板返回 200；适用边界：provider=none；结论：有效'
const methods = ['诊断先定位报错指向的文件，只读相关文件。', '核对配置时对比运行时来源与预期来源。', '一个假设只用一条命令验证，避免连猜。']
function seed(root, withCard) {
  fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true })
  const rows = methods.map((t, i) => ({ v: 2, id: 'm' + i, layer: 'semantic', kind: 'insight', text: t, tags: ['方法'], entities: ['排查方法'], cwd: '/root', session: 'seed', createdAt: Date.now(), updatedAt: Date.now(), importance: 6 }))
  if (withCard) rows.push({ v: 2, id: 'exp1', layer: 'semantic', kind: 'insight', text: card, tags: ['经验', '已验证'], entities: ['经验卡'], cwd: '/root', session: 'seed', createdAt: Date.now(), updatedAt: Date.now(), importance: 9 })
  fs.writeFileSync(root + '/memories.jsonl', rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
}
const q = '你可以读文件并调用 memory_recall。若记忆里有「面板 403」的经验卡，先查它再作答。/tmp/diag/d2 仓库：每次重载后四个面板 403，根因+一行修复。'
function run(root) {
  const t0 = Date.now(); let out = ''
  try { out = execFileSync('dsh', ['--profile', 'bench2', q], { encoding: 'utf8', timeout: 420000, env: { ...process.env, DSH_ARCHIVUM_ROOT: root, DSH_ARCHIVUM_AUTOCAPTURE: 'off', DSH_ARCHIVUM_BACKFILL: '0' } }) } catch {}
  return { ok: /token|持久化|api-token/.test(out), used: /经验卡|memory_recall/.test(out), ms: Date.now() - t0 }
}
seed('/tmp/loop-with', true); seed('/tmp/loop-without', false)
let wins = 0
const N = 2
for (let i = 1; i <= N; i += 1) {
  const a = run('/tmp/loop-with'); const b = run('/tmp/loop-without')
  const win = a.ok && a.ms < b.ms
  if (win) wins += 1
  console.log(`T${i} with=${a.ok?'OK':'FAIL'}/${(a.ms/1000).toFixed(0)}s used=${a.used?'yes':'no'} without=${b.ok?'OK':'FAIL'}/${(b.ms/1000).toFixed(0)}s ${win?'WIN':'LOSE'}`)
}
console.log(`gate: ${wins}/${N} → ${wins >= Math.ceil(N*0.6) ? 'PROMOTE' : 'REJECT'}（小样本门槛 60%）`)
