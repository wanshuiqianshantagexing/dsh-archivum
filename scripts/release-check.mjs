// 发布检查链：semver、README 安全表述、产物完整性、工具注册、基准。
// 任何一项失败 → 退出码 1，发布前必须全绿。
import { readFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const fail = []
const ok = []
const check = (name, fn) => {
  try {
    const detail = fn()
    ok.push(name + (detail ? '（' + detail + '）' : ''))
  } catch (error) {
    fail.push(name + '：' + (error instanceof Error ? error.message : String(error)))
  }
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const readme = readFileSync('README.md', 'utf8')

check('版本号是 semver', () => {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
    throw new Error('version=' + pkg.version)
  }
  return pkg.version
})

check('files 覆盖三个入口', () => {
  const files = Array.isArray(pkg.files) ? pkg.files : []
  for (const name of ['lib/index.js', 'lib/client.js', 'lib/graph.js', 'cordis.patch.yml']) {
    if (!existsSync(name)) throw new Error('缺文件 ' + name)
  }
  if (!files.includes('lib/')) throw new Error('files 里没有 lib/')
  if (!files.includes('cordis.patch.yml')) throw new Error('files 里没有 cordis.patch.yml')
  return files.join(',')
})

check('README 有 provider=none 未加密说明', () => {
  const hasProvider = /provider\s*[:=]\s*`?none/i.test(readme) || readme.includes('provider: none')
  if (!hasProvider) throw new Error('找不到 provider: none')
  if (!readme.includes('未加密') && !readme.includes('明文')) throw new Error('找不到未加密/明文说明')
  return 'ok'
})

check('README 不承诺「已加密」', () => {
  if (/正文.{0,12}已加密/.test(readme)) throw new Error('README 有「已加密」表述')
  return 'ok'
})

check('打包产物干净', () => {
  const raw = execFileSync('npm', ['pack', '--dry-run', '--json'], { encoding: 'utf8' })
  const files = JSON.parse(raw)[0].files.map((item) => item.path)
  const bad = files.filter((name) => /\.jsonl$|\.tgz$|^nautilus\/|^node_modules\//.test(name))
  if (bad.length > 0) throw new Error('包含运行时数据/缓存：' + bad.join(','))
  for (const name of ['lib/index.js', 'lib/client.js', 'lib/graph.js']) {
    if (!files.includes(name)) throw new Error('包里缺 ' + name)
  }
  return files.length + ' 个文件'
})

check('工具注册完整', () => {
  const out = execFileSync('node', ['bench/tools.mjs'], { encoding: 'utf8' })
  return out.trim().replace('工具注册 OK：', '')
})

check('消融基准通过', () => {
  execFileSync('node', ['bench/dataset.mjs'], { stdio: 'pipe' })
  const out = execFileSync('node', ['bench/run.mjs'], { encoding: 'utf8' })
  if (!out.includes('hit@1=100%')) throw new Error('架构基准不是 100%')
  return 'hit@1=100%'
})

for (const line of ok) console.log('PASS ' + line)
for (const line of fail) console.error('FAIL ' + line)
if (fail.length > 0) {
  console.error('\n发布检查未通过：' + fail.length + ' 项')
  process.exit(1)
}
console.log('\n发布检查全部通过（' + ok.length + ' 项）')
