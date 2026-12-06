# dsh-archivum 3 天发布前检查计划（v4.3.2）

> 对象：`dsh-archivum@4.3.2`（`package.json` 当前值）；假设发布形态 = **GitHub 源码 + `npm pack` tgz**（与 `PUBLISH.md` 一致，未确认 npm 官方源）。
> 依据：本会话逐条读过的仓库现场（`lib/index.js` 3875 行 / 37 个工具、`scripts/release-check.mjs` 78 行、`bench/`、`README.md`、`docs/BENCHMARK.md`、`docs/DETAIL.md`、`PUBLISH.md`、`.gitignore`），含**一次运行时实跑复现**（F1）。
> 铁律：**没跑出原始输出的项算「未做」，不算「通过」**；当天 P0 未清零，整体顺延，不许挤压后一天。
> 本会话限制：沙箱后端不可用（`landlock-run: exec failed`），`node` / `npm` / `git` 一条都没跑成。所以下面每项都写明「谁来跑」，本会话只产出代码改动、脚本与判据。

## 0. 角色与判定

| 代号 | 谁 | 能做 / 不能做 |
| --- | --- | --- |
| **A** | 插件作者（本会话 `lead`） | 改代码、写检查脚本、修文档、出包、写回滚步骤。**不能给自己签放行**。 |
| **CI** | 仓库脚本门禁（`release:check` + D1 新增的 `scripts/schema-check.mjs`、`scripts/docs-check.mjs`、`bench/ui-smoke.mjs`） | 自动执行；任一 FAIL 即停当天。 |
| **U** | 用户（发布负责人，唯一放行人） | 提供可跑命令的环境、真机装插件点面板、批准协议令牌、有 git 的机器上执行、书面豁免 P1。 |
| **R** | 独立复核（U 本人或另一会话，只按本计划复跑，不看实现） | 抽验 P0 项的失败判据是否真的能拦住问题。作者自证无效。 |

- **P0 阻断**：当天不过，不进下一天。
- **P1**：发布前必须修，或 U 书面豁免并写进 `KNOWN-ISSUES.md`。
- **P2**：可带病发布，但必须写进 CHANGELOG / 发布说明。
- **日终证据**：每天收工把「命令原文 + 完整输出 + 时间」追加到 `docs/RELEASE-EVIDENCE-v4.3.2.md`（**当前不存在，D1 第一件事创建**）。没有这个文件就不算过。

## 1. 现状快照（全部为本次现场复核，非印象）

