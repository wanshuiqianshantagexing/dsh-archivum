$ErrorActionPreference = 'Stop'
Write-Host "Nautilus 一键启动" -ForegroundColor Cyan
$dsh = Get-Command dsh -ErrorAction SilentlyContinue
if (-not $dsh) { Write-Host "未找到 dsh。先执行: npm i -g @deepseek-ai/dsh" -ForegroundColor Red; Read-Host; exit 1 }
$list = (& dsh plugin --profile web list 2>$null | Out-String)
if ($list -notmatch 'nautilus') {
  $candidates = @()
  $candidates += Get-ChildItem -Path $PSScriptRoot -Filter 'dsh-nautilus-*.tgz' -ErrorAction SilentlyContinue
  $candidates += Get-ChildItem -Path (Split-Path $PSScriptRoot -Parent) -Filter 'dsh-nautilus-*.tgz' -ErrorAction SilentlyContinue
  $tgz = $candidates | Sort-Object Name -Descending | Select-Object -First 1
  if ($tgz) { Write-Host "安装插件: $($tgz.FullName)"; & dsh plugin --profile web add $tgz.FullName }
  else { Write-Host "未找到本地 tgz，尝试从 npm 安装 dsh-nautilus ..."; & dsh plugin --profile web add dsh-nautilus }
}
Write-Host "启动 DSH Web ..."
Start-Process -FilePath 'dsh' -ArgumentList @('web','--port','3080') -WindowStyle Minimized
Start-Sleep -Seconds 6
Start-Process 'http://127.0.0.1:3080'
Write-Host "已打开浏览器。右侧栏展开后可见 Nautilus 标签。" -ForegroundColor Green
Write-Host "白箱: http://127.0.0.1:3080/dsh-nautilus/whitebox"
Read-Host
