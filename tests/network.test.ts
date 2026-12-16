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

test('percentiles interpolate absolute correlations within the active cutoff', () => {
  const network = example()
  network.correlation[3] = -0.4
  const index = network.filter(0.005)
  assert.ok(Math.abs(index.correlationPercentile(95) - 0.385) < 1e-12)
  assert.ok(Math.abs(index.correlationPercentile(95.1) - 0.3853) < 1e-12)
  assert.equal(index.correlationPercentile(50), 0.25)
  assert.equal(index.correlationPercentile(0), 0.1)
  assert.equal(index.correlationPercentile(100), 0.4)
  assert.equal(network.filter(1).correlationPercentile(100), 0.7)
  assert.equal(network.filter(0.002).correlationPercentile(95), 0.1)
  assert.equal(network.filter(0.001).correlationPercentile(95), 0)
})

test('the 100th percentile keeps all edges tied for strongest magnitude', () => {
  const network = example()
  network.correlation.fill(-0.2)
  const index = network.filter(1)
  const minimum = index.correlationPercentile(100)
  assert.equal(minimum, 0.2)
  assert.equal(network.components(index, minimum)[0].size, 5)
})

test('strong components exclude weak internal edges and join across qualifying bridges', () => {
  const network = example()
  const index = network.filter(1)
  assert.deepEqual(network.components(index, 0.8), [])
  assert.deepEqual(network.components(index, 0.4), [
    { root: 3, size: 2 },
    { root: 4, size: 2 },
  ])
  assert.deepEqual(network.components(index, 0.3), [{ root: 0, size: 4 }])
  const graph = network.neighborhood(index, 0, Infinity, 0.2)
  assert.deepEqual(graph.counts, { nodes: 5, edges: 4 })
  assert.deepEqual(network.components(index, 0), [{ root: 0, size: 5 }])
  assert.deepEqual(network.components(network.filter(0.005), 0.4), [{ root: 3, size: 2 }])
})

test('unlimited traversal reaches both ends of a long chain and ranks larger groups first', () => {
  const network = new Network(101)
  network.features = Array.from({ length: 103 }, (_, id) => parseFeature('G' + id + '_expr', id))
  for (let i = 0; i < 101; i++) {
    network.source[i] = i
    network.target[i] = i + 1
  }
  network.target[100] = 102
  network.source[100] = 101
  const index = network.filter(1)
  assert.deepEqual(network.components(index, 0), [
    { root: 1, size: 101 },
    { root: 101, size: 2 },
  ])
  assert.equal(network.neighborhood(index, 1, Infinity).ids.length, 101)
})
