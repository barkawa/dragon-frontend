<script lang="ts">
  import { drawLabels, labelLimit } from './labels'
  import cytoscape from 'cytoscape'
  import { onMount, tick } from 'svelte'
  import Crosshair from '@lucide/svelte/icons/crosshair'
  import ChartNoAxesColumn from '@lucide/svelte/icons/chart-no-axes-column'
  import ProbeDialog from './ProbeDialog.svelte'
  import Plus from '@lucide/svelte/icons/plus'
  import Minus from '@lucide/svelte/icons/minus'
  import Maximize from '@lucide/svelte/icons/maximize'
  import type { Response, Frame, Drag } from './graph.worker'
  import { edgeStyle, type Feature } from './network'

  let {
    worker,
    graph,
    features,
    select,
  }: {
    worker?: Worker
    graph?: Extract<Response, { type: 'graph' }>
    features: Feature[]
    select: (id: number) => void
  } = $props()
  let container: HTMLDivElement
  let labels: HTMLCanvasElement
  let cy = $state.raw<cytoscape.Core>()
  let tip = $state<{ x: number; y: number; text: string }>()
  let probes: ProbeDialog
  let menu = $state<HTMLDivElement>()
  let target = $state.raw<Feature>()

  async function openMenu(feature: Feature, x: number, y: number, radius: number) {
    tip = undefined
    target = feature
    await tick()
    if (!target || !menu) return

    let left = x + radius + 10
    if (left + menu.offsetWidth > container.clientWidth - 4)
      left = x - radius - 10 - menu.offsetWidth
    const top = Math.min(y - menu.offsetHeight / 2, container.clientHeight - menu.offsetHeight - 4)
    menu.style.left = Math.max(4, left) + 'px'
    menu.style.top = Math.max(4, top) + 'px'
    menu.querySelector('button')?.focus({ preventScroll: true })
  }

  function dismissMenu(event: Event) {
    if (target && !menu?.contains(event.target as Node)) target = undefined
  }

  function fit() {
    if (!cy || !cy.nodes().length) return
    cy.fit(undefined, 65)
    if (cy.zoom() > 1.35) {
      cy.zoom(1.35)
      cy.center()
    }
  }
  function zoom(factor: number) {
    if (cy)
      cy.zoom({
        level: cy.zoom() * factor,
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      })
  }

  onMount(() => {
    const view = cytoscape({
      container,
      minZoom: 0.02,
      maxZoom: 4,
      boxSelectionEnabled: false,
      autounselectify: true,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': '#10786f',
            width: 30,
            height: 30,
            label: 'data(canvasLabel)',
            'font-family': getComputedStyle(container).fontFamily,
            'font-size': 13,
            color: '#303b50',
            'text-background-color': '#ffffff',
            'border-color': '#ffffff',
            'font-weight': 600,
            'text-valign': 'bottom',
            'text-margin-y': 6,
            'text-background-opacity': 0.92,
            'text-background-padding': '2px',
            'min-zoomed-font-size': 8,
            'border-width': 2,
          },
        },
        {
          selector: '.methylation',
          style: { shape: 'diamond', 'background-color': '#8056bf', width: 38, height: 38 },
        },
        {
          selector: '.root',
          style: {
            'border-width': 3,
            'border-color': '#303b50',
            'underlay-color': '#303b50',
            'font-weight': 800,
            'underlay-opacity': 0.12,
            'underlay-padding': 7,
            'text-margin-y': 11,
            'min-zoomed-font-size': 0,
          },
        },
        {
          selector: 'edge',
          style: { 'line-color': 'data(color)', width: 'data(width)', 'curve-style': 'straight' },
        },
        { selector: ':active', style: { 'overlay-opacity': 0 } },
      ],
    })
    view.on('drag dragfree', 'node', (event) => {
      if (!graph || !worker) return
      const node = event.target
      const { x, y } = node.position()
      worker.postMessage({
        type: 'drag',
        version: graph.version,
        id: Number(node.id()),
        x,
        y,
        released: event.type === 'dragfree',
      } satisfies Drag)
    })
    cy = view
    view.on('tap', 'node', (e) => {
      const { x, y } = e.target.renderedPosition()
      openMenu(features[Number(e.target.id())], x, y, e.target.renderedWidth() / 2)
    })
    view.on('drag viewport', () => (target = undefined))
    view.on('mousemove', 'node,edge', (e) => {
      if (target) return
      const item = e.target
      const data = item.data()
      const label = (id: string) => {
        const feature = features[Number(id)]
        return feature.gene + ' · ' + (feature.methylation ? 'Promoter methylation' : 'Expression')
      }
      const text = item.isNode()
        ? label(item.id())
        : [
            label(data.source),
            label(data.target),
            'Partial correlation  ' + data.correlation.toPrecision(4),
            'Adjusted p  ' + data.adjusted.toPrecision(4),
          ].join('\n')
      tip = {
        x: Math.max(4, Math.min(e.renderedPosition.x + 14, view.width() - 265)),
        y: Math.max(4, Math.min(e.renderedPosition.y + 14, view.height() - 130)),
        text,
      }
    })
    view.on('mouseout drag viewport', () => (tip = undefined))
    const observer = new ResizeObserver(() => {
      view.resize()
      fit()
    })
    observer.observe(container)
    return () => {
      observer.disconnect()
      view.destroy()
    }
  })

  $effect(() => {
    if (!cy) return
    target = undefined
    probes.close()
    tip = undefined
    cy.elements().remove()
    if (!graph) return
    const { maximum, version } = graph
    const useOverlay = graph.nodes.length <= labelLimit
    cy.add([
      ...graph.nodes.map(({ id, x, y }, i) => ({
        data: {
          id: String(id),
          label: features[id].gene,
          canvasLabel: useOverlay ? '' : features[id].gene,
        },
        position: { x, y },
        classes: [
          features[id].methylation ? 'methylation' : 'expression',
          ...(i === 0 ? ['root'] : []),
        ],
      })),
      ...graph.edges.map((edge) => ({
        data: {
          ...edge,
          source: String(edge.source),
          target: String(edge.target),
          ...edgeStyle(edge.correlation, maximum),
        },
      })),
    ])
    fit()

    const view = cy
    // Keep fine edges and small markers visible at overview scale.
    function updateOverview() {
      const scale = Math.min(1.7, Math.max(1, 0.44 / view.zoom()))
      view.batch(() => {
        view.nodes().forEach((node) => {
          const size = (node.hasClass('methylation') ? 38 : 30) * scale
          node.style({ width: size, height: size })
        })
        view.edges().forEach((edge) => {
          edge.style('width', edge.data('width') * scale)
        })
      })
    }
    const renderLabels = () => drawLabels(view, labels)
    if (useOverlay) {
      updateOverview()
      view.on('zoom', updateOverview)
      view.on('render', renderLabels)
    }

    const source = worker
    const nodes = graph.nodes.map((node) => view.getElementById(String(node.id)))
    // Coalesce worker ticks when a large graph takes longer than one frame to draw.
    let pendingFrame: number | undefined
    let positions: Float32Array
    function move({ data }: MessageEvent<Response | Frame>) {
      if (data.type !== 'positions' || data.version !== version) return
      positions = data.positions
      pendingFrame ??= requestAnimationFrame(draw)
    }

    function draw() {
      pendingFrame = undefined
      view.batch(() => {
        nodes.forEach((node, i) => {
          if (node.grabbed()) return
          node.position({ x: positions[2 * i], y: positions[2 * i + 1] })
        })
      })
    }
    source?.addEventListener('message', move)
    return () => {
      if (useOverlay) {
        view.off('zoom', updateOverview)
        view.off('render', renderLabels)
        labels.getContext('2d')?.clearRect(0, 0, labels.width, labels.height)
      }
      source?.removeEventListener('message', move)
      if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame)
    }
  })
