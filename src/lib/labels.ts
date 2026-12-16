import type { Core } from 'cytoscape'

export const labelLimit = 80

type Point = { x: number; y: number }
type Box = Point & { halfWidth: number; halfHeight: number }
type Segment = { a: Point; b: Point; padding: number }

export function markerDiameter(diameter: number, zoom: number, points: Point[], index: number) {
  const { x, y } = points[index]
  let nearestSquared = Infinity
  for (let i = 0; i < points.length; i++) {
    if (i === index) continue
    const distance = (points[i].x - x) ** 2 + (points[i].y - y) ** 2
    nearestSquared = Math.min(nearestSquared, distance)
  }

  // Keep markers legible in the overview and leave a gap between close neighbors.
  const scale = Math.min(1.7, Math.max(0.6, 0.44 / zoom))
  const limit = Math.max(10, Math.sqrt(nearestSquared) * 0.65)
  return Math.min(diameter * scale, limit)
}

function overlaps(a: Box, b: Box) {
  return (
    Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth &&
    Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight
  )
}

function intersects(box: Box, { a, b, padding }: Segment) {
  const x = box.x - a.x
  const y = box.y - a.y
  const dx = b.x - a.x
  const dy = b.y - a.y
  const w = box.halfWidth + padding
  const h = box.halfHeight + padding

  // Check separation along the screen axes, then perpendicular to the edge.
  if (Math.abs(x - dx / 2) > w + Math.abs(dx) / 2) return false
  if (Math.abs(y - dy / 2) > h + Math.abs(dy) / 2) return false
  return Math.abs(x * dy - y * dx) <= w * Math.abs(dy) + h * Math.abs(dx)
}

export function labelPosition(
  mark: Box,
  halfWidth: number,
  halfHeight: number,
  width: number,
  height: number,
  occupied: Box[],
  edges: Segment[],
) {
  const dx = mark.halfWidth + halfWidth + 2
  const dy = mark.halfHeight + halfHeight + 2
  const choices = [
    [0, dy],
    [0, -dy],
    [dx, 0],
    [-dx, 0],
    [dx, dy],
    [-dx, dy],
    [dx, -dy],
    [-dx, -dy],
  ]

  let best: Box | undefined
  let fewest = Infinity
  for (const [offsetX, offsetY] of choices) {
    const box = { x: mark.x + offsetX, y: mark.y + offsetY, halfWidth, halfHeight }
    if (
      box.x - halfWidth < 0 ||
      box.x + halfWidth > width ||
      box.y - halfHeight < 0 ||
      box.y + halfHeight > height
    )
      continue
    if (occupied.some((other) => overlaps(box, other))) continue

    // In a dense hub all choices may cover edges. Keep the least obstructive label.
    let covered = 0
    for (const edge of edges) {
      if (intersects(box, edge)) covered++
      if (covered >= fewest) break
    }
    if (covered === 0) return box
    if (covered < fewest) {
      best = box
      fewest = covered
    }
  }
  return best
}

// Place labels in screen coordinates so fitting a deep graph never shrinks the
// text to a few pixels. Nodes arrive in hop order, giving the focus first choice.
export function drawLabels(view: Core, canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const scale = window.devicePixelRatio
  const width = view.width()
  const height = view.height()
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale)
    canvas.height = Math.round(height * scale)
  }
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.clearRect(0, 0, width, height)
  const nodes = view.nodes()

  const marks = nodes.map((node) => {
    const radius = node.renderedWidth() / 2 + 2
    return { ...node.renderedPosition(), halfWidth: radius, halfHeight: radius }
  })
  const edges = view.edges().map((edge) => ({
    a: edge.source().renderedPosition(),
    b: edge.target().renderedPosition(),
    padding: edge.renderedWidth() / 2,
  }))
  const occupied: Box[] = [...marks]
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 4
  ctx.strokeStyle = 'white'
  ctx.fillStyle = '#303b50'
  const family = getComputedStyle(canvas).fontFamily
  const size = Math.max(12, Math.min(18, 13 * view.zoom()))
  nodes.forEach((node, i) => {
    const { x, y } = marks[i]
    if (x < 0 || y < 0 || x > width || y > height) return
    const text = node.data('label')
    ctx.font = i === 0 ? '800 ' + (size + 1) + 'px ' + family : '600 ' + size + 'px ' + family
    const halfWidth = ctx.measureText(text).width / 2 + 3
    const halfHeight = size / 2 + 2
    const box = labelPosition(marks[i], halfWidth, halfHeight, width, height, occupied, edges)
    if (!box) return
    occupied.push(box)
    ctx.strokeText(text, box.x, box.y)
    ctx.fillText(text, box.x, box.y)
  })
}
