type Point = { x: number; y: number }
type Rotation = { cos: number; sin: number }
type Orientation = Rotation & { width: number; height: number }

export function rotate({ x, y }: Point, { cos, sin }: Rotation) {
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

// Measure each orientation once in the worker. A resize only needs to
// compare these bounds, even for a graph with thousands of nodes.
export function measureOrientations(nodes: Point[]) {
  const orientations: Orientation[] = []
  for (let degrees = 0; degrees < 180; degrees += 5) {
    const angle = (degrees * Math.PI) / 180
    const rotation = { cos: Math.cos(angle), sin: Math.sin(angle) }
    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity

    for (const node of nodes) {
      const { x, y } = rotate(node, rotation)
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }

    // Include the largest marker and its border in the estimated bounds.
    orientations.push({ ...rotation, width: right - left + 42, height: bottom - top + 42 })
  }
  return orientations
}

export const fitPadding = 65
export const maxFitZoom = 1.35

export function bestOrientation(orientations: Orientation[], width: number, height: number) {
  let best = orientations[0]
  let bestZoom = 0
  for (const option of orientations) {
    const zoom = Math.min(
      (width - 2 * fitPadding) / option.width,
      (height - 2 * fitPadding) / option.height,
      maxFitZoom,
    )
    if (zoom > bestZoom * 1.01) {
      best = option
      bestZoom = zoom
    }
  }
  return best
}
