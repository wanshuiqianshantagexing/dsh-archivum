import fs from 'node:fs'
const now = Date.now()
const rows = [
  // 图扩展用：两条共享 build.sh，但词面不重叠
  { id: 'g1', text: '发布脚本放在 /sdcard/dsh/release/build.sh', entities: ['发布脚本', 'build.sh'], importance: 5 },
  { id: 'g2', text: 'build.sh 会先跑 pnpm install', entities: ['build.sh'], importance: 5 },
  // 重要性用：同等相关，重要性不同
  { id: 'i1', text: '发布前检查清单：跑测试', entities: ['发布检查'], importance: 2 },
  { id: 'i2', text: '发布前检查清单：冻结版本号', entities: ['发布检查'], importance: 9 },
  // 新旧裁决用
  { id: 's1', text: '部署脚本在 build.sh 里', entities: ['部署脚本'], importance: 6 },
  { id: 's2', text: '部署脚本已迁到 release.sh', entities: ['部署脚本'], importance: 6 },
  // 扩展用例：图扩展（完整性）、重要性、新旧裁决
  { id: 'g3', text: '部署文档放在 docs/PROTOCOL.md', entities: ['部署文档', 'PROTOCOL.md'], importance: 5 },
  { id: 'g4', text: 'PROTOCOL.md 写了威胁模型', entities: ['PROTOCOL.md'], importance: 5 },
  { id: 'i3', text: '备份策略：每天一次', entities: ['备份策略'], importance: 3 },
  { id: 'i4', text: '备份策略：发版前必须备份', entities: ['备份策略'], importance: 9 },
  { id: 's3', text: 'web 端口是 3080', entities: ['web 端口'], importance: 6 },
  { id: 's4', text: 'web 端口改成 3090', entities: ['web 端口'], importance: 6 },
  // 普通词面
  { id: 'p1', text: '桌宠用 dsh-pet APP', entities: ['桌宠'], importance: 5 },
]
const records = rows.map((row, index) => ({
  v: 2, id: row.id, layer: 'semantic', kind: 'fact', text: row.text,
  tags: [], entities: row.entities, importance: row.importance,
  session: 'seed-' + row.id, createdAt: now - (rows.length - index) * 60000,
  updatedAt: now - (rows.length - index) * 60000,
  ...(row.id === 's1' ? { supersededBy: 's2' } : {}), ...(row.id === 's3' ? { supersededBy: 's4' } : {}),
}))
const base = new URL('./data', import.meta.url).pathname
for (const dir of [base + '/a', base + '/b']) {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(dir + '/memories.jsonl', records.map((r) => JSON.stringify(r)).join('\n') + '\n')
}
console.log('dataset:', records.length, 'records')
