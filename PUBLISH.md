# 发布到 GitHub

本仓库只发布插件源码，不带运行时数据。仓库根目录就是插件包根目录（`package.json`、`cordis.patch.yml`、`lib/` 都在根上），所以 `dsh plugin add github:<账号>/<仓库名>` 可以直接安装。

## 发布前自检

```bash
node --check lib/index.js && node --check lib/client.js && node --check lib/graph.js
npm pack --dry-run --json
git ls-files | grep -E '\.(jsonl|tgz|log)$|api-token' && echo "有运行时数据，停下" || echo OK
```

确认 `bench/.tools-root/`、`*.jsonl`、`*.tgz`、`README-交付.md` 都没有被提交。

## 推送到 GitHub

```bash
cd dsh-archivum
git init -b main
git add -A
git status --short
git commit -m "dsh-archivum v1.4.0: workbench window, session view, desktop token fix"
git remote add origin git@github.com:<账号>/<仓库名>.git
git push -u origin main
```

## 发布 Release（可选，方便别人下载 tgz）

先打插件包：

```bash
npm pack
```

再用仓库里的脚本上传（PowerShell，需要 `GH_TOKEN`，至少 `contents:write`）：

```powershell
$env:GH_TOKEN = "github_pat_xxx"
.\scripts\publish-github.ps1 -Repo "<账号>/<仓库名>" -Tag "v1.4.0" -Tgz "<插件包路径>\dsh-archivum-1.4.0.tgz"
```

## 别人怎么装

```bash
dsh plugin --profile <profile> add github:<账号>/<仓库名>
```

装完重启 DSH：右侧栏「Archivum」→「打开工作台」。
