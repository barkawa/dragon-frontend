import { crosses, distanceSquared, initialLayout } from './initialLayout.ts'
import { forceSimulation, forceLink, forceManyBody, forceCollide, forceX, forceY } from 'd3-force'
import type { Edge, Feature } from './network.ts'

export type LayoutNode = {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  fx?: number
  fy?: number
  radius: number
}

// Give connected branches adjacent starting angles instead of arranging them by file order.
function startingPositions(ids: number[], edges: Edge[], features: Feature[]) {
  const neighbors = new Map(ids.map((id) => [id, [] as number[]]))
  for (const { source, target } of edges) {
    neighbors.get(source)!.push(target)
    neighbors.get(target)!.push(source)
  }
  const root = ids[0]
  // In deeper views, visit hubs first to group their descendants in the same sector.
  if (neighbors.get(root)!.length < ids.length - 1) {
    for (const adjacent of neighbors.values()) {
      adjacent.sort((a, b) => neighbors.get(a)!.length - neighbors.get(b)!.length)
    }
  }

  const depth = new Map([[root, 0]])
  // Neighborhood IDs arrive in breadth-first order.
  for (const id of ids) {
    for (const next of neighbors.get(id)!) {
      if (!depth.has(next)) depth.set(next, depth.get(id)! + 1)
    }
  }
  const order = new Map([[root, 0]])
  const stack = [...neighbors.get(root)!]
  while (stack.length) {
    const id = stack.pop()!
    if (order.has(id)) continue
    order.set(id, order.size)
    for (const next of neighbors.get(id)!) if (!order.has(next)) stack.push(next)
  }

  return ids.map((id): LayoutNode => {
    const angle = (2 * Math.PI * order.get(id)!) / ids.length
    const distance = depth.get(id)! * Math.max(150, Math.sqrt(ids.length) * 30)
    const radius = Math.max(50, features[id].gene.length * 5 + 12)
    if (id === root) return { id, x: 0, y: 0, vx: 0, vy: 0, fx: 0, fy: 0, radius }
    return {
      id,
      x: distance * Math.cos(angle),
      y: distance * Math.sin(angle),
      vx: 0,
      vy: 0,
      radius,
    }
  })
}

// Repel a marker from a nearby line segment, sharing the displacement with
// the endpoints so even an anchored marker can push a link out of its way.
function clearEdges(nodes: LayoutNode[], links: { source: LayoutNode; target: LayoutNode }[]) {
  return (alpha: number) => {
    // Let branches move across one another early, then clear the lines as the layout cools.
    const strength = Math.min(0.35, alpha * 8, 0.006 / alpha)
    for (const { source, target } of links) {
      const dx = target.x - source.x,
        dy = target.y - source.y
      const lengthSquared = dx * dx + dy * dy
      if (!lengthSquared) continue
      for (const node of nodes) {
        if (node === source || node === target) continue
        const x = node.x - source.x
        const y = node.y - source.y
        const t = (x * dx + y * dy) / lengthSquared
        if (t <= 0 || t >= 1) continue
        const cross = dx * y - dy * x
        const clearance = 42
        if (cross * cross >= clearance * clearance * lengthSquared) continue
        const length = Math.sqrt(lengthSquared)
        const push = (((cross < 0 ? -clearance : clearance) - cross / length) * strength) / length
        const px = -dy * push,
          py = dx * push
        node.vx += px
        node.vy += py
        source.vx -= px * (1 - t)
        source.vy -= py * (1 - t)
        target.vx -= px * t
        target.vy -= py * t
      }
    }
  }
}

export function createLayout(ids: number[], edges: Edge[], features: Feature[], order?: Edge[]) {
  // A single ring and very large networks use the scalable D3 layout directly.
  const root = ids[0]
  const hasBranches =
    ids.length - 1 > edges.filter((edge) => edge.source === root || edge.target === root).length
  const compact = hasBranches && ids.length <= 175 && edges.length <= 400

  // The ring seed visits neighbors from the front, while startingPositions
  // pops them from a stack. Give both the same traversal priority.
  // For single-hop hubs the spring order also affects where spokes settle.
  const springEdges = compact ? edges : (order ?? edges)
  const nodes = compact
    ? initialLayout(ids, edges, features, order?.toReversed())
    : startingPositions(ids, springEdges, features)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const links = springEdges.map((edge) => ({
    source: byId.get(edge.source)!,
    target: byId.get(edge.target)!,
  }))

  // Preserve the relaxed branch lengths during interactive dragging.
  const springs = forceLink(links).distance(155)
  if (compact)
    springs.distance(({ source, target }) => Math.hypot(source.x - target.x, source.y - target.y))
  const simulation = forceSimulation(nodes).stop().force('links', springs).alphaDecay(0.042)
  if (!compact) {
    simulation
      .force('charge', forceManyBody().strength(-1200))
      .force('x', forceX().strength(0.018))
      .force('y', forceY().strength(0.04))
  }

  simulation.force('spacing', forceCollide<LayoutNode>((node) => node.radius).iterations(2))

  // Keep the quadratic pass out of large layouts.
  if (nodes.length * links.length <= 120000)
    simulation.force('clearEdges', clearEdges(nodes, links))
  return { simulation, nodes, byId }
}

export type Layout = ReturnType<typeof createLayout>

// A line through an unrelated marker can suggest a false connection.
// Count it twice as heavily as a crossing between two lines.
export function layoutPenalty({ nodes, byId }: Layout, edges: Edge[]) {
  const links = edges.map(({ source, target }) => ({ a: byId.get(source)!, b: byId.get(target)! }))
  let score = 0
  for (const [i, link] of links.entries()) {
    for (let j = 0; j < i; j++) {
      if (crosses(link, links[j])) score++
    }

    for (const node of nodes) {
      if (node === link.a || node === link.b) continue
      if (distanceSquared(node, link) < 16 ** 2) score += 2
    }
  }
  return score
}

// Fixed seeds keep repeated visits reproducible. Only the traversal order
// changes, leaving the measured correlations and input rows intact.
function shuffledEdges(edges: Edge[], seed: number) {
  const ranked = edges.map((edge) => {
    seed = (seed * 16807) % 2147483647
    return { edge, rank: seed }
  })
  ranked.sort((a, b) => a.rank - b.rank)
  return ranked.map(({ edge }) => edge)
}

export async function settleLayout(
  ids: number[],
  edges: Edge[],
  features: Feature[],
  cancelled: () => boolean,
) {
  const attempts = ids.length <= 80 && edges.length <= 120 ? 8 : 1
  let best: Layout | undefined
  let lowestPenalty = Infinity

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (cancelled()) return
    }

    const order = attempt === 0 ? undefined : shuffledEdges(edges, attempt)
    const candidate = createLayout(ids, edges, features, order)
    for (let i = 0; i < 140; i += 10) {
      candidate.simulation.tick(10)
      if (ids.length > 100) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (cancelled()) return
      }
    }

    // Avoid quadratic scoring when there is no alternative to compare.
    if (attempts === 1) return candidate
    const score = layoutPenalty(candidate, edges)
    if (score === 0) return candidate
    if (score < lowestPenalty) {
      lowestPenalty = score
      best = candidate
    }
  }
  return best
}