</script>

<svelte:window
  onpointerdown={dismissMenu}
  onfocusin={dismissMenu}
  onkeydown={(e) => {
    if (e.key === 'Escape') target = undefined
  }}
/>

<div class="canvas" bind:this={container}></div>
<canvas
  class="pointer-events-none absolute inset-0 h-full w-full"
  aria-hidden="true"
  bind:this={labels}
></canvas>
<ProbeDialog bind:this={probes} />
{#if target}
  {@const feature = target}
  <div
    bind:this={menu}
    role="group"
    aria-label={feature.gene + ' actions'}
    class="menu absolute z-10 rounded-box border border-base-300 bg-base-100 p-1 shadow-lg"
  >
    <button
      class="btn btn-ghost btn-sm justify-start font-normal"
      onclick={() => {
        select(feature.id)
        target = undefined
      }}
    >
      <Crosshair size={16} /> Re-center
    </button>
    {#if feature.methylation}
      <button
        class="btn btn-ghost btn-sm justify-start font-normal"
        onclick={() => {
          probes.show(feature.gene)
          target = undefined
        }}
      >
        <ChartNoAxesColumn size={16} /> Show meth. probes
      </button>
    {/if}
  </div>
{/if}
{#if tip}
  <div
    class="detail pointer-events-none whitespace-pre-line rounded-box bg-base-100 px-4 py-3 text-sm shadow-lg"
    style:left={tip.x + 'px'}
    style:top={tip.y + 'px'}
  >
    {tip.text}
  </div>
{/if}
{#if graph}
  <div class="zoom join">
    <button class="btn join-item" aria-label="Zoom out" onclick={() => zoom(0.8)}>
      <Minus size={17} />
    </button>
    <button class="btn join-item" aria-label="Zoom in" onclick={() => zoom(1.25)}>
      <Plus size={17} />
    </button>
    <button class="btn join-item" aria-label="Fit graph" onclick={fit}>
      <Maximize size={16} />
    </button>
  </div>
{/if}
