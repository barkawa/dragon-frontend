import test from 'node:test'
import assert from 'node:assert/strict'
import { createLayout } from '../src/lib/layout.ts'

test('a branching network leaves space for labels and keeps unrelated markers clear of edges', () => {
  const features = Array.from({ length: 14 }, (_, id) => ({
    id,
    gene: id === 1 ? 'LONG_GENE_NAME' : 'A' + id,
    methylation: id % 2 === 0,
  }))
  const ids = features.map((f) => f.id)
  const edges = ids
    .slice(1)
    .map((target) => ({
      source: Math.floor((target - 1) / 3),
      target,
      correlation: 0.3,
      adjusted: 0.01,
    }))
  const { simulation, nodes } = createLayout(ids, edges, features)
  simulation.tick(140)
  assert.equal(nodes[0].x, 0)
  assert.equal(nodes[0].y, 0)

  for (const node of nodes) {
    for (const other of nodes) {
      if (node === other) continue
      assert.ok(Math.hypot(node.x - other.x, node.y - other.y) > node.radius + other.radius - 2)
    }
    for (const { source, target } of edges) {
      const a = nodes[source]
      const b = nodes[target]
      if (node === a || node === b) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = ((node.x - a.x) * dx + (node.y - a.y) * dy) / (dx * dx + dy * dy)
      if (t > 0 && t < 1) assert.ok(Math.hypot(node.x - a.x - t * dx, node.y - a.y - t * dy) > 22)
    }
  }
})
