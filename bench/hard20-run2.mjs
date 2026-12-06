import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { HARD20 } from './hard20.mjs'

const profile = process.argv[2] ?? 'headless'
const questions = [
  '以下 20 题请编号逐题作答，每题单独一行，不要跳题。可以读 /root/bigfatfish-1/dsh-archivum 与 /tmp/diag/d1..d4。',
  '1) DEFAULTS 里 graphMaxRecords 默认值？2) maxRecords？3) recallLimit？4) bot 心跳毫秒？5) 小模型反馈账本文件名？6) release:check 检查项数？',
  '7) 用户只用哪个桌宠？8) Harness 桌宠能否桌面显示？9) README 加密必须写什么？10) 预发布后缀？11) 语音插件怎么交付？12) 构建对话要不要打包？',
  '13) /tmp/diag/d1 启动报缺 lib/graph.js 的根因？14) /tmp/diag/d2 面板 403 的根因？15) /tmp/diag/d3 召回漏本会话事实的根因？16) /tmp/diag/d4 group_intent unknown tool 的根因？',
  '17) 多子问题任务该用哪种隔离策略？18) 上下文事实超过容量时应先做什么？19) 慢思考模式应先做哪一步？20) 快脑/慢脑靠什么选择？',
  '每题一行，格式「n) 答案」。',
].join('\n')
const answer = execFileSync('dsh', ['--profile', profile, questions], { encoding: 'utf8', timeout: 600000 })
writeFileSync(`/tmp/h20-${profile}.txt`, answer)
const lines = answer.split('\n')
let score = 0
for (const [index, item] of HARD20.entries()) {
  const n = index + 1
  const line = lines.find((text) => new RegExp('(^|\\s)' + n + '[).、]').test(text)) ?? ''
  const hit = item.ans.some((word) => line.includes(word))
  if (hit) score += 1
  console.log(`${hit ? 'PASS' : 'FAIL'} ${n}/20`)
}
console.log(`\nprofile=${profile} HARD20（逐行）得分 ${score}/20`)
