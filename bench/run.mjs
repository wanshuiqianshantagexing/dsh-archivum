import fs from 'node:fs'

async function loadPlugin(root, config) {
  const defs = []
  const ctx = {
    tools: { register(d) { defs.push(d); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    on() { return () => {} },
    effect(fn) { fn(); return () => {} },
    inject() { return () => {} },
  }
  const mod = await import(new URL('../lib/index.js', import.meta.url).href + '?' + Math.random())
  mod.apply(ctx, { root, backfillSessions: 0, encode: false, ...config })
  const recall = defs.find((d) => d.name === 'memory_recall')
  return (query, limit = 5) => recall.execute({ query, limit }, { agent: { id: 'reader', session: { id: 'reader', header: { cwd: '/reader' } } } })
}

const ARCH = { graph: true, importance: true, supersedePenalty: true }
const BASE = { graph: false, importance: false, supersedePenalty: false }
const base = new URL('./data', import.meta.url).pathname
const archRecall = await loadPlugin(base + '/a', ARCH)
const baseRecall = await loadPlugin(base + '/b', BASE)

const cases = [
  { q: 'build.sh 会先跑什么，脚本放在哪', expect: ['g1', 'g2'], note: '图扩展：两条都要（词面只命中 g2）' },
  { q: '发布前检查', expect: ['i2'], note: '重要性：同等相关，权重高的对' },
  { q: '部署脚本 build.sh', expect: ['s2'], note: '新旧裁决：应给新路径' },
  { q: '威胁模型在哪份文档里', expect: ['g4', 'g3'], note: '图扩展：完整性（词面只命中 g4）' },
  { q: '备份策略', expect: ['i4'], note: '重要性：同等相关，权重高的对' },
  { q: '端口', expect: ['s4'], note: '新旧裁决：应给新端口' },
  { q: '桌宠', expect: ['p1'], note: '普通词面' },
]

function score(items, expect, key) {
  const ids = items.map((i) => i.toLowerCase())
  const hit1 = ids[0] === expect[0]
  const hit3 = expect.some((e) => ids.slice(0, 3).includes(e.toLowerCase()))
  const rank = ids.findIndex((id) => expect.some((e) => e.toLowerCase() === id))
  const rr = rank >= 0 ? 1 / (rank + 1) : 0
  return { hit1, hit3, rr, ids }
}

async function run(name, recall) {
  const results = []
  for (const c of cases) {
    const out = await recall(c.q, 5)
    // 结果里没有 id，用文本反查
    const items = out.items.map((item) => {
      const map = { g1: '发布脚本放在', g2: 'build.sh 会先跑', i1: '跑测试', i2: '冻结版本号', s1: '在 build.sh 里', s2: 'release.sh', p1: '桌宠用', g3: '部署文档放在', g4: '写了威胁模型', i3: '每天一次', i4: '发版前必须备份', s3: '3080', s4: '3090' }
      return Object.entries(map).find(([, fragment]) => item.text.includes(fragment))?.[0] ?? item.text.slice(0, 8)
    })
    results.push({ q: c.q, expect: c.expect, ...score(items, c.expect) })
  }
  const hit1 = results.filter((r) => r.hit1).length / results.length
  const hit3 = results.filter((r) => r.hit3).length / results.length
  const mrr = results.reduce((sum, r) => sum + r.rr, 0) / results.length
  return { name, hit1, hit3, mrr, results }
}

const a = await run('架构全开', archRecall)
const b = await run('消融（关图/重要性/裁决）', baseRecall)
for (const set of [a, b]) {
  console.log(`\n${set.name}: hit@1=${(set.hit1 * 100).toFixed(0)}% hit@3=${(set.hit3 * 100).toFixed(0)}% MRR=${set.mrr.toFixed(2)}`)
  for (const r of set.results) console.log(`  ${r.hit1 ? '✔' : '✘'} ${r.q} -> ${r.ids.join(' > ')}（期望 ${r.expect.join('/')}）`)
}
