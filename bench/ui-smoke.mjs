import { JSDOM } from 'jsdom'
import fs from 'node:fs'
import React from 'react'
import { createRoot } from 'react-dom/client'

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:3080/', pretendToBeVisual: true, runScripts: 'dangerously' })
const { window } = dom
global.window = window
global.document = window.document
try { Object.defineProperty(global, 'navigator', { value: window.navigator, configurable: true }) } catch {}
global.HTMLElement = window.HTMLElement
global.Node = window.Node
global.Event = window.Event
global.MouseEvent = window.MouseEvent
global.IS_REACT_ACT_ENVIRONMENT = true

// ── mock 数据 ─────────────────────────────────────────────
const memoryItems = [
  { id: 'm1', layer: 'semantic', kind: 'fact', text: '用户手机是 vivo V2502DA', tags: ['设备'], entities: ['vivo V2502DA'], updatedAt: Date.now() },
  { id: 'm2', layer: 'episodic', kind: 'trace', text: '[用户] 旧路径\n[助手] 已迁移', tags: [], entities: [], updatedAt: Date.now() - 1000, supersededBy: 'm1' },
]
const groupRooms = [{ room: 'bigfatfish-1', count: 3, lastAt: Date.now(), last: '你：测试' }]
const groupMsgs = [{ id: 'g1', room: 'bigfatfish-1', author: '你', role: 'user', kind: 'message', text: '面板测试消息', createdAt: Date.now() }]
const tasks = [{ task: '群聊与协同', planSets: 1, votes: 1, directives: 0, rooms: ['bigfatfish-1'], lastAt: Date.now() }]
const taskView = {
  task: '群聊与协同',
  plans: [{ id: 'p1', author: 'bigfatfish-1#aaaaaa', createdAt: Date.now(), payload: { plans: [
    { index: 1, tag: '推荐', title: '方案一', summary: '做法一', pros: ['好处一'], cons: ['代价一'], reason: '理由一' },
    { index: 2, tag: '稳妥', title: '方案二', summary: '做法二', pros: [], cons: [], reason: '理由二' },
    { index: 3, tag: '激进', title: '方案三', summary: '做法三', pros: [], cons: [], reason: '理由三' },
  ] } }],
  votes: [{ id: 'v1', author: 'bigfatfish-1#bbbbbb', payload: { target: 'bigfatfish-1#aaaaaa', index: 3, verdict: 'oppose', reason: '风险太高' } }],
  directives: [{ id: 'd1', text: '先做稳妥方案' }],
  chatter: [],
}
const vaultEntries = [{ id: 'v1', title: '发布约定', tags: ['发布'], keys: ['发GitHub'], summary: '三条硬约束', hasBody: true, updatedAt: Date.now() }]
const vaultRequests = [{ id: 'r1', entryId: 'v1', title: '发布约定', reason: '核对发布清单', author: 'bigfatfish-1#cccccc', status: 'pending', createdAt: Date.now() }]

const calls = []
window.fetch = async (url, options = {}) => {
  const u = String(url)
  calls.push({ url: u, method: options.method || 'GET', body: options.body })
  const json = (value) => ({ ok: true, status: 200, json: async () => value })
  if (u.includes('/dsh-archivum/api')) {
    if (u.includes('action=list')) return json({ stats: { total: 2, semantic: 1, episodic: 1, sessions: 1 }, items: memoryItems })
    if (u.includes('action=update') || u.includes('action=delete') || u.includes('action=encode')) return json({ ok: true, stats: { total: 2, semantic: 1, episodic: 1, sessions: 1 }, added: 1, merged: 0 })
  }
  if (u.includes('/dsh-archivum/groups')) {
    if (u.includes('action=rooms')) return json({ rooms: groupRooms })
    if (u.includes('action=messages')) return json({ room: 'bigfatfish-1', items: groupMsgs })
    if (u.includes('action=tasks')) return json({ tasks })
    if (u.includes('action=task')) return json(taskView)
    if (u.includes('action=send') || u.includes('action=directive')) return json({ ok: true })
  }
  if (u.includes('/dsh-archivum/vault')) {
    if (u.includes('action=list')) return json({ provider: 'none', entries: vaultEntries })
    if (u.includes('action=requests')) return json({ requests: vaultRequests })
    if (u.includes('action=read')) return json({ id: 'v1', title: '发布约定', body: '第一条\n第二条' })
    if (u.includes('action=approve')) return json({ token: 'tok_123', entryId: 'v1' })
    if (u.includes('action=deny')) return json({ ok: true })
    if (u.includes('action=save') || u.includes('action=delete')) return json({ ok: true })
  }
  return { ok: false, status: 404, json: async () => ({ error: 'not found' }) }
}
window.__ARCHIVUM__ = { base: '/dsh-archivum/api', token: 'test-token' }
window.confirm = () => true

