#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
echo "Nautilus 一键启动"
if ! command -v dsh >/dev/null 2>&1; then echo "未找到 dsh。先执行: npm i -g @deepseek-ai/dsh"; exit 1; fi
if ! dsh plugin --profile web list 2>/dev/null | grep -q nautilus; then
  tgz=$(ls ../dsh-nautilus-*.tgz 2>/dev/null | sort -V | tail -1 || true)
  if [ -n "$tgz" ]; then dsh plugin --profile web add "$tgz"; else dsh plugin --profile web add dsh-nautilus; fi
fi
nohup dsh web --port 3080 >/tmp/dsh-web.log 2>&1 &
sleep 6
url="http://127.0.0.1:3080"
if command -v xdg-open >/dev/null 2>&1; then xdg-open "$url"
elif command -v open >/dev/null 2>&1; then open "$url"
else echo "打开: $url"; fi
echo "白箱: $url/dsh-nautilus/whitebox"
