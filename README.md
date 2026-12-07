# dsh-archivum（Archivum · 鹦鹉螺）

> 版本 1.4.0-archivum.1 ｜ 上游：[NieLingfeng/Nautilus](https://github.com/NieLingfeng/Nautilus)（MIT）｜ DSH 的「学习层」：同一模型，越用越熟练。
> 名字来自鹦鹉螺的分室壳——每一次迭代都长出新的一室，和技能沉淀同构。
>
> **本仓库是 Nautilus 的修复定制 fork（MIT，保留上游署名）**：修复了令牌跨域泄漏（CORS `*` + Host 校验即可取 token 的浏览器驱动攻击链）、pre-step 钩子悬空引用导致「重复提醒」失效的 bug，实现了 PROTOCOL.md 设计的 `passphrase` 加密档，并做了文档与代码默认值对齐。详见「安全说明」。


给 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 加一层**跨会话协作底座**：
所有会话共用一份分层记忆，能在一个「微聊群」里交流分工，能给同一个任务各出三份方案并互相投票，
还能把重要结论存进**受保护协议**（终极知识库），AI 读取必须先申请、由用户批准。

灵感来源：[MeMo: Memory as a Model](https://github.com/arunv3rma/MeMo)（分层记忆、编码流水线、三段式查询）
与 [MemoRAG](https://github.com/qhjqhj00/MemoRAG)（记忆先行的召回线索）。本插件不训练小模型，用当前对话模型充当编码器。

## 界面：Archivum 工作台（v1.4.0）

装好后打开 **右侧栏 → Archivum**，这里只有一个「打开工作台」开关。点一下会弹出一个**独立浮动窗口**（不占满屏）：

- 标题栏可拖动，右上角可最大化 / 收起 / 关闭，Esc 也能关；
- 窗口里是完整工作台，顶部六个视图随点随切：**总览 / 会话 / 记忆 / 微聊群 / 任务方案 / 秘密协议**；
- 主窗口照常可用（浮窗不是全屏遮罩），侧栏开关随时可以再把它叫出来；
- 只用宿主主题 token 上色，浅色/深色主题自动跟随。

| 视图 | 你能做什么 |
| --- | --- |
| **总览** | 六格读数（记忆 / 覆盖会话 / 群消息 / 任务方案 / 协议条目 / 待批申请）；「刷新」「整理语义」「新建协议」「打开微聊群」四个快捷入口；最近三条记忆和待批申请直达处理。 |
| **会话** | 列出 DSH 当前会话（主会话 / 子代理），点「打开」切到主窗口对应会话；只读，不改会话内容。 |
| **记忆** | 搜索记忆，按「全部 / 语义 / 片段」筛选；每条卡片可「编辑」「恢复」（被取代的旧事实）「删除」；「整理」把逐轮片段蒸馏成语义事实。 |
| **微聊群** | 选房间、看消息流与「在做的」意图板；底部输入框回车即发，或点「发送」。 |
| **任务方案** | 切任务、看聚合建议与各会话的三份方案；「展开」看推荐理由/好处/代价/投票；底部「下达指令」把用户指令写进方案板。 |
| **秘密协议** | 顶部常驻 `provider: none` 加密档位提示；待批申请可「批准 / 拒绝」，批准后生成一次性令牌并可「复制令牌」；条目可「展开正文 / 编辑 / 删除」，右上「新建」。 |

## 能力

**1. 分层共享记忆**

- `semantic`（蒸馏出的自包含事实）/ `episodic`（逐轮原始片段），召回时语义层优先。
- 每轮结束 15 秒后自动编码：事实抽取 → 自包含改写 → 实体提取 → 合并去重 → 跨会话综合。
- 召回三段式：grounding → entity identification → answer seeking；同会话内容不重复召回。
- 工具：`memory_save` / `memory_recall` / `memory_consolidate` / `memory_stats` / `memory_forget`。

**2. 微聊群**

- 同一工作目录的会话共用一个房间，消息落盘、可回看。
- 工具：`group_post` / `group_read` / `group_list`；右侧栏「微聊群」面板可直接发言。

**3. 任务方案与投票（每会话三份）**

- `plan_submit` 强制每个会话提交**恰好三份**方案，每份带标签（推荐 / 备选 / 激进 / 稳妥 / 省钱 / 折中）、
  好处、代价、推荐理由。
- `plan_vote` 支持或翘板（反对必须写理由）；`plan_read` 汇总；`plan_directive` 记录用户指令。
- 右侧栏「任务方案」面板：标签色区分、长内容折叠展开、投票记录、指令输入框。

**4. 架构增强（v4）**

- 实体图扩展 + RRF 融合：共享实体但词面不命中的记忆也能召回。
- 三因子召回：相关性 + 新近度 + 重要性（`importance` 1-10）。
- 新旧事实裁决：编码器可声明 `supersedes`，旧记录降权并强制排在替代者之后，面板可恢复。
- 方案聚合 `plan_aggregate`：MoA 式分层聚合，保留少数意见原文。
- 反思层 `memory_reflect`：按实体簇合成洞察，要求至少两条来源支撑、非复述、非重复。
- 遗忘曲线：长期不被召回的记忆按半衰期降权（召回即续命），闲置低重要度事实自动进冷存档 `memory_archive`（不删除，可复活）；编码流水线发现新旧事实数字/版本矛盾时给旧记录打【待确认】标，召回时降权并提示，不硬裁决。
- 消融基准与 UI 冒烟脚本在 `bench/`，结果见 `docs/BENCHMARK.md`。

**5. 秘密协议 / 终极知识库**

- 索引明文（标题、关键词、摘要），正文默认不可读。
- AI 读取走 `protocol_request` → 用户批准 → 一次性限时令牌 → `protocol_read`，全程审计。
- 提醒点：会话命中协议关键词时提示「这里有受保护条目」，但不暴露正文。
- 工具：`protocol_list` / `protocol_request` / `protocol_read`；右侧栏「秘密协议」面板由用户创建、编辑、批准。

## 记忆生命周期：遗忘曲线 / 冷存档 / 矛盾复核

Archivum 的记忆不止会积累，还会自然"变旧"。三个机制协同工作，全部为本地计算（零模型调用）：

### 遗忘曲线

召回打分乘一个衰减因子，公式为 `0.35 + 0.65 × 0.5^(闲置天数/45)`：

- 闲置 45 天的记录得分约降到原来的 2/3，闲置 90 天约 1/2，越久越靠后；
- `importance ≥ 8` 的核心事实半衰期 ×4（≈180 天起效），几乎不会被衰减误伤；
- **召回即续命**：每次被检索命中的记录都会刷新 `lastRecalledAt`（防抖 8 秒落盘），正在使用的记忆永远不会过期。

### 冷存档

语义层低重要度（`importance < 8`）事实闲置超过 `archiveIdleDays`（默认 120 天）后自动归档：

- 归档记录**不删除**，只是退出召回池（实体图也不再为其建边，防止绕过过滤混回结果）；
- 偏好、约定、流程类记忆与已被新事实取代的记录一律豁免；
- 面板可用 `memory_archive` 管理：`status` 看规模、`list` 列存档、`revive` 一键复活回召回池；
- 启动时清扫一次，之后每 6 小时节流清扫。

### 矛盾复核

编码流水线写入新事实时，如果发现与旧记录相似度落在合并阈值之下、矛盾启发阈值之上（`reviewLowSim`，默认 0.62），且两者数字/版本不一致（例如旧记录"端口 8081"、新事实"端口 9100"）：

- 旧记录被标记 `needsReview` 并链接到新事实，**不做硬裁决**（旧记录可能是用户真正的记忆，也可能是过时信息，留给用户判断）；
- 召回结果中该记录显示【待确认·可能已过时】前缀，得分 ×0.6 排到后面；
- 面板检查记录时可见 `needsReview` 标记与来源链接。

### 相关配置

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `decay` | `true` | 总开关，设为 `false` 关闭遗忘曲线 |
| `decayHalfLifeDays` | `45` | 衰减半衰期（天），重要性 ≥8 自动 ×4 |
| `archiveIdleDays` | `120` | 闲置多少天后低重要度语义事实进冷存档 |
| `reviewLowSim` | `0.62` | 矛盾复核的相似度下限 |

## 一键启动

不想折腾命令行就用脚本：

- Windows：双击 `scripts/launch-windows.bat`
- macOS / Linux：`bash scripts/launch.sh`

脚本会检查 dsh、按需安装插件、启动 `dsh web` 并打开浏览器。

## 安装

**方式一（推荐）**：DSH 的 **Plugins → Add plugin**，选择本目录。

**方式二**：把目录放进 profile 的 `node_modules` 并在该 profile 的 `cordis.patch.yml` 插入：

```yaml
- insert:
    - id: archivum
      name: dsh-archivum
      config:
        autoRecall: true
        recallLimit: 4
        encode: true
```

**方式三（GitHub）**：直接托管仓库安装，适合分发给别人：

```bash
dsh plugin --profile <profile> add github:NieLingfeng/Archivum
```

安装后重启 DSH，右侧栏出现「Archivum」入口；点开后点「打开工作台」，会弹出一个浮动工作台窗口。旧版本留下的「微聊群 / 任务方案 / 秘密协议」标签也会保留，内容同样是这个开关，不会出现空面板。

## 配置

在 profile 的 `cordis.patch.yml` 覆盖 `archivum` 行的 `config`：

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `root` | `<DSH_HOME>/archivum` | 数据目录 |
| `autoRecall` / `recallLimit` / `recallMaxChars` | `true` / `4` / `1600`（代码默认 4800，patch 里刻意收紧为 1600） | 每轮自动召回 |
| `autoCapture` / `captureMaxChars` | `true` / `500` | 每轮自动留痕 |
| `encode` / `encodeDelayMs` / `encodeBatchTurns` / `encodeMaxFacts` | `true` / `15000` / `6` / `3` | 编码流水线 |
| `encodeProvider` / `encodeModel` | 空 | 编码路由，留空跟随默认模型 |
| `backfillSessions` / `backfillTurnsPerSession` | `0` / `80`（首次回填默认关闭，按需调高） | 首次回填范围 |
| `maxRecords` | `20000` | 记忆条数上限 |
| `promptSection` | `true` | 是否注入提示段 |
| `graph` / `graphHops` / `graphSeeds` / `graphMaxRecords` | `true` / `1` / `8` / `5000` | 实体图扩展与规模上限 |
| `importance` / `supersedePenalty` | `true` / `true` | 三因子召回与新旧裁决（消融可关） |
| `decay` / `decayHalfLifeDays` | `true` / `45` | 遗忘曲线：按闲置天数对召回分降权（重要性 ≥8 半衰期 ×4；被召回即续命） |
| `archiveIdleDays` | `120` | 闲置多少天后低重要度语义事实自动进冷存档（不删除） |
| `reviewLowSim` | `0.62` | 矛盾启发下限：相似度达该值但未到合并阈值、且数字/版本不同 → 旧记录标记【待确认】 |
| `reflect` / `reflectMinCluster` / `reflectMaxClusters` | `true` / `3` / `2` | 反思层 |
| `redact` | `true` | 落盘前对疑似密钥/口令脱敏 |
| `captureSubagents` / `digestFallback` | `false` / `true` | 子代理留痕、未命中动向摘要 |

## 数据

```
<DSH_HOME>/archivum/
├── memories.jsonl        记忆（语义 + 片段）
├── groups.jsonl          群聊、方案、投票、指令
├── vault.jsonl           受保护协议（索引 + 正文）
├── vault-requests.jsonl  读取申请
├── vault-audit.jsonl     协议访问审计
└── .backfilled-v1        历史回填标记
```

## 安全说明

**archivum 相对上游 Nautilus 的安全修复（2026-12）**：上游把 `x-sm-token` 经 `/dsh-nautilus/token` 路由以 `CORS *` 下发，跨域网页可套取令牌进而越权访问协议正文（细节已私下报告上游，修复发布后此处再展开）。archivum 移除了全局 CORS `*`，`/token`、whitebox 与全部数据路由加**同源闸门**（无 Origin / Electron `null` / 同源 Origin 放行，其余 403），面板令牌改为优先取宿主首页注入的 `__ARCHIVUM__` 全局量。

**加密档位（`vaultProvider`）**：
- `passphrase` —— 口令经 scrypt(N=2^14) 派生密钥，正文 AES-256-GCM 加密；口令来自环境变量（默认 `DSH_VAULT_PASSPHRASE`），不落盘。首次以 passphrase 档启动会把遗留明文正文自动重密封。
- `none` —— 明文降级档，协议正文存在 `vault.jsonl`，任何与 Harness 同权限的进程都可以直接读文件——「AI 读取必须先申请」只在 `protocol_*` 工具层成立，不防同机读盘。
- `auto`（默认）—— 有口令环境变量则 passphrase，否则 none，面板顶部标注实际档位。

**数据出境面**：编码流水线与反思层会把会话片段/事实发到当前模型路由（可由 `encodeProvider`/`encodeModel` 指定）；`autoCapture` 默认开启。介意的话把 `encode: false`、`autoCapture: false`。

**数据位置**：默认在 `<DSH_HOME>/archivum`（仓库外）。不要把 `root` 配到仓库目录内；`.gitignore` 已挡住 `*.jsonl` 与 `archivum/`，发布前仍建议 `git status --short` 看一眼。

**语言**：右侧栏四个面板目前只有中文文案；`locale/en.json` 只覆盖插件商店里的展示信息。


设计上把「存储格式 / 密钥来源 / 访问授权」三层解耦，换档位无需迁移索引。
详见 [docs/PROTOCOL.md](docs/PROTOCOL.md) 的威胁模型：能防离线拷贝与备份泄露，不能防同权限进程。

## 文档

- [docs/DETAIL.md](docs/DETAIL.md)：完整功能与实现细节
- [docs/PROTOCOL.md](docs/PROTOCOL.md)：秘密协议的跨环境设计与威胁模型
- [docs/BENCHMARK.md](docs/BENCHMARK.md)：消融基准方法与结果
- [PUBLISH.md](PUBLISH.md)：发布到 GitHub 的步骤与自检

## License

MIT

## 状态与限制（2026-12-03，v4.9.21）

**已实现**

- 分层记忆（episodic / semantic）、群聊、计划、协议库；默认 core 10 个工具，`DSH_ARCHIVUM_TOOLS=full` 开 35 个。
- RSI 闭环：决策日志（precondition/quality/envHash）→ idle 自动蒸馏步骤序列 → 外部 `bench/skill-verify.mjs` 复现 → 门控（≥5 次、≥60%）→ 已验证卡 → 命中注入。
- 降级：环境不符 → `待重验`；同环境失败 → `已废弃`；更优卡 → `被取代`（自动 + 手动）。
- 白箱面板：`/dsh-archivum/whitebox`（仅本机，只读，5 秒刷新）。
- 效率：冗余调用提醒（同工具同参重复时提示复用）、极短问题直答（≤30 字且无排查类关键词）。

**实测数据**

- 面板 403 题：162s → 130.6s，工具 42 → 29 次，token 79.9 万 → 62.4 万。
- 简单问题（1+1）：10.5s，与裸模型持平。
- 技能注入 A/B（5 次/臂）：质量两臂 5/5；耗时约 −7%（方差大，未达统计显著）。

**已知限制**

- 「技能卡提升质量」尚未被数据证明，目前收益主要来自流程精简。
- DSH 的 `tools/pre-execute` 不支持返回结果，只读工具缓存无法安全实现（已放弃）。
- 每次 `dsh` 调用有约 10–11 秒进程启动成本；GUI 常驻场景不付这笔，仅影响脚本基准。
- 插件在 web profile 曾长期 `disabled: true`，已修复；代码更新后需重启 App 生效。

## RSI 自我迭代（学习层）

- 决策日志：`precondition / observation / quality / envHash`
- 质量标注：成功且非重复 = good；重复 = neutral；报错 = bad
- 自动蒸馏：空闲时把连续 good 决策合成步骤序列技能卡
- 复现门控：`bench/skill-verify.mjs` 跑 N 次，≥5 次且成功率 ≥60% 才转正
- 降级：环境不符 → 待重验；同环境反例 → 已废弃；更优卡 → 被取代
- 注入：命中已验证卡时只给一行提醒

## 白箱与工具档位

- 白箱：`<当前 DSH 地址>/dsh-archivum/whitebox`（仅本机、只读、5 秒刷新；端口以 DSH 实际使用的为准，不要用文档里的旧 3080）
- 默认 core 10 个工具；`DSH_ARCHIVUM_TOOLS=full` 开 35 个
- 数据目录：`~/.dsh/archivum`

## 内部基准（2026-12-03，非标准评测）

| 维度 | 结果 |
|---|---|
| 同类重复（基线 vs 插件） | 中位 387s（4/5） vs **230s（5/5）** |
| 私有约定（外脑） | 5/5，中位 27.7s |
| 跨文件诊断（过程技能） | 5/5，中位 37.8s，首轮 113s 后收敛 |
| 同类新题迁移 | 5/5，中位 56.7s，有下降但波动 |

局限：关键词判分、每维 5 样本、同机同模型；不宣称统计显著。


## FAQ：桌面嵌入宿主（dsh-app://）打不开面板

现象：右栏 Archivum 标签能显示，但内容报 `Failed to fetch` 或 `HTTP 404`。

原因：这类宿主把 DSH 嵌在自己的自定义协议页（如 `dsh-app://app/`）里，没有对外暴露 DSH 的 HTTP 服务；插件面板依赖该 HTTP 接口。

处理：
1. 用 DSH 自己的 Web 页面（`dsh web` 启动后它会打印实际地址，端口不固定）使用面板；
2. 或让宿主把 `/dsh-archivum/*` 代理到 DSH 的 HTTP 端口。
