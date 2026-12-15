import test from 'node:test'
import assert from 'node:assert/strict'
import { Network, parseFeature, search, edgeStyle } from '../src/lib/network.ts'
import { readNetwork } from '../src/lib/read.ts'

function example() {
  const network = new Network(5)
  network.features = ['TP53_expr', 'TP53_methylation', 'TP53BP1_expr', 'A_B_expr', 'RB1_expr'].map(
    parseFeature,
  )
  network.source.set([0, 2, 1, 3, 4])
  network.target.set([1, 0, 2, 1, 0])
  network.adjusted.set([0.002, 0.003, 0.001, 0.004, 0.005])
  network.correlation.set([-0.3, 0.2, 0.1, 0.4, 0.7])
  return network
}

test('feature names keep internal underscores and distinguish measurement types', () => {
  const { features } = example()
  assert.deepEqual(features[3], { id: 3, gene: 'A_B', methylation: false })
  assert.throws(() => parseFeature('TP53', 0))
  assert.deepEqual(
    search(features, ' tp53 ').map((f) => f.id),
    [0, 1, 2],
  )
  assert.deepEqual(
    search(features, 'p53b').map((f) => f.id),
    [2],
  )
  assert.deepEqual(search(features, 'unknown'), [])
})

test('cutoff excludes equality and isolated features remain selectable', () => {
  const network = example()
  const index = network.filter(0.005)
  assert.equal(index.maximum, 0.4)
  assert.deepEqual(network.neighborhood(index, 4, 10).ids, [4])
  assert.equal(network.neighborhood(network.filter(0.006), 4, 1).edges.length, 1)
})

test('depth follows both directions and includes edges between neighbors exactly once', () => {
  const network = example()
  const index = network.filter(0.005)
  assert.deepEqual(network.neighborhood(index, 0, 0).counts, { nodes: 1, edges: 0 })
  const first = network.neighborhood(index, 0, 1)
  assert.deepEqual(first.ids, [0, 1, 2])
  assert.equal(first.edges.length, 3)
  assert.deepEqual(network.neighborhood(index, 0, 2).counts, { nodes: 4, edges: 4 })
  assert.deepEqual(network.neighborhood(index, 0, 100).ids, [0, 1, 2, 3])
})

test('color diverges by sign and width increases with absolute correlation', () => {
  assert.equal(edgeStyle(0, 0).color, 'rgb(204,210,217)')
  assert.equal(edgeStyle(-0.5, 0.5).color, 'rgb(27,94,196)')
  assert.equal(edgeStyle(0.5, 0.5).color, 'rgb(208,36,49)')
  assert.equal(edgeStyle(-0.1, 0.5).width, edgeStyle(0.1, 0.5).width)
  assert.ok(edgeStyle(0.2, 0.5).width > edgeStyle(0.1, 0.5).width)
})

test('rejects invalid files', async () => {
  await assert.rejects(readNetwork(new Blob(['bad file']), () => {}))
})
