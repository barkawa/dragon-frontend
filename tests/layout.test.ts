import test from 'node:test'
import assert from 'node:assert/strict'
import { bestOrientation, measureOrientations, rotate } from '../src/lib/orientation.ts'
import { labelPosition, markerDiameter } from '../src/lib/labels.ts'
import { createLayout, layoutPenalty, settleLayout } from '../src/lib/layout.ts'

test('a branching network leaves space for labels and keeps unrelated markers clear of edges', () => {
  const features = Array.from({ length: 14 }, (_, id) => ({
    id,
    gene: id === 1 ? 'LONG_GENE_NAME' : 'A' + id,
    methylation: id % 2 === 0,
  }))
  const ids = features.map((f) => f.id)
  const edges = ids.slice(1).map((target) => ({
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

test('five-hop branches stay separated and live dragging preserves the focus', () => {
  const ids = Array.from({ length: 21 }, (_, i) => i)
  const features = ids.map((id) => ({ id, gene: 'Gene' + id, methylation: id % 2 === 0 }))
  const edges = ids.slice(1).map((target) => ({
    source: Math.max(0, target - 4),
    target,
    correlation: 1 / target,
    adjusted: 0.001,
  }))
  const { simulation, nodes } = createLayout(ids, edges, features)
  simulation.tick(140)

  // Each branch should follow a direct path instead of folding back across itself.
  for (const end of nodes.slice(-4)) {
    let length = 0
    for (let i = end.id; i > 0; i -= 4) {
      const parent = nodes[Math.max(0, i - 4)]
      length += Math.hypot(nodes[i].x - parent.x, nodes[i].y - parent.y)
    }
    assert.ok(Math.hypot(end.x, end.y) > length * 0.75)
  }

  const neighbor = nodes[13]
  const before = neighbor.x
  nodes[17].fx = nodes[17].x + 200
  nodes[17].fy = nodes[17].y
  simulation.alpha(0.18).tick(30)
  assert.ok(Math.abs(neighbor.x - before) > 1)
  assert.equal(nodes[0].x, 0)
  assert.equal(nodes[0].y, 0)
})

test('alternative orders untangle a loop without changing the network', async () => {
  const ids = [0, 1, 2, 3, 4, 5, 6]
  const features = ids.map((id) => ({ id, gene: 'Gene' + id, methylation: false }))
  const edges = ids.slice(1).map((target) => ({
    source: target <= 3 ? 0 : 1,
    target,
    correlation: 1 / target,
    adjusted: 0.01,
  }))
  edges.push({ source: 3, target: 6, correlation: 0.3, adjusted: 0.01 })
  const original = structuredClone(edges)
  const first = createLayout(ids, edges, features)
  first.simulation.tick(140)
  assert.ok(layoutPenalty(first, edges) > 0)

  const result = await settleLayout(ids, edges, features, () => false)
  assert.ok(result)
  assert.equal(layoutPenalty(result, edges), 0)
  assert.deepEqual(
    result.nodes.map((node) => node.id),
    ids,
  )
  const repeat = await settleLayout(ids, edges, features, () => false)
  assert.deepEqual(repeat?.nodes, result.nodes)
  assert.deepEqual(edges, original)

  const cancelled = await settleLayout(ids, edges, features, () => true)
  assert.equal(cancelled, undefined)
})

test('orientation follows the viewport and drag coordinates round-trip', () => {
  const nodes = [
    { x: 0, y: 0 },
    { x: 0, y: 500 },
    { x: 0, y: 1000 },
  ]
  const choices = measureOrientations(nodes)
  const wide = bestOrientation(choices, 1200, 500)
  const tall = bestOrientation(choices, 500, 1200)
  assert.ok(wide.width > wide.height)
  assert.ok(tall.height > tall.width)
  assert.deepEqual(rotate(nodes[0], wide), { x: 0, y: 0 })

  const dropped = { x: -125, y: 300 }
  const model = rotate(dropped, { cos: wide.cos, sin: -wide.sin })
  const rendered = rotate(model, wide)
  assert.ok(Math.hypot(rendered.x - dropped.x, rendered.y - dropped.y) < 1e-8)
})

test('marker size responds to zoom and nearby nodes', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 20, y: 0 },
    { x: 200, y: 0 },
  ]
  assert.ok(markerDiameter(30, 1, points, 0) < markerDiameter(30, 1, points, 2))
  assert.ok(markerDiameter(30, 0.3, points, 2) > markerDiameter(30, 1, points, 2))
  assert.ok(markerDiameter(30, 1, [points[0]], 0) > 0)
})

test('labels avoid edges and prefer the fewest conflicts in a crowded hub', () => {
  const mark = { x: 100, y: 100, halfWidth: 8, halfHeight: 8 }
  const down = { a: mark, b: { x: 100, y: 180 }, padding: 1 }
  const above = labelPosition(mark, 15, 7, 200, 200, [mark], [down])
  assert.ok(above && above.y < mark.y)

  const up = { a: mark, b: { x: 100, y: 0 }, padding: 1 }
  const narrow = { ...mark, x: 20 }
  const edges = [down, down, up].map(({ b, padding }) => ({
    a: narrow,
    b: { x: 20, y: b.y },
    padding,
  }))
  const fallback = labelPosition(narrow, 15, 7, 40, 200, [narrow], edges)
  assert.ok(fallback && fallback.y < narrow.y)
  assert.equal(
    labelPosition(narrow, 15, 7, 40, 200, [{ ...narrow, halfHeight: 100 }], edges),
    undefined,
  )
})
