// 同题对照跑分：node bench/ab-run.mjs <profile> [--json]
// 每题一个独立 headless 会话，禁止工具，按关键词判分。
import { execFileSync } from 'node:child_process'
import { QUESTIONS } from './questions.mjs'

const profile = process.argv[2] ?? 'headless'
const results = []
for (const [index, item] of QUESTIONS.entries()) {
  const prompt = '不要调用任何工具、不要查文件。直接回答：' + item.q
  let answer = ''
  let error = ''
  try {
    answer = execFileSync('dsh', ['--profile', profile, prompt], { encoding: 'utf8', timeout: 240000 }).trim()
  } catch (failure) {
    error = String(failure?.stderr ?? failure?.message ?? failure).slice(0, 200)
  }
  const hit = item.answers.some((word) => answer.includes(word))
  results.push({ index: index + 1, question: item.q, answer, hit, error })
  console.log(`${hit ? 'PASS' : 'FAIL'} ${index + 1}/20 ${item.q}`)
}
const score = results.filter((item) => item.hit).length
console.log(`\nprofile=${profile} 得分 ${score}/20`)