| ID | 现状 | 证据 | 级别 |
| --- | --- | --- | --- |
| **F1** | **`memory_recall` 在有命中时必失败** | 本会话实跑：`memory_recall("插件 发布 检查")` → `tool "memory_recall" returned invalid output: "value.items[0].source" is not a declared property …(共 3 条)`。schema 在 `lib/index.js:1329-1352` 未声明 `source`，`execute` 在 `1395` 返回了它 | **P0** |
| **F2** | 发布门禁抓不到 F1 | `scripts/release-check.mjs` 7 项只查 semver / README 表述 / 打包 / 工具注册 / 基准，**从不校验 `execute` 返回值与 `output.schema`** → 「release:check 全绿」≠ 可发布 | **P0** |
| F3 | 版本漂移 | `package.json`=4.3.2；`PUBLISH.md:9,10,20` 三处仍是 4.0.0，且该文件在 `files` 里**会随包发给用户** | P1 |
| F4 | 元数据是占位 | `repository`/`homepage`/`bugs` 全是 `OWNER`；**无 `author` 字段**；`repository` 用已弃用的 `git://` | P1 |
| F5 | 文档缺口 | 注册 37 个工具；README 记 15 个、DETAIL 只记 5 个 memory 工具。**20 个零参数说明**：`memory_recall_many`、`bot_register/list/remove`、`group_tune`、`group_intent/intents/done/ticket/watchdog/dag/dag_done/dag_state`、`group_role`、`expert_rebuild/list/route/distill/stats`、`brain_mode` | P1 |
| F6 | UI 无自动门禁 | `bench/ui-smoke.mjs:1-4` 依赖 `jsdom`/`react`/`react-dom`；`package.json` 无 `devDependencies`；门禁不跑它 | P1 |
| F7 | 无 CHANGELOG | 仓库不存在 CHANGELOG，发布说明无从生成 | P2 |
| F8 | 跑门禁会弄脏仓库 | `bench/tools.mjs:16` 写 `bench/.tools-root`（该目录已存在 `api-token`），`.gitignore` 未忽略它 | P1 |
| F9 | 本会话跑不了命令 | `bash` 全部报 `sandbox mode "workspace-write" … landlock-run: exec failed`；`danger-full-access` 无审批通道 | **P0**（D1-0） |
| **F10** | **发布渠道没定就发不出去** | `package.json:4` `"private": true` → `npm publish` 直接被拒；若只发 GitHub+tgz 则没问题。**必须先由 U 决定渠道** | P1 |
| **F11** | **README 配置表与代码漂移** | `DEFAULTS.recallMaxChars = 4800`（`lib/index.js:36`），README 表写 `1600`；另有 12 个可配键完全没进表（`wmCap`/`digestLimit`/`digestWindowMs`/`intentThreshold`/`digestChars`/`noticeChars`/`noticeMax`/`botCooldownMs`/`botScanLimit`/`expertInject`/`injectPolicy`/`brain`） | P1 |
| **F12** | **20 个工具没有任何行为测试** | 现有 `bench/` 只覆盖召回与 UI；D2 的行为用例只到 memory/plan/protocol/面板，`group_dag*`、`group_ticket`、`group_watchdog`、`bot_*`、`group_tune`、`expert_*`、`brain_mode` 全无覆盖 | P1 |

## 2. Day 1：静态正确性与产物（不装插件）

目标：证明「代码能跑、产物干净、文档不骗人」。全部在仓库内完成。

