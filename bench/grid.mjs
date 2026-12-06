import { execFileSync } from 'node:child_process'
const suites = {
  private: [
    ['内部项目代号是什么？', ['Kite-7']], ['私有实验编号是什么？', ['EXP-73']], ['内部彩蛋口令是什么？', ['PEPPER-9']],
    ['内部版本号是什么？', ['0.9.3']], ['私有部署端口是多少？', ['7319']], ['私有缓存文件名是什么？', ['cache-kite']],
  ],
  dgm: [
    ['DGM 在 SWE-bench 上提升到多少？', ['50']], ['DGM 在 Polyglot 上提升到多少？', ['30.7']], ['DGM 论文 arXiv 编号？', ['2505.22954']],
    ['DGM 论文 v3 修订日期？', ['2026 年 3 月 12', 'March 2026']], ['DGM 论文学科分类？', ['cs.AI']], ['DGM 论文第一作者？', ['Jenny Zhang']],
  ],
  knowledge: [
    ['README 加密必须写什么？', ['provider=none', '未加密']], ['预发布后缀用什么？', ['-rc']], ['插件效果类似什么技术？', ['RAG']],
    ['语音插件怎么交付？', ['完整包', '自己上传']], ['构建对话要打包进交付物吗？', ['不要', '不打包']], ['用户只用哪个桌宠？', ['dsh-pet']],
  ],
}
const arm = process.argv[2]
const profile = arm === 'base' ? 'headless' : 'bench2'
const env = { ...process.env }
if (arm === 'always') env.DSH_INJECT_POLICY = 'always'
let total = 0, chars = 0
const rows = []
for (const [name, items] of Object.entries(suites)) {
  let score = 0
  for (const [q, ans] of items) {
    let answer = ''
    try { answer = execFileSync('dsh', ['--profile', profile, '不要调用任何工具。直接回答：' + q], { encoding: 'utf8', timeout: 240000, env }) } catch {}
    chars += answer.length
    if (ans.some((w) => answer.includes(w))) score += 1
  }
  total += score
  rows.push(`${name}=${score}/${items.length}`)
}
console.log(`${arm}: ${rows.join(' ')} 合计 ${total}/${Object.values(suites).reduce((n, s) => n + s.length, 0)}，输出 ${chars} 字符（约 ${Math.round(chars / 4)} token）`)
