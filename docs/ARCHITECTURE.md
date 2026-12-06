# 架构方向（v4）

现状（v3）：分层记忆 + BM25/中文二元组召回 + LLM 编码流水线 + 微聊群 + 任务投票 + 受保护协议。
够用，但检索是"词面 + 启发式"，缺少关系与时序，也没有"这条已经过时"的概念。

对照当前前沿做法，取四点、按本机条件改造，不照搬：

| 参考 | 做法 | 我们的改造（本机无向量服务、离线） |
| --- | --- | --- |
| [Graphiti / Zep](https://raw.githubusercontent.com/RohiRIK/OpenLtm/refs/heads/main/docs/12-comparison.md) | 时序知识图谱，边带生效时间 | 实体共现图（边只记共现与权重）；旧记录用 `supersededBy` 标记，排序上必须排在其替代者之后，不删除 |
| [MAGMA](https://aclanthology.org/2026.acl-long.1709/) | 语义/时序/因果/实体多图，策略化遍历 | 只用实体图做 1–2 跳扩展，和 BM25 结果做 RRF 融合 |
| [GraphMem](https://zenodo.org/records/18131572/files/GraphMem%20Draft%20Ready.pdf?download=1) | PageRank 重要度 + 显式新旧冲突裁决 | PageRank 给实体节点算重要度；冲突由编码器输出 `supersedes` 裁决 |
| [Memora / FAMA](https://aclanthology.org/2026.findings-acl.1337/) | 遗忘感知评测，惩罚依赖过时记忆 | 被取代的记录检索降权、排序后移，面板标"已过时"，不物理删除 |

## 落地顺序

1. **实体图模块**（`lib/graph.js`，纯函数）：建图、PageRank、跳数扩展、RRF 融合。先单测，不碰 live。
2. **接进召回**：BM25 得分 + 图扩展命中的记录做 RRF；同会话仍排除；图扩展只走 1 跳，控制延迟。
3. **编码器输出 supersedes**：编码提示里给出既有事实的 id，新事实可声明取代谁；被取代的记 `supersededBy`，召回分乘 0.55（降权 45%），排序上强制排在替代者之后，面板可一键"恢复"。
4. **面板加"图谱"视图**：实体节点 + 关联记忆，点节点过滤列表。
5. **压实与遗忘**：长期未命中的低权记录折叠进冷层（仍可检索），控制手机上的索引体积。

## 不做什么

- 不引入向量库、不跑 embedding 模型（离线设备装不起，也违背"本地即用"）。
- 不引入外部图数据库：图在内存里，规模上限 5000 条（`graphMaxRecords`），超过自动跳过图扩展，用普通对象足够。
- 不删除历史：所有"遗忘"都是降权 + 折叠，可恢复。

## 已落地（v4 增量）

| 机制 | 来源 | 实现 | 验证 |
| --- | --- | --- | --- |
| 三因子召回（相关性 + 新近度 + 重要性） | [Generative Agents](https://dl.acm.org/doi/full-xml/10.1145/3787458?downloadXml=true) 的 memory stream 加权 | 记录加 `importance` 1-10；编码器输出、`memory_save` 可指定；词面分与融合分都按重要性微调 | 同等相关时 importance=9 排到 importance=2 前面 |
| 方案聚合（分层聚合 + 评委保留异议） | [Mixture-of-Agents](https://huggingface.co/datasets/tbukuai/hf-papers-wiki/commit/da9f99e6034868096e933134fbf9d5141e28f63c) 的 layered aggregation；[结构化辩论](https://pypi.org/project/debate-engine/) 的 judge 保留少数意见 | 新工具 `plan_aggregate`：读全部方案与投票 → 合成一份最终建议 → 以 `verdict` 消息落盘，面板置顶展示 | 2 套方案 + 1 次翘板 → 产出融合建议，并原文保留翘板理由 |
| 实体图扩展 + RRF 融合 | [MAGMA](https://aclanthology.org/2026.acl-long.1709/) 多图遍历 | `lib/graph.js`，1–2 跳扩展后与词面结果做 RRF | 基准里「威胁模型在哪份文档里」能补全词面不命中的 g3 |
| 新旧事实裁决 | [GraphMem](https://zenodo.org/records/18131572/files/GraphMem%20Draft%20Ready.pdf?download=1) 的显式冲突处理；[Memora](https://aclanthology.org/2026.findings-acl.1337/) 的遗忘感知 | 编码器输出 `supersedes`，旧记录标 `supersededBy`，召回分 ×0.55 且强制排在替代者之后，面板可恢复 | 旧路径掉出前五，新记录排第一 |

## 下一步

- 反思层（reflection）：按实体簇把多条事实合成更高层洞察，写入 `kind: insight`；参考 Reflexion 的教训，只保留有 ≥2 条来源支撑的反思，避免未验证的自我总结污染记忆。
- 编排层：借鉴 [Anthropic 的 orchestrator-worker](https://www.anthropic.com/research/multi-agent-research-system)，把「同一个任务拆给几个会话并行做」变成工具流程。
- 图谱视图与冷层折叠。

## 反思层（已落地）

- `memory_reflect`：按共享实体做连通分组，把 3 条以上同主题事实交给模型合成一条洞察。
- 三道验证（借鉴 Reflexion 的教训：未验证的自我总结会污染记忆）：
  1. 至少两条来源支撑，且来源必须是簇内真实 id；
  2. 洞察不能是某条来源的复述（与来源相似度 >0.92 直接丢弃）；
  3. 不能与既有语义记忆重复（相似度 >0.9 丢弃）。
- 洞察存为 `kind: insight`，带 `sourceIds` 与继承自来源的目录，召回时与事实同等参与排序。