| # | 检查项（命令 / 做法） | 失败判据 | 负责 | 级别 |
| --- | --- | --- | --- | --- |
| D1-0 | 环境自检：`node -v`、`npm -v`、`node -e "1"`；新建 `docs/RELEASE-EVIDENCE-v4.3.2.md` 并写入首条环境输出 | 命令不可执行；或 node < 20；或 10 分钟内跑不完 `release:check` | **U 提供环境，A 执行** | **P0** |
| D1-1 | 语法：`node --check lib/index.js && node --check lib/client.js && node --check lib/graph.js` | 任一退出码非 0 或 SyntaxError | CI | P0 |
| D1-2 | **schema 契约回归（新增 `scripts/schema-check.mjs`）**：仿 `bench/tools.mjs` 用 mock ctx 导入插件，对 37 个工具用最小合法参数实跑 `execute`，按各工具 `output.schema` 递归校验 `required`/`additionalProperties`/`type` | 任一工具返回值与自身 schema 不符（**当前 `memory_recall` 必失败**）；或脚本只覆盖 <37 个工具 | **A 写脚本，CI 跑** | **P0** |
| D1-3 | 修 F1 后回归：新建 3 条**别的会话**的语义事实 → `memory_recall` 命中 → 再对本会话内容召回 | 仍报 `invalid output`；items 缺 `source`/`cwd`；命中 3 条却返回 ≠3；本会话自己的内容被召回 | A 改，R 复跑 | **P0** |
| D1-4 | 工具注册清单：`node bench/tools.mjs` | 输出不是 `37 个`；或退出码非 0 | CI | P0 |
| D1-5 | 文档差集（新增 `scripts/docs-check.mjs`）：注册清单 −（README 工具段 ∪ DETAIL 工具表） | 差集非空（**当前 20 个**）；或差异有工具名但无 `<参数>`/`必填` 说明 | A 写脚本并补文档，CI 跑 | P1 |
| D1-6 | 配置表漂移（同一脚本内）：`DEFAULTS` 全部键 vs README 配置表 | 任一键缺失，或默认值不符（**当前 `recallMaxChars` 4800 ≠ 表里 1600，另缺 12 键**） | A | P1 |
| D1-7 | 版本一致：`package.json` / `PUBLISH.md` / `README.md` / 计划 tag 四处 | 出现任何非 `4.3.2` 的版本号；或 `PUBLISH.md` 仍写 4.0.0（**会随包分发**） | A | P1 |
| D1-8 | 元数据：`repository`/`homepage`/`bugs`/`author`/`license`；U 先定渠道（F10） | 仍含 `OWNER`；缺 `author`；`git://`；渠道=npm 但 `private:true` 未改 | U 定渠道，A 改 | P1 |
| D1-9 | 打包产物：`npm pack --dry-run --json` | 缺 `lib/index.js`/`client.js`/`graph.js`；或含 `*.jsonl`/`*.tgz`/`*.log`/`node_modules`/`bench`/`.tools-root`；或包内 `PUBLISH.md` 版本 ≠ 4.3.2 | CI | P0 |
| D1-10 | 仓库卫生：`git ls-files \| grep -E '\.(jsonl\|tgz\|log)$\|\.tools-root'`；跑完门禁再 `git status --short` | 命中任一运行时数据/令牌文件；或门禁跑完仓库变脏（`.gitignore` 需加 `bench/.tools-root/`） | U（有 git 的机器） | P1 |
| D1-11 | i18n 键对齐：`locale/zh.json` 与 `locale/en.json` 键集合 | 键差集非空（现在两边都只有 `meta.*`，对齐很容易，但必须机器判） | A | P2 |
| D1-12 | UI 冒烟可执行：补 `devDependencies`（`jsdom`/`react`/`react-dom`）后 `node bench/ui-smoke.mjs` | 安装失败；`ERR_MODULE_NOT_FOUND`；退出码非 0 | A | P1 |
| D1-13 | 干净克隆复跑：把仓库复制到空目录（不含 `bench/data/*.jsonl` 与 `bench/.tools-root/`，两者都被生成/忽略）后 `npm run release:check` | 基准缺 fixture 跑不起来；或门禁依赖本机残留数据；或跑完 `git status --short` 非空（F8 未修） | U（有 git 的机器） | P1 |

**Day 1 出口**：F1 修好且 D1-2 / D1-3 / D1-4 / D1-9 全绿；F3、F4 改完；F8 处理；`RELEASE-EVIDENCE` 已有 D1 全部输出。否则停。

## 3. Day 2：行为与安全（真插件、真数据、隔离目录）

目标：把「能跑」变成「行为正确 + 安全边界成立」。
**全部在隔离数据目录里做**：`export DSH_ARCHIVUM_ROOT=$(mktemp -d)`（`lib/index.js:103` 支持），禁止写本机正在用的库（写计划时实测在 `/tmp/cleanplan-1`，`memory_stats` 报 31 条：语义 4 / 片段 27；执行时先现场取数再比对，不要照抄这个数）。

