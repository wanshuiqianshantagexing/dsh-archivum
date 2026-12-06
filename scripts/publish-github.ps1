# 用 GitHub REST API 发布一个 Release 并上传附件。
# 用法（PowerShell）:
#   $env:GH_TOKEN = "github_pat_xxx"
#   .\publish-github.ps1 -Repo "NieLingfeng/Nautilus" -Tag "v1.4.0" -Tgz "C:\path\dsh-nautilus-1.4.0.tgz"
param(
  [Parameter(Mandatory=$true)][string]$Repo,
  [Parameter(Mandatory=$true)][string]$Tag,
  [Parameter(Mandatory=$true)][string]$Tgz,
  [string]$Title = "Nautilus $Tag",
  [string]$BodyFile = ""
)
$ErrorActionPreference = "Stop"
$token = $env:GH_TOKEN
if (-not $token) { Write-Host "缺少环境变量 GH_TOKEN（GitHub PAT，至少 repo contents:write）" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $Tgz)) { Write-Host "找不到文件: $Tgz" -ForegroundColor Red; exit 1 }
$headers = @{ Authorization = "Bearer $token"; Accept = "application/vnd.github+json"; "X-GitHub-Api-Version" = "2022-11-28" }
$body = @{ tag_name = $Tag; name = $Title; draft = $false; prerelease = $false }
if ($BodyFile -and (Test-Path $BodyFile)) { $body.body = Get-Content $BodyFile -Raw }
$json = $body | ConvertTo-Json -Depth 5
Write-Host "创建 Release $Tag ..."
$release = Invoke-RestMethod -Method Post -Uri "https://api.github.com/repos/$Repo/releases" -Headers $headers -Body $json -ContentType "application/json"
Write-Host "上传附件: $([IO.Path]::GetFileName($Tgz))"
$uploadUrl = ($release.upload_url -replace '\{.*\}$','') + "?name=" + [uri]::EscapeDataString([IO.Path]::GetFileName($Tgz))
$bytes = [IO.File]::ReadAllBytes($Tgz)
$asset = Invoke-RestMethod -Method Post -Uri $uploadUrl -Headers $headers -Body $bytes -ContentType "application/octet-stream"
Write-Host "完成: $($asset.browser_download_url)" -ForegroundColor Green
