/**
 * 实体图与融合排序：给记忆召回补上「关系」这一维。
 *
 * 设计取向（详见 docs/ARCHITECTURE.md）：
 *   · 图只在内存里，节点是实体，边是同一记忆里实体共现；
 *   · PageRank 给实体算重要度，扩展时用跳数限制控制延迟；
 *   · 与词面结果用 RRF（Reciprocal Rank Fusion）融合，不引入向量、不调外部服务。
 */

/** 实体归一化：小写、去首尾空白、压缩内部空格。 */
export function normalizeEntity(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * 建实体共现图。
 * @param records - 记录数组，需含 id 与 entities。
 * @returns 节点表、边表、以及 recordId → 实体列表的反查表。
 */
export function buildEntityGraph(records) {
  const nodes = new Map()
  const edges = new Map()
  const byRecord = new Map()

  for (const record of records) {
    const raw = Array.isArray(record?.entities) ? record.entities : []
    const entities = [...new Set(raw.map(normalizeEntity).filter((entity) => entity !== ''))].slice(0, 12)
    byRecord.set(record.id, entities)
    for (const entity of entities) {
      const node = nodes.get(entity) ?? { entity, weight: 0, records: new Set() }
      node.weight += 1
      node.records.add(record.id)
      nodes.set(entity, node)
    }
    // 同一记忆里的实体两两连边（无向，键按字典序去重）
    for (let index = 0; index < entities.length; index += 1) {
      for (let other = index + 1; other < entities.length; other += 1) {
        const [left, right] = [entities[index], entities[other]].sort()
        const key = `${left}\u0000${right}`
        const edge = edges.get(key) ?? { a: left, b: right, weight: 0, records: new Set() }
        edge.weight += 1
        edge.records.add(record.id)
        edges.set(key, edge)
      }
    }
  }

  return { nodes, edges: [...edges.values()], byRecord }
}

/**
 * 在实体图上跑 PageRank，返回归一化到 0..1 的重要性。
 * @param graph - buildEntityGraph 的返回值。
 * @param options.iterations - 迭代轮数。
 * @param options.damping - 阻尼系数。
 */
export function pagerank(graph, options = {}) {
  const iterations = Math.max(1, options.iterations ?? 20)
  const damping = Math.min(0.99, Math.max(0.1, options.damping ?? 0.85))
  const entities = [...graph.nodes.keys()]
  if (entities.length === 0) return new Map()
  const neighbors = new Map(entities.map((entity) => [entity, []]))
  for (const edge of graph.edges) {
    neighbors.get(edge.a)?.push({ to: edge.b, weight: edge.weight })
    neighbors.get(edge.b)?.push({ to: edge.a, weight: edge.weight })
  }
  let rank = new Map(entities.map((entity) => [entity, 1 / entities.length]))
  for (let round = 0; round < iterations; round += 1) {
    const next = new Map(entities.map((entity) => [entity, (1 - damping) / entities.length]))
    for (const entity of entities) {
      const out = neighbors.get(entity) ?? []
      const total = out.reduce((sum, link) => sum + link.weight, 0)
      if (total === 0) continue
      const share = (rank.get(entity) ?? 0) * damping
      for (const link of out) next.set(link.to, (next.get(link.to) ?? 0) + (share * link.weight) / total)
    }
    rank = next
  }
  const max = Math.max(...rank.values())
  if (!(max > 0)) return rank
  for (const [entity, value] of rank) rank.set(entity, value / max)
  return rank
}

/**
 * 从若干种子记录出发，沿实体跳数扩展出相关记录。
 * @param graph - buildEntityGraph 的返回值。
 * @param seedIds - 种子记录 id。
 * @param options.hops - 扩展跳数（1–2）。
 * @param options.rank - PageRank 结果，用于加权。
 * @param options.exclude - 排除的记录 id 集合（通常是种子自己）。
 * @returns recordId → 扩展得分（0..1，累加后归一）。
 */
export function expandFromSeeds(graph, seedIds, options = {}) {
  const hops = Math.min(2, Math.max(1, options.hops ?? 1))
  const rank = options.rank ?? pagerank(graph)
  const exclude = options.exclude ?? new Set()
  const scores = new Map()
  let frontier = new Set()
  for (const id of seedIds) {
    for (const entity of graph.byRecord.get(id) ?? []) frontier.add(entity)
  }
  const visited = new Set(frontier)
  for (let hop = 0; hop < hops && frontier.size > 0; hop += 1) {
    const next = new Set()
    const decay = 1 / (hop + 1)
    for (const entity of frontier) {
      const importance = rank.get(entity) ?? 0
      // 直接持有该实体的记录（含只有一个实体的记录，它们没有边）
      const node = graph.nodes.get(entity)
      if (node !== undefined) {
        for (const recordId of node.records) {
          if (exclude.has(recordId) || seedIds.includes(recordId)) continue
          const bonus = decay * (0.5 + 0.5 * importance)
          scores.set(recordId, (scores.get(recordId) ?? 0) + bonus)
        }
      }
      for (const edge of graph.edges) {
        if (edge.a !== entity && edge.b !== entity) continue
        const other = edge.a === entity ? edge.b : edge.a
        for (const recordId of edge.records) {
          if (exclude.has(recordId) || seedIds.includes(recordId)) continue
          const bonus = decay * (0.5 + 0.5 * importance) * Math.min(1, edge.weight / 2)
          scores.set(recordId, (scores.get(recordId) ?? 0) + bonus)
        }
        if (!visited.has(other)) {
          visited.add(other)
          next.add(other)
        }
      }
    }
    frontier = next
  }
  const max = Math.max(0, ...scores.values())
  if (max > 0) for (const [id, value] of scores) scores.set(id, value / max)
  return scores
}

/**
 * Reciprocal Rank Fusion：把多路有序结果合成一个分数表。
 * 名次越靠前分越高，出现多路的条目会被抬起来。
 */
export function reciprocalRankFusion(lists, k = 60) {
  const fused = new Map()
  for (const list of lists) {
    for (let index = 0; index < list.length; index += 1) {
      const id = typeof list[index] === 'string' ? list[index] : list[index]?.id
      if (typeof id !== 'string' || id === '') continue
      fused.set(id, (fused.get(id) ?? 0) + 1 / (k + index + 1))
    }
  }
  return fused
}

/** 按融合分数排序，返回 id 数组。 */
export function sortByScore(scores) {
  return [...scores.entries()].sort((left, right) => right[1] - left[1]).map(([id]) => id)
}