// ── 捕获注册 ─────────────────────────────────────────────
const components = {}
const loaded = []
window.__ModuleLoader__ = {
  load(registration) {
    const exports = registration.factory((name) => {
      if (name === 'react') return React
      throw new Error('unexpected require: ' + name)
    })
    loaded.push(exports)
  },
}
const code = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
window.eval(code)
console.log('bridge in window:', typeof window.__ARCHIVUM__ === 'object')
const mod = loaded[0]
console.log('client loaded:', !!mod?.apply)

const ctx = {
  effect(fn) { const disposer = fn(); return typeof disposer === 'function' ? disposer : () => {} },
  slots: {
    inject(name, cb) { cb(); return () => {} },
    register(def, component) { components[def.name + '|' + def.key] = component; return () => {} },
  },
  sidebarRightTabs: { register() { return () => {} } },
}
mod.apply(ctx)
console.log('components:', Object.keys(components).join(', '))

const { act } = await import('react-dom/test-utils')
const tick = () => new Promise((resolve) => setTimeout(resolve, 20))

async function render(component) {
  const host = window.document.createElement('div')
  window.document.body.appendChild(host)
  const root = createRoot(host)
  const errors = []
  await act(async () => { root.render(React.createElement(component)) })
  await act(async () => { await tick() })
  return { host, root, errors }
}

function clickByText(host, text) {
  const node = [...host.querySelectorAll('button')].find((b) => b.textContent.includes(text))
  if (!node) return false
  node.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  return true
}

console.log('first calls:', calls.slice(0, 4).map(c => c.method + ' ' + c.url.slice(0, 60)))
const report = []
const bodies = Object.keys(components).filter((key) => key.startsWith('sidebar.right.pane.tab|')).map((key) => key.split('|')[1])
for (const key of bodies) {
  try {
    const { host, root } = await render(components['sidebar.right.pane.tab|' + key])
    const text = host.textContent.replace(/\s+/g, ' ').slice(0, 160)
    const buttons = [...host.querySelectorAll('button')].map((b) => b.textContent.trim())
    report.push({ key, ok: true, text, buttons })
    await act(async () => { root.unmount() })
  } catch (error) {
    report.push({ key, ok: false, error: error?.message || String(error) })
  }
}
console.log(JSON.stringify(report, null, 2))

// 记忆面板：点搜索、点展开、点删除
const mem = components['sidebar.right.pane.tab|dsh-archivum']
if (mem) {
  const { host, root } = await render(mem)
  await act(async () => { clickByText(host, '搜索'); await tick() })
  const hasStale = host.textContent.includes('已过时')
  const hasRestore = [...host.querySelectorAll('button')].some((b) => b.textContent.includes('恢复'))
  await act(async () => { clickByText(host, '展开'); await tick() })
  console.log('记忆面板 -> 搜索可点:', calls.some(c => c.url.includes('action=list')), '| 过时徽标:', hasStale, '| 恢复按钮:', hasRestore)
  await act(async () => { root.unmount() })
}

// 任务面板：点展开
const tsk = components['sidebar.right.pane.tab|dsh-archivum/tasks']
if (tsk) {
  const { host, root } = await render(tsk)
  const before = host.textContent.includes('推荐理由')
  await act(async () => { await tick(); await tick() })
  const expandButtons = [...host.querySelectorAll('button')].filter((b) => b.textContent.includes('展开'))
  if (expandButtons[0]) await act(async () => { expandButtons[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await tick() })
  const reasonShown = host.textContent.includes('推荐理由')
  if (expandButtons[2]) await act(async () => { expandButtons[2].dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await tick() })
  const voteShown = host.textContent.includes('翘板')
  console.log('任务面板 -> 折叠前含理由:', before, '| 展开后含理由:', reasonShown, '| 展开方案3后含翘板:', voteShown)
  await act(async () => { root.unmount() })
}

// 协议面板：点批准
const vault = components['sidebar.right.pane.tab|dsh-archivum/vault']
if (vault) {
  const { host, root } = await render(vault)
  const clicked = clickByText(host, '批准')
  await act(async () => { await tick() })
  console.log('协议面板 -> 批准按钮:', clicked, '| 调用 approve:', calls.some(c => c.url.includes('action=approve')), '| 令牌提示:', host.textContent.includes('tok_123'))
  await act(async () => { root.unmount() })
}
