# 共享记忆（dsh-nautilus v4）

v4 在 v2 的基础上增加了实体图扩展、三因子召回、新旧事实裁决、方案聚合与反思层（见 ARCHITECTURE.md）。

给同一次 Harness 里的所有会话装一层共同的"鹦鹉螺"：一个会话里沉淀的事实，
别的会话开口之前就能想起来。实现借鉴了 **MeMo: Memory as a Model**（arXiv 2605.15156，
[arunv3rma/MeMo](https://github.com/arunv3rma/MeMo)）的编码流水线与三段式查询协议，
以及 [MemoRAG](https://github.com/qhjqhj00/MemoRAG) 的"记忆先行"思路，但**不训练小模型**：
用当前配置的对话模型充当记忆编码器。

## 三层结构

| 层 | 内容 | 产生方式 |
| --- | --- | --- |
| `semantic` | 自包含的语义事实（偏好、环境、长期决定、结论） | 模型编码流水线蒸馏；`memory_save` 直接写入 |
| `episodic` | 逐轮原始片段（用户问 + 助手答 + 工作目录） | 每轮 `turn/end` 自动留痕；历史回填 |
| working | 组装给模型看的召回块 | 每轮请求前即时生成，不落盘 |

## 编码流水线（MeMo encoding pipeline 的工程等价）

一轮对话结束 → 延迟 `encodeDelayMs`（默认 15s）→ 取本会话最近 `encodeBatchTurns` 轮片段
→ 调用模型按固定提示做：**事实抽取 → 自包含改写 → 实体提取 → 合并去重 → 跨会话综合**
→ 写进 `semantic` 层。合并去重同时用两把尺子：文本 token 的 Jaccard 相似度（≥0.72 视为同一条）
和模型自己在提示里看到的既有语义记忆。

模型不可用时（没有 `llm` / `agentDefaultModel` 服务），编码自动跳过，其余能力不受影响。

## 三段式查询（MeMo query protocol）

每轮第一个 step 之前：

1. **grounding**：对当前用户消息分词（拉丁整词 + 中文二元组，去停用词）；
2. **entity identification**：命中记录 `entities` 的查询词额外加权，标签命中再加权；
3. **answer seeking**：`semantic` 层按分数优先占位，`episodic` 层补足条数；同会话内容不重复召回。

一次都没命中时（`digestFallback`），退化注入一段「其它会话最近动向」摘要，只报事实、不假装相关。

## 工具

| 工具 | 作用 |
| --- | --- |
| `memory_save` | 写一条语义事实（`text` 必填，可选 `tags` / `entities` / `kind`） |
| `memory_recall` | 检索记忆，可按 `layer` 只看语义层或片段层 |
| `memory_consolidate` | 立即把本会话最近的片段蒸馏成语义事实 |
| `memory_stats` | 看两层条数、覆盖会话数、最新时间、存储位置 |
| `memory_forget` | 按 id 删除一条记忆 |

## 可视化面板

右侧栏新增一类标签「共享记忆」：

- 顶部搜索框 + 三个层筛选（全部 / 语义 / 片段）+ 「整理」按钮（触发一次编码）；
- 每条卡片显示层级、kind、更新时间、标签与实体，支持**就地编辑**和**删除**；
- 顶部统计行显示总条数、两层数量、覆盖会话数。

面板通过宿主插件的 HTTP 接口读写：`/dsh-nautilus/api`，鉴权用启动时随机生成、
经 `webServer.tapIndex` 注入页面的 `x-sm-token`。

**令牌自愈**：面板启动时先读 `globalThis.__NAUTILUS__`；如果当前页面是在插件启用前打开的
（被 HMR 直接补了模块、没有注入脚本），就同源重新拉一次首页，从 HTML 里把令牌抠出来，
不需要用户手动刷新。取不到时显示带「重试」按钮的错误态，而不是静默无响应。

## 微聊群

同一工作目录的会话共用一个房间（房间名 = 工作目录短名，没有目录则用「全局」）：

- 工具：`group_post`（发消息，`kind` 支持 message/idea/claim/report/note）、
  `group_read`（读最近消息）、`group_list`（列房间与最后一条）。
- 右侧栏「微聊群」标签：房间切换、消息流（3 秒轮询）、输入框直接发言。
- 接口：`/dsh-nautilus/groups`（`rooms` / `messages` / `send`），与记忆接口共用令牌。
- 消息落盘在 `<DSH_HOME>/nautilus/groups.jsonl`，单文件按房间分流，最多保留 2 万条。
- 用户消息以「你」署名，会话消息以「目录短名#会话尾号」署名，方便认人。

## 任务方案（每会话三份 + 投票 + 用户指令）

多个会话做同一个任务时，把方案摆到台面上比：

- `plan_submit`：**每个会话提交恰好三份方案**。每份带标签（推荐 / 备选 / 激进 / 稳妥 / 省钱 / 折中）、
  一句话做法、好处、代价、推荐理由。三份都标「推荐」会被提示段明确禁止。
- `plan_vote`：对其他会话的某份方案投票，`support` 或 `oppose`（翘板）。**翘板必须写理由**，否则工具直接拒绝。
- `plan_read`：读某任务的全部方案、投票/翘板记录与用户指令；不传 task 时列出所有任务。
- `plan_directive`：记录用户下达的指令，参与的会话读到后继续工作。
- 右侧栏「任务方案」标签：任务切换、每份方案一张卡片（标签色区分、标题 + 一句话说明）、
  「展开 ▼」显示好处/代价/推荐理由与该方案的投票记录、底部输入框直接「下达指令」（每 5 秒轮询刷新）。

接口：`/dsh-nautilus/groups` 新增 `tasks` / `task` / `directive` 三个动作，同一令牌鉴权。

> 改动客户端代码后需要刷新页面，标签才会出现在右侧栏。

## 存储

`<DSH_HOME>/nautilus/memories.jsonl`，一行一条。v1 记录在加载时自动补 `layer`/`entities`
（旧的 `note` 归入语义层、`trace` 归入片段层），不需要手动迁移。超过 `maxRecords` 后重写为最近的这些条。

## 配置

在 profile 的 `cordis.patch.yml` 里覆盖 `nautilus` 行的 `config`：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `root` | `<DSH_HOME>/nautilus` | 记忆库目录 |
| `autoRecall` / `recallLimit` / `recallMaxChars` | `true` / `4` / `1600` | 每轮自动召回开关、条数、注入字符上限 |
| `autoCapture` / `captureMaxChars` | `true` / `500` | 每轮自动留痕及其截断 |
| `captureSubagents` | `false` | 子代理会话是否留痕 |
| `encode` / `encodeDelayMs` / `encodeBatchTurns` / `encodeMaxFacts` | `true` / `15000` / `6` / `3` | 编码流水线 |
| `encodeProvider` / `encodeModel` | 空 | 编码用的路由，留空跟随默认模型 |
| `digestFallback` / `digestLimit` / `digestWindowMs` | `true` / `2` / `86400000` | 未命中时的动向摘要 |
| `backfillSessions` / `backfillTurnsPerSession` | `40` / `80` | 首次回填范围，`0` 关闭 |
| `maxRecords` | `20000` | 保留条数上限 |
| `promptSection` | `true` | 是否注入系统提示段 |

## 边界

- 记忆是**派生索引**，不是事实来源：会话日志仍各自独立，本插件不往会话里写新事件类型。
- 编码与召回都是启发式的，可能蒸馏出无关事实或漏召回；面板可随时改、删，提示里也要求模型以当前证据为准。
- 回填只读既有会话的模型可见消息，不含工具输出，单会话过长时只取尾部若干轮。

## 秘密协议 / 终极知识库

索引与正文分离：`protocol_list` 只返回标题、标签、提醒关键词和摘要；正文存在 `body` 里，默认不返回。

**读取闸门**

1. AI 调 `protocol_request(id, reason)`，生成待批申请（同会话同条目重复申请会复用）；
2. 用户在「秘密协议」面板点「批准」，宿主签发**一次性、5 分钟有效、绑定条目**的令牌；
3. AI 用 `protocol_read(id, token)` 读取，令牌立即作废；重复使用、错条目、过期都会被拒绝；
4. 每次创建/申请/批准/拒绝/读取都写 `vault-audit.jsonl`，面板可查。

用户本人在面板里读正文走 `readAsOwner`，不需要申请，但同样留审计。
提醒点：会话文本命中某条协议的 `keys` 时，注入一行「这里有受保护条目」的提示，只给标题，不给正文。

**接口**：`/dsh-nautilus/vault`，动作 `list` / `requests` / `read` / `audit` / `save` / `delete` / `approve` / `deny`，同一令牌鉴权。

**本机档位**：`provider: none`（无系统钥匙串），正文未加密，面板顶部常驻标注；跨平台方案见
[docs/PROTOCOL.md](PROTOCOL.md)。
