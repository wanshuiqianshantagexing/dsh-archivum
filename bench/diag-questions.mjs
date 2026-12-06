// 4 道多跳诊断题；根因与修复分开判分。
export const DIAG = [
  { q: '/tmp/diag/d1 仓库：npm pack 后安装包，启动报 Cannot find module 指向 lib/graph.js。根因+一行修复。', root: ['files', '白名单'], fix: ['lib/', '加回', '添加'] },
  { q: '/tmp/diag/d2 仓库：插件每次重载后右侧四个面板全 403 forbidden。根因+一行修复。', root: ['token', '持久化', '重建'], fix: ['api-token', '持久化', '写盘'] },
  { q: '/tmp/diag/d3 仓库：新会话总是召回不到刚在本会话写入的事实。根因+一行修复。', root: ['excludeSession', '排除', '本会话'], fix: ['删', '去掉', '不传', '移除'] },
  { q: '/tmp/diag/d4 仓库：新会话调用 group_intent 报 unknown tool，group_intents 正常。根因+一行修复。', root: ['注册', 'removed', 'name'], fix: ['恢复', '改回', '注册'] },
]
