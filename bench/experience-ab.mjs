import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
const base = ['诊断先定位报错指向的文件，只读相关文件。', '核对配置时对比运行时来源与预期来源。', '一个假设只用一条命令验证，避免连猜。']
const card = '【经验卡】症状：面板 403；步骤：1. 查 token 是否在重载后重建 2. 核对页面缓存是否旧 token；判据：curl 面板返回 200；适用边界：provider=none；结论：有效'
function seed(root, withCard) {
  fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true })
  const rows = base.map((t, i) => ({ v: 2, id: 'c' + i, layer: 'semantic', kind: 'insight', text: t, tags: ['方法'], entities: ['排查方法'], cwd: '/root', session: 'seed', createdAt: Date.now(), updatedAt: Date.now(), importance: 6 }))
  if (withCard) rows.push({ v: 2, id: 'card1', layer: 'semantic', kind: 'insight', text: card, tags: ['经验', '已验证'], entities: ['经验卡'], cwd: '/root', session: 'seed', createdAt: Date.now(), updatedAt: Date.now(), importance: 9 })
  fs.writeFileSync(root + '/memories.jsonl', rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
}
const q = '你可以读文件。回忆一下排查方法，然后作答。/tmp/diag/d2 仓库：每次重载后四个面板 403，根因+一行修复。'
function run(root) {
  const t0 = Date.now()
  let out = ''
  try { out = execFileSync('dsh', ['--profile', 'bench2', q], { encoding: 'utf8', timeout: 420000, env: { ...process.env, DSH_ARCHIVUM_ROOT: root, DSH_ARCHIVUM_AUTOCAPTURE: 'off', DSH_ARCHIVUM_BACKFILL: '0' } }) } catch {}
  return { out, ms: Date.now() - t0 }
}
seed('/tmp/exp-with', true); seed('/tmp/exp-without', false)
const withCard = run('/tmp/exp-with')
const without = run('/tmp/exp-without')
const ok = (o) => /token|持久化|api-token/.test(o)
const keep = ok(withCard.out) && withCard.ms < without.ms
console.log(`with card: ${ok(withCard.out) ? 'OK' : 'FAIL'} ${(withCard.ms/1000).toFixed(0)}s | without: ${ok(without.out) ? 'OK' : 'FAIL'} ${(without.ms/1000).toFixed(0)}s`)
console.log(`gate: ${keep ? 'PROMOTE（更快且正确）' : 'REJECT（不更快或不正确）'}`)