| # | 检查项 | 失败判据 | 负责 | 级别 |
| --- | --- | --- | --- | --- |
| D2-0 | 数据隔离：先记默认库的「条数 + mtime」，跑完 D2 全部用例再比 | 条数或 mtime 变化；日志显示写到默认 root | A | **P0** |
| D2-1 | 记忆五件套端到端：`save → recall`（`layer` 过滤、同会话不重复）`→ stats → forget → consolidate` | 任一步报错；返回条数/层级与预期不符；`stats` 数字与 `list` 不一致 | A | **P0** |
| D2-2 | 召回基准：`node bench/dataset.mjs && node bench/run.mjs` | 无 `hit@1=100%`；或 MRR < 1.00；或消融组不是 43% / 0.71（说明数据被改过） | CI | **P0** |
| D2-3 | 编码流水线：`encode:true` 有模型路由时产出 semantic 事实；`encode:false` 时零调用 | 抛错或阻塞会话；有路由但 15s 无产出；同一轮重复写入；关掉后仍有出境请求 | A | **P0** |
| D2-4 | 兼容回填：造 v1 格式库（无 `layer`/`entities`）+ 20 个会话历史，启动一次 | 旧记录没补字段；重复回填；`.backfilled-v1` 未生成；条数不符 | A | **P0** |
| D2-5 | 容量与并发：造 > `maxRecords`(20000) 条；手工截断最后一行；两进程各 append 1000 条 | 裁剪后 > 20000，或不是裁到 90%(18000)，或裁掉非最旧记录；半行导致整库加载失败；并发丢记录 > 1% | A | P1 |
| D2-6 | 群 / 方案 / 投票 / 指令：交 2 份或 4 份方案；三份同标「推荐」；`oppose` 不写理由；跨会话投自己；两房间隔离；`plan_directive` | 任一非法输入被接受；或房间串消息；或指令没落盘 | A | **P0** |
| D2-7 | 协作机械（F12 缺口）：`group_dag*` 依赖解锁、`group_ticket` 状态机、`group_watchdog` 10 分钟心跳、`group_intent` 与 `group_done` 占位释放 | 依赖未完成就被解锁；工单可跳非法状态；活跃工单被误标 failed；`group_done` 后意图仍占位 | A | P1 |
| D2-8 | bot 与自调参：`bot_register`（关键词/冷却）、`bot_list`、`bot_remove`、`group_tune`（参数落盘、重启生效） | 注册不生效或重复提醒刷屏；冷却 < 配置值；`group_tune` 参数没写盘或区间外被接受 | A | P1 |
| D2-9 | 专家与路由：`expert_rebuild` / `expert_route` / `expert_distill` / `expert_stats`；检查注入卡被当**参考**而非指令 | 路由命中率与 `expert_stats` 账本不符；账本三组（真实/安慰剂/留空）记录的注入没落盘；专家卡内容被执行为指令 | A | P1 |
| D2-10 | `brain_mode`：auto/bare/fast/chunk 切换 + `DSH_BRAIN` 环境覆盖 | 非法值被接受；切换后推理路径无变化（打日志确认） | A | P2 |
| D2-11 | 协议闸门：申请→批准→`protocol_read`；再用**同一 token 读第二次**、读**别的条目**、**5 分钟后**读（`TOKEN_TTL_MS`，`lib/index.js:3392`）、**未批准**直接读 | 四类越权任一成功；`vault-audit.jsonl` 缺 `request`/`approve`/`read` 事件 | A | **P0** |
| D2-12 | 面板接口鉴权：不带 / 带错 `x-sm-token` 请求 `/dsh-archivum/api\|groups\|vault`（期望 403，`lib/index.js:2972`） | 返回非 403；或响应体泄露任何记忆/群/协议数据 | A | **P0** |
| D2-13 | 脱敏：`save` 含 `sk-`/`ghp_`/`github_pat_`/`Bearer`/`password:`/`api_key:` 的样本，直接 diff 落盘文件（6 条正则见 `lib/index.js:156-168`） | 明文落盘；任一类漏脱敏；`redact:false` 失效 | A | **P0** |
| D2-14 | UI 四面板：渲染、搜索、展开、批准、错误态重试、令牌自愈 | 面板白屏；控制台未捕获异常；按钮不发请求；错误态无重试 | U 点，A 修 | P1 |
| D2-15 | 大库延迟：5000 条库（`graphMaxRecords` 边界）`recall` p95；注入字符数 vs `recallMaxChars` | p95 > 300ms；注入超过 `recallMaxChars`；超 5000 条仍跑图扩展 | A | P1 |

**Day 2 出口**：D2 的 P0 全绿；P1 有一份逐条「修 / 豁免」清单；附 D2-0 的「真实库未被写入」证明。

## 4. Day 3：发布演练与回滚

目标：证明**别人**拿到包能装、老用户升级不丢数据、出事能退。

