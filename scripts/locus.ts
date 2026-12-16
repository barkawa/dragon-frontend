import type { Marker, Strand, Track } from '../src/lib/tracks.ts'

type Annotation = { gene: string; transcript: string; distance: number }
type Probe = {
  position: number
  island: string
  annotations: Annotation[]
}

function parseProbe(row: string): Probe {
  const [, position, , , , , names, , ids, distances, island] = row.split('\t')
  const transcripts = ids.split(';')
  const offsets = distances.split(';')
  const annotations = names.split(';').map((gene, index) => {
    const distance = Number(offsets[index])
    const transcript = transcripts[index]
    if (!Number.isInteger(distance) || !transcript) throw new Error('Invalid transcript annotation')
    return { gene, transcript, distance }
  })
  return { position: Number(position), island, annotations }
}

function promoter(probe: Probe) {
  let winner: Annotation | undefined
  for (const annotation of probe.annotations) {
    const { distance, gene } = annotation
    if (distance <= -1500 || distance >= 0) continue
    if (
      !winner ||
      distance > winner.distance ||
      (distance === winner.distance && gene < winner.gene)
    ) {
      winner = annotation
    }
  }
  return winner
}

function transcriptStarts(probes: Probe[], gene: string, selected?: Set<string>) {
  // For a given transcript, each strand must imply the same start across all probes.
  const candidates = new Map<string, { plus?: number; minus?: number }>()
  for (const probe of probes) {
    for (const annotation of probe.annotations) {
      if (annotation.gene !== gene) continue
      const { transcript, distance } = annotation
      const plus = probe.position - distance
      const minus = probe.position + distance
      const starts = candidates.get(transcript)
      if (!starts) {
        candidates.set(transcript, { plus, minus })
      } else {
        if (starts.plus !== plus) delete starts.plus
        if (starts.minus !== minus) delete starts.minus
      }
    }
  }

  const supported = new Set<Strand>()
  for (const { plus, minus } of candidates.values()) {
    if (plus !== undefined && minus === undefined) supported.add('+')
    if (minus !== undefined && plus === undefined) supported.add('-')
  }
  const strand = supported.size === 1 ? [...supported][0] : null
  const positions = new Set<number>()
  for (const [transcript, { plus, minus }] of candidates) {
    if (selected && !selected.has(transcript)) continue
    if (strand === null && plus !== undefined && minus !== undefined && plus !== minus) continue
    const position = strand === '+' ? plus : strand === '-' ? minus : (plus ?? minus)
    if (position !== undefined) positions.add(position)
  }
  return { strand, positions: [...positions].sort((a, b) => a - b) }
}

function placeMarkers(markers: Marker[], gap: number) {
  const occupied = new Map<number, number[]>()
  for (const marker of markers) {
    // Prefer the baseline, then alternate above and below it.
    for (let level = 0; ; level = level > 0 ? -level : 1 - level) {
      const neighbors = occupied.get(level) ?? []
      if (neighbors.some((position) => Math.abs(marker.position - position) < gap)) continue
      marker.level = level
      neighbors.push(marker.position)
      occupied.set(level, neighbors)
      break
    }
  }
}

function locus(gene: string, chromosome: string, probes: Probe[]): Track {
  probes.sort((a, b) => a.position - b.position)
  const { strand, positions } = transcriptStarts(probes, gene)
  const markers: Marker[] = positions.map((position) => ({
    position,
    level: 0,
    kind: 'start',
    strand,
  }))
  const otherGenes = new Map<string, Set<string>>()
  const probeMarkers: Marker[] = []
  const intervals = new Set<string>()
  for (const probe of probes) {
    const winner = promoter(probe)
    if (winner && winner.gene !== gene) {
      const transcripts = otherGenes.get(winner.gene) ?? new Set<string>()
      transcripts.add(winner.transcript)
      otherGenes.set(winner.gene, transcripts)
    }
    probeMarkers.push({
      position: probe.position,
      level: 0,
      kind: winner?.gene === gene ? 'promoter' : 'other',
    })
    const [, islandChromosome, interval] = probe.island.split(':')
    if (islandChromosome === chromosome) intervals.add(interval)
  }

  // Infer neighboring strands from all shared probes, but draw only winning transcripts.
  const neighbors = new Map<string, Marker>()
  for (const [name, transcripts] of otherGenes) {
    const starts = transcriptStarts(probes, name, transcripts)
    for (const position of starts.positions) {
      neighbors.set(position + ':' + starts.strand, {
        position,
        level: 0,
        kind: 'neighbor',
        strand: starts.strand,
      })
    }
  }
  const strandOrder: Strand[] = [null, '+', '-']
  const otherStarts = [...neighbors.values()].sort(
    (a, b) =>
      a.position - b.position ||
      strandOrder.indexOf(a.strand ?? null) - strandOrder.indexOf(b.strand ?? null),
  )
  markers.push(...otherStarts)
  markers.push(...probeMarkers)

  const islands = [...intervals].map(
    (interval) => interval.split('-').map(Number) as [number, number],
  )
  const bounds = [...markers.map((marker) => marker.position), ...islands.flat()]
  const lower = Math.min(...bounds)
  const upper = Math.max(...bounds)
  const padding = Math.max(100, (upper - lower) * 0.04)
  const left = Math.max(0, lower - padding)
  const right = upper + padding
  placeMarkers(markers, (right - left) * 0.01)
  return { chromosome, strand, left, right, islands, markers }
}

export function tracksFor(gene: string, rows: string[]) {
  const chromosomes = Map.groupBy(rows, (row) => row.split('\t', 1)[0])
  return [...chromosomes.keys()]
    .sort()
    .map((chromosome) => locus(gene, chromosome, chromosomes.get(chromosome)!.map(parseProbe)))
}
