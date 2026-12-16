import type { Core } from 'cytoscape'

export const labelLimit = 80

type Box = { x: number; y: number; halfWidth: number; halfHeight: number }

function overlaps(a: Box, b: Box) {
  return (
    Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth &&
    Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight
  )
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
    const { x, y, halfWidth: radius } = marks[i]
    if (x < 0 || y < 0 || x > width || y > height) return
    const text = node.data('label')
    ctx.font = i === 0 ? '800 ' + (size + 1) + 'px ' + family : '600 ' + size + 'px ' + family
    const halfWidth = ctx.measureText(text).width / 2 + 3
    const halfHeight = size / 2 + 2
    const dx = radius + halfWidth + 2
    const dy = radius + halfHeight + 2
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
    for (const [offsetX, offsetY] of choices) {
      const box = { x: x + offsetX, y: y + offsetY, halfWidth, halfHeight }
      if (
        box.x - halfWidth < 0 ||
        box.x + halfWidth > width ||
        box.y - halfHeight < 0 ||
        box.y + halfHeight > height
      )
        continue
      if (occupied.some((other) => overlaps(box, other))) continue
      occupied.push(box)
      ctx.strokeText(text, box.x, box.y)
      ctx.fillText(text, box.x, box.y)
      break
    }
  })
}
