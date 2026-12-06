import { execFileSync } from 'node:child_process'
import { DIAG } from './diag-questions.mjs'

const profile = process.argv[2] ?? 'headless'
const repeats = Number(process.argv[3] ?? 2)
const passed = new Set()
for (const [index, item] of DIAG.entries()) {
  for (let round = 1; round <= repeats; round += 1) {
    const prompt = '你可以使用工具读取文件、grep。' + item.q
    const started = Date.now()
    let answer = ''
    try {
      answer = execFileSync('dsh', ['--profile', profile, prompt], { encoding: 'utf8', timeout: 300000 }).trim()
    } catch (failure) {
      answer = String(failure?.stderr ?? failure?.message ?? failure).slice(0, 160)
    }
    const seconds = ((Date.now() - started) / 1000).toFixed(0)
    const rootHit = item.root.some((word) => answer.includes(word))
    const fixHit = item.fix.some((word) => answer.includes(word))
    const ok = rootHit && fixHit
    if (ok) passed.add(index)
    console.log(`${ok ? 'PASS' : 'FAIL'} Q${index + 1} r${round} root=${rootHit} fix=${fixHit} ${seconds}s`)
  }
}
console.log(`\nprofile=${profile} 诊断（${repeats} 次/题，根因+修复同轮命中）得分 ${passed.size}/${DIAG.length}`)
