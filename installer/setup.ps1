$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = 'Archivum 1.4.0 一键安装'
Write-Host '==========================================' -ForegroundColor Cyan
Write-Host '  Archivum 1.4.0 · 独立工作台窗口 一键安装' -ForegroundColor Cyan
Write-Host '==========================================' -ForegroundColor Cyan
Write-Host ''

function Have($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

# 1) Node.js（仅用于全局安装 dsh CLI；已有 dsh 可跳过）
if (-not (Have 'dsh') -and (-not (Have 'node') -or -not (Have 'npm'))) {
  Write-Host '未检测到 Node.js，正在尝试用 winget 安装 ...' -ForegroundColor Yellow
  if (-not (Have 'winget')) {
    Write-Host '没有 winget。请先安装 Node.js LTS: https://nodejs.org' -ForegroundColor Red
    Read-Host '按回车退出'; exit 1
  }
  winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements
  $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
  if (-not (Have 'node')) { Write-Host 'Node.js 安装后请重新打开本安装器。' -ForegroundColor Red; Read-Host; exit 1 }
}

# 2) DSH CLI
if (-not (Have 'dsh')) {
  Write-Host '安装 DeepSeek Harness (npm i -g @deepseek-ai/dsh) ...' -ForegroundColor Yellow
  npm i -g @deepseek-ai/dsh
  if (-not (Have 'dsh')) { Write-Host 'dsh 安装失败，请检查 npm 网络。' -ForegroundColor Red; Read-Host; exit 1 }
}
Write-Host ('dsh 版本: ' + (& dsh --version)) -ForegroundColor Green

# 3) 插件包：优先同目录 tgz
$tgz = Get-ChildItem -Path $PSScriptRoot -Filter 'dsh-archivum-*.tgz' -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -First 1
$installed = (& dsh plugin --profile web list 2>$null | Out-String)
if ($installed -notmatch 'archivum') {
  if ($tgz) {
    Write-Host ('安装插件: ' + $tgz.Name) -ForegroundColor Yellow
    & dsh plugin --profile web add $tgz.FullName
  } else {
    Write-Host '同目录没有 tgz，尝试从 npm 安装 dsh-archivum ...' -ForegroundColor Yellow
    & dsh plugin --profile web add dsh-archivum
  }
} else {
  Write-Host '检测到已安装 archivum；如需升级，先执行: dsh plugin --profile web remove dsh-archivum' -ForegroundColor DarkGray
}

# 4) 启动 web 并等待端口
Write-Host '启动 DSH Web ...' -ForegroundColor Yellow
Start-Process -FilePath 'dsh' -ArgumentList @('web','--port','3080') -WindowStyle Minimized
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 1
  try { $tcp = New-Object Net.Sockets.TcpClient('127.0.0.1', 3080); $tcp.Close(); $ok = $true; break } catch {}
}
if (-not $ok) { Write-Host '端口 3080 未就绪，可能被占用；试试手动 dsh web --port 3081' -ForegroundColor Red; Read-Host; exit 1 }

# 5) 打开浏览器
$url = 'http://127.0.0.1:3080'
Start-Process $url
Write-Host ''
Write-Host '完成！浏览器已打开。' -ForegroundColor Green
Write-Host '看这里：右侧栏 →「Archivum」标签，默认就是工作台总览。'
Write-Host ('白箱页面: ' + $url + '/dsh-archivum/whitebox')
Write-Host '注意：启动 DSH 的窗口不要关，关了网页就停了。' -ForegroundColor Yellow
Read-Host '按回车关闭本窗口'
