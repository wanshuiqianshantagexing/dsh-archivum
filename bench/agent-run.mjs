import { execFileSync } from 'node:child_process'
import { HELDOUT } from './agent-questions.mjs'

const profile = process.argv[2] ?? 'headless'
let score = 0
for (const [index, item] of HELDOUT.entries()) {
  const prompt = '你可以使用工具读取 /root/bigfatfish-1/dsh-archivum 目录下的源码与脚本。回答：' + item.q + ' 只给一句话答案。'
  let answer = ''
  let error = ''
  try {
    answer = execFileSync('dsh', ['--profile', profile, prompt], { encoding: 'utf8', timeout: 300000 }).trim()
  } catch (failure) {
    error = String(failure?.stderr ?? failure?.message ?? failure).slice(0, 160)
  }
  const hit = item.answers.some((word) => answer.includes(word))
  if (hit) score += 1
  console.log(`${hit ? 'PASS' : 'FAIL'} ${index + 1}/${HELDOUT.length} ${item.q}`)
}
console.log(`\nprofile=${profile} 得分 ${score}/${HELDOUT.length}`)
