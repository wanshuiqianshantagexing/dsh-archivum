import { execFileSync } from 'node:child_process'
import { DGM20 } from './dgm20.mjs'
const profile = process.argv[2] ?? 'headless'
let score = 0
for (const [i, item] of DGM20.entries()) {
  const prompt = '不要调用任何工具、不要读文件。直接回答：' + item.q
  let answer = ''
  try {
    answer = execFileSync('dsh', ['--profile', profile, prompt], { encoding: 'utf8', timeout: 240000 })
  } catch (e) { answer = '' }
  const hit = item.ans.some((w) => answer.includes(w))
  if (hit) score += 1
  console.log(`${hit ? 'PASS' : 'FAIL'} ${i + 1}/20`)
}
console.log(`\nprofile=${profile} DGM20 得分 ${score}/20`)
