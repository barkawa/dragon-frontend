import { initialLayout } from './initialLayout.ts'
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

export function createLayout(ids: number[], edges: Edge[], features: Feature[]) {
  // A single ring and very large networks use the scalable D3 layout directly.
  const root = ids[0]
  const hasBranches =
    ids.length - 1 > edges.filter((edge) => edge.source === root || edge.target === root).length
  const compact = hasBranches && ids.length <= 175 && edges.length <= 400
  const nodes = compact
    ? initialLayout(ids, edges, features)
    : startingPositions(ids, edges, features)
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const links = edges.map((edge) => ({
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
