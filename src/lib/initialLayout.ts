import type { Edge, Feature } from './network.ts'

type Point = { x: number; y: number }
type Link = { a: Point; b: Point }

// Each hop gets its own ring. Visit siblings together in the supplied order.
function seedRings(root: number, edges: Edge[]) {
  const adjacency = new Map<number, number[]>()
  function connect(a: number, b: number) {
    const neighbors = adjacency.get(a)
    if (neighbors) neighbors.push(b)
    else adjacency.set(a, [b])
  }
  for (const { source, target } of edges) {
    connect(source, target)
    connect(target, source)
  }

  const seen = new Set([root])
  const rings = [[root]]
  for (const ring of rings) {
    const next: number[] = []
    for (const id of ring) {
      for (const neighbor of adjacency.get(id) ?? []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        next.push(neighbor)
      }
    }
    if (next.length) rings.push(next)
  }

  const step = Math.max(1.2, Math.sqrt(seen.size) * 0.63) / Math.max(1, rings.length - 1)
  return rings.flatMap((ring, hop) =>
    ring.map((id, i) => {
      const angle = ((i + (hop - 1) * 0.23) * 2 * Math.PI) / ring.length - Math.PI / 2
      return { id, x: Math.cos(angle) * step * hop, y: Math.sin(angle) * step * hop, dx: 0, dy: 0 }
    }),
  )
}

export function distanceSquared(p: Point, { a, b }: Link) {
  const x = b.x - a.x
  const y = b.y - a.y
  const projection = ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1)
  const t = Math.max(0, Math.min(1, projection))
  return (p.x - a.x - t * x) ** 2 + (p.y - a.y - t * y) ** 2
}

function side({ a, b }: Link, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}

export function crosses(edge: Link, other: Link) {
  return (
    side(edge, other.a) * side(edge, other.b) < 0 && side(other, edge.a) * side(other, edge.b) < 0
  )
}

// Evaluate only geometry affected by moving this point. Penalize crossings,
// lines through unrelated nodes, and cramped or excessively long connections.
function penalty(p: Point, incident: Link[], points: Point[], links: Link[]) {
  let score = 0
  for (const other of points) {
    if (other === p) continue
    const gap = Math.hypot(p.x - other.x, p.y - other.y)
    score += 10 * Math.max(0, 0.65 - gap)
  }
  for (const link of links) {
    if (link.a !== p && link.b !== p && distanceSquared(p, link) < 0.04) score += 0.6
  }
  for (const edge of incident) {
    const { a, b } = edge
    score += 0.08 * (Math.hypot(a.x - b.x, a.y - b.y) - 1.3) ** 2
    for (const other of links) {
      if (crosses(edge, other)) score++
    }
    for (const other of points) {
      if (other !== a && other !== b && distanceSquared(other, edge) < 0.04) score += 0.6
    }
  }
  return score
}

function untangle(points: Point[], links: Link[]) {
  const incident = points.map((p) => links.filter(({ a, b }) => a === p || b === p))
  for (const step of [0.48, 0.28, 0.15]) {
    points.forEach((point, i) => {
      const { x, y } = point
      let best = { x, y, score: penalty(point, incident[i], points, links) }
      for (let j = 0; j < 8; j++) {
        point.x = x + step * Math.cos((j * Math.PI) / 4)
        point.y = y + step * Math.sin((j * Math.PI) / 4)
        const score = penalty(point, incident[i], points, links) + 0.08
        if (score < best.score) best = { x: point.x, y: point.y, score }
      }
      point.x = best.x
      point.y = best.y
    })
  }
}

// Fruchterman–Reingold relaxation. Let the focus move with its branch while
// arranging the graph. Pin it only once the initial layout has settled.
export function initialLayout(ids: number[], edges: Edge[], features: Feature[], order?: Edge[]) {
  const root = ids[0]
  // Start with the strongest connections unless trying an alternative order.
  const neighbors =
    order ?? [...edges].sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation))
  const points = seedRings(root, neighbors)
  const byId = new Map(points.map((p) => [p.id, p]))
  const links = edges.map((edge) => ({ a: byId.get(edge.source)!, b: byId.get(edge.target)! }))
  const iterations = 125

  for (let i = 0; i < iterations; i++) {
    for (const p of points) {
      p.dx = -0.12 * p.x
      p.dy = -0.12 * p.y
    }

    for (let j = 0; j < points.length; j++) {
      const a = points[j]
      for (let k = j + 1; k < points.length; k++) {
        const b = points[k]
        const x = a.x - b.x
        const y = a.y - b.y
        const strength = 1 / (x * x + y * y + 0.015)
        a.dx += x * strength
        a.dy += y * strength
        b.dx -= x * strength
        b.dy -= y * strength
      }
    }

    for (const { a, b } of links) {
      const x = a.x - b.x
      const y = a.y - b.y
      const strength = 1.25 * Math.sqrt(x * x + y * y)
      a.dx -= x * strength
      a.dy -= y * strength
      b.dx += x * strength
      b.dy += y * strength
    }

    const temperature = 0.65 * (1 - i / iterations) ** 1.3 + 0.012
    for (const p of points) {
      const scale = Math.min(1, temperature / (Math.hypot(p.dx, p.dy) || 1))
      p.x += p.dx * scale
      p.y += p.dy * scale
    }
  }

  untangle(points, links)

  const origin = byId.get(root)!
  return ids.map((id) => {
    const point = byId.get(id)!
    const x = (point.x - origin.x) * 140
    const y = (point.y - origin.y) * 140
    const radius = Math.max(39, features[id].gene.length * 4 + 10)
    return {
      id,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      fx: id === root ? 0 : undefined,
      fy: id === root ? 0 : undefined,
    }
  })
}
