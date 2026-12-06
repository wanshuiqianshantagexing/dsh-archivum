import { execFileSync } from 'node:child_process'
import { DIAG } from './diag-questions.mjs'

const profile = process.argv[2] ?? 'headless'
let score = 0
for (const [index, item] of DIAG.entries()) {
  const prompt = '你可以使用工具读取文件、跑 grep 和 node。' + item.q
  let answer = ''
  try {
    answer = execFileSync('dsh', ['--profile', profile, prompt], { encoding: 'utf8', timeout: 300000 }).trim()
  } catch (failure) {
    answer = String(failure?.stderr ?? failure?.message ?? failure).slice(0, 120)
  }
  const hit = item.answers.some((word) => answer.includes(word))
  if (hit) score += 1
  console.log(`${hit ? 'PASS' : 'FAIL'} ${index + 1}/${DIAG.length} ${item.q.slice(0,40)}`)
}
console.log(`\nprofile=${profile} 诊断得分 ${score}/${DIAG.length}`)
