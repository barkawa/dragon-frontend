export type Strand = '+' | '-' | null

export type Marker = {
  position: number
  level: number
  kind: 'promoter' | 'other' | 'start' | 'neighbor'
  strand?: Strand
}

export type Track = {
  chromosome: string
  strand: Strand
  left: number
  right: number
  islands: [number, number][]
  markers: Marker[]
}

export const partitionCount = 64

export function partitionFor(gene: string) {
  let hash = 0
  for (const letter of gene) hash = (hash * 31 + letter.charCodeAt(0)) % partitionCount
  return hash
}