| # | 检查项 | 失败判据 | 负责 | 级别 |
| --- | --- | --- | --- | --- |
| D3-1 | 全链路门禁：`npm run release:check`（含 D1 新增脚本） | 退出码非 0；或出现任何 `FAIL` 行 | CI | **P0** |
| D3-2 | 干净环境安装：仓库外目录装 tgz（或 Plugins → Add plugin），刷新页面 | 四个标签缺失；控制台报错；装完还要手改代码 | U | **P0** |
| D3-3 | 升级不丢数据：把 4.2.x 的 `memories/groups/vault` 拷进 4.3.2 数据目录，比条数 + 正文 sha256 | 条数减少；正文/投票/协议条目 hash 变化 | A | **P0** |
| D3-4 | 降级兼容：旧版插件读 4.3.2 写过的数据目录 | 旧版启动报错或读不出记录 | A | P1 |
| D3-5 | 停用 / 卸载：禁用插件后会话正常、无残留定时器报错、数据文件仍可读 | 未捕获异常；数据损坏；定时器仍在写 | A | P1 |
| D3-6 | 上下文与性能预算：系统提示段字符数、`recallMaxChars` 是否生效、37 个工具定义的 token 开销 | 提示段超预算；召回注入超上限；工具定义占比明显挤占上下文（记录基线值） | A | P1 |
| D3-7 | 数据出境复核：`encode:false` + `autoCapture:false` 跑 10 轮，看网络/日志 | 仍有编码或反思请求发出 | A | P1 |
| D3-8 | 产物归档：`npm pack` → sha256 → `docs/RELEASE-EVIDENCE` 记录；src tar 不含数据；打 tag `v4.3.2`；补 CHANGELOG | sha256 与安装包不一致；含数据；tag ≠ 4.3.2；无 CHANGELOG | U 发，A 出包 | P1 |
| D3-9 | 回滚演练：备份数据目录 → 卸载新版 → 恢复数据 → 装回上一版 | 恢复后条数/正文不一致；上一版起不来；备份缺 sha256 | A 执行，U 复核 | **P0** |
| D3-10 | 发布说明边界（文案检查）：不得出现「检索提升一倍」等外推；必须写 `provider: none` 明文边界、数据出境面、面板 token 内嵌 | 出现超范围宣传；或安全边界段被删 | U | P1 |

**Day 3 出口（放行条件，四者缺一不可）**
1. 全部 P0 绿（D1-0/2/3/4/9、D2-0/1/2/3/4/6/11/12/13、D3-1/2/3/9）；
2. 每条 P1 都有结论：已修，或 U 书面豁免并进 `KNOWN-ISSUES.md`；
3. `docs/RELEASE-EVIDENCE-v4.3.2.md` 覆盖 D1–D3 所有项，含原始输出；
4. 回滚步骤 U 本人跑过一遍并在证据文件里签字。

## 5. 回滚方案

- 发布前：数据目录整体 `cp -a` 备份并记 sha256；插件目录按既有惯例留 `backups/dsh-archivum-<时间戳>/`。
- 发布后出事：卸新装旧 + 恢复数据目录，验条数/正文 hash。
- 版本号只增不减：回滚 = 装回上一版包，**不重发同号包**。
- 不动存储格式时旧版可直接读（D3-4 就是验这条）。

## 6. 本计划明确做不到 / 不承诺

- 本会话 `node`/`npm`/`git` 一条未跑（F9）；计划里所有「CI 跑」的项，实际执行者必须是 U 或另一个有 shell 的会话。
- `bench/` 只有 13 条记忆 / 7 个查询，只证明「三个失败模式被修掉」，不证明整体检索质量；发布文案不能外推。
- 没有系统钥匙串环境，`provider: os` 只能由 U 在 macOS/Windows/Linux 上验，手机端打不了这个勾。
- 计划本身不改代码；F1 的修复在 D1-3 做，改完必须重跑 D1-2，不能只改不验。
- D2-14（真机四面板）依赖 U 的时间，排不进就只能顺延发布，不能默认通过。
