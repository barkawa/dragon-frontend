<script lang="ts">
  import './app.css'
  import { asset } from '$app/paths'
  import { onDestroy, tick } from 'svelte'
  import FolderOpen from '@lucide/svelte/icons/folder-open'
  import Search from '@lucide/svelte/icons/search'
  import X from '@lucide/svelte/icons/x'
  import FileChartColumn from '@lucide/svelte/icons/file-chart-column'
  import Minus from '@lucide/svelte/icons/minus'
  import Plus from '@lucide/svelte/icons/plus'
  import ChevronLeft from '@lucide/svelte/icons/chevron-left'
  import ChevronRight from '@lucide/svelte/icons/chevron-right'
  import Graph from '../lib/Graph.svelte'
  import { defaultCutoff, search, type Feature } from '../lib/network'
  import type { Request, Response, Frame } from '../lib/graph.worker'

  let picker: HTMLInputElement
  let input = $state<HTMLInputElement>()
  let worker = $state.raw<Worker>()
  let pending: Worker | undefined
  let filename = $state('')
  let progress = $state<number>()
  let features = $state.raw<Feature[]>([])
  let graph = $state.raw<Extract<Response, { type: 'graph' }>>()
  let warning = $state<Extract<Response, { type: 'warning' }>>()
  let error = $state('')
  let query = $state('')
  let active = $state(0)
  let limit = $state(50)
  let open = $state(false)
  let root = $state<number>()
  let depth = $state<number | undefined>(1)
  let view = $state<'gene' | 'neighborhood'>('gene')
  const defaultPercentile = 95
  let percentile = $state<number | undefined>(defaultPercentile)
  let position = $state(0)
  let empty = $state(false)
  const neighborhood = $derived(graph?.neighborhood ?? warning?.neighborhood)
  let cutoff = $state<number | undefined>(defaultCutoff)
  let busy = $state(false)
  let version = 0
  let timer: ReturnType<typeof setTimeout>
  const disabled = $derived(!features.length || progress !== undefined)
  const matches = $derived(open ? search(features, query) : [])
  const validDepth = $derived(depth !== undefined && Number.isSafeInteger(depth) && depth >= 0)
  const validPercentile = $derived(percentile !== undefined && percentile >= 0 && percentile <= 100)
  const validCutoff = $derived(cutoff !== undefined && cutoff > 0 && cutoff <= 1)
  const maximum = $derived(graph?.maximum ? Number(graph.maximum.toPrecision(3)) : 0)

  function clear() {
    root = undefined
    query = ''
    open = false
    graph = undefined
    warning = undefined
    busy = false
    version++
    clearTimeout(timer)
  }

  function load(file: File) {
    error = ''
    progress = 0
    pending?.terminate()
    const next = new Worker(new URL('../lib/graph.worker.ts', import.meta.url), { type: 'module' })
    pending = next
    function fail() {
      if (next === pending) {
        next.terminate()
        pending = undefined
        progress = undefined
        error =
          'Could not open this file. Choose a DRAGON network with partial correlations and adjusted p-values.'
      } else if (next === worker) {
        busy = false
        error = 'Could not display this network. Adjust the filters or reload the file.'
      }
    }
    next.onerror = fail
    next.onmessage = ({ data }: { data: Response | Frame }) => {
      if (data.type === 'positions') return
      if (data.type === 'error') return fail()
      if (data.type === 'progress') {
        progress = data.percent
      } else if (data.type === 'loaded') {
        worker?.terminate()
        worker = next
        pending = undefined
        clear()
        filename = file.name
        features = data.features
        progress = undefined
        depth = 1
        cutoff = defaultCutoff
        percentile = defaultPercentile
        view = 'neighborhood'
        position = 0
        update()
      } else if (data.version === version) {
        busy = false
        if (data.type === 'empty') empty = true
        else if (data.type === 'warning') warning = data
        else graph = data
      }
    }
    next.postMessage({ file } satisfies Request)
  }

  function update(confirmed = false, delay = 0) {
    clearTimeout(timer)
    version++
    graph = undefined
    warning = undefined
    busy = false
    empty = false
    if (cutoff === undefined || !validCutoff) return

    let request: Request
    if (view === 'neighborhood') {
      if (percentile === undefined || !validPercentile) return
      request = { view, percentile, position, cutoff, version, confirmed }
    } else {
      if (root === undefined || depth === undefined || !validDepth) return
      request = { view, root, depth, cutoff, version, confirmed }
    }
    busy = true
    timer = setTimeout(() => worker?.postMessage(request), delay)
  }

  function switchView(next: typeof view) {
    if (view === next) return
    view = next
    open = false
    update()
  }

  function browse(next: number) {
    position = next
    update()
  }

  function select(id: number) {
    view = 'gene'
    root = id
    query = ''
    open = false
    input?.blur()
    update()
  }

  async function navigate(event: KeyboardEvent) {
    if (event.key === 'Escape') input?.blur()
    if (event.key === 'Enter' && matches[active]) select(matches[active].id)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      active = Math.max(
        0,
        Math.min(matches.length - 1, active + (event.key === 'ArrowDown' ? 1 : -1)),
      )
      if (active >= limit) limit += 50
      await tick()
      document.getElementById('option-' + active)?.scrollIntoView({ block: 'nearest' })
    }
  }

  onDestroy(() => {
    clearTimeout(timer)
    pending?.terminate()
    worker?.terminate()
  })
</script>

<svelte:head>
  <link rel="icon" href={asset('favicon.svg')} /><title>DRAGON · Network explorer</title>
</svelte:head>
<main>
  <section aria-label="Network graph">
    <Graph {worker} {features} {graph} {select} />
    {#if neighborhood}
      {@const feature = features[neighborhood.root]}
      {@const title =
        feature.gene + ' · ' + (feature.methylation ? 'Promoter methylation' : 'Expression')}
      <nav
        aria-label="Neighborhoods"
        class="absolute top-3 left-1/2 z-10 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-box bg-base-100 p-1 text-sm shadow-md"
      >
        <button
          class="btn btn-ghost btn-sm btn-square"
          aria-label="Previous neighborhood"
          disabled={disabled || position === 0}
          onclick={() => browse(position - 1)}
        >
          <ChevronLeft size={18} />
        </button>
        <strong class="truncate" {title} aria-live="polite">{title}</strong>
        <span class="whitespace-nowrap tabular-nums">
          {neighborhood.position + 1} / {neighborhood.total}
        </span>
        <button
          class="btn btn-ghost btn-sm btn-square"
          aria-label="Next neighborhood"
          disabled={disabled || position + 1 === neighborhood.total}
          onclick={() => browse(position + 1)}
        >
          <ChevronRight size={18} />
        </button>
      </nav>
    {/if}
    {#if empty}<p class="center text-sm" role="status">No matching neighborhoods</p>{/if}
    {#if busy}<span class="loading loading-spinner center"></span>{/if}
    {#if warning}
      <div class="notice center alert alert-vertical w-80 max-w-full" role="alert">
        <strong>
          {warning.counts.nodes.toLocaleString()} features · {warning.counts.edges.toLocaleString()} connections
        </strong>
        <p>
          {warning.blocked
            ? 'This view is too large to display.'
            : 'This view may take a moment to draw.'}
          {view === 'neighborhood'
            ? 'Raise the correlation percentile or lower the adjusted p-value cutoff.'
            : 'Reduce the depth or lower the adjusted p-value cutoff.'}
        </p>
        {#if !warning.blocked}<button class="btn btn-sm" onclick={() => update(true)}>
            Show anyway
          </button>{/if}
      </div>
    {/if}
    {#if graph}
      <div class="summary badge badge-ghost">
        {graph.nodes.length}
        {graph.nodes.length === 1 ? 'feature' : 'features'} · {graph.edges.length}
        {graph.edges.length === 1 ? 'connection' : 'connections'}
      </div>
    {/if}
  </section>
  <aside
    class="flex flex-col overflow-auto border-l border-base-300 bg-base-100 p-6 text-sm max-md:p-4"
  >
    <input
      hidden
      type="file"
      accept=".parquet"
      bind:this={picker}
      onchange={() => {
        const file = picker.files?.[0]
        if (file) load(file)
        picker.value = ''
      }}
    />
    <button
      class="btn btn-primary relative w-full overflow-hidden"
      onclick={() => picker.click()}
      disabled={progress !== undefined}
    >
      {#if progress !== undefined}
        <span class="text-base-content">Loading {progress}%</span>
        <progress
          class="progress progress-primary absolute inset-x-0 bottom-0 h-1.5 w-full rounded-none"
          aria-label="Loading network"
          value={progress}
          max="100"
        ></progress>
      {:else}<FolderOpen size={19} />Load network{/if}
    </button>
    {#if filename}<div class="mt-3 flex items-center gap-2 text-xs">
        <FileChartColumn size={15} /><span class="truncate" title={filename}>{filename}</span>
      </div>{/if}
    {#if error}<p class="error mt-2 text-error text-sm" role="alert">{error}</p>{/if}
    <div class="divider"></div>
    <div class="join mb-5 w-full" role="group" aria-label="View">
      <button
        class="btn join-item flex-1"
        class:btn-active={view === 'gene'}
        aria-pressed={view === 'gene'}
        {disabled}
        onclick={() => switchView('gene')}
      >
        Gene
      </button>
      <button
        class="btn join-item flex-1"
        class:btn-active={view === 'neighborhood'}
        aria-pressed={view === 'neighborhood'}
        {disabled}
        onclick={() => switchView('neighborhood')}
      >
        Neighborhood
      </button>
    </div>
    {#if view === 'neighborhood'}
      <label class="label mb-2 whitespace-normal" for="percentile">
        Absolute partial correlation percentile
      </label>
      <input
        id="percentile"
        class="input w-full"
        type="number"
        min="0"
        max="100"
        step="0.1"
        {disabled}
        bind:value={
          () => percentile,
          (value) => {
            percentile = value ?? undefined
            position = 0
            update(false, 250)
          }
        }
      />
      {#if !validPercentile}<p class="error mt-2 text-error text-sm">
          Enter a percentile between 0 and 100.
        </p>{/if}
    {:else}
      <div class="search relative">
        <label class="label mb-2" for="gene">Gene</label>
        <div class="input w-full" class:input-disabled={disabled}>
          <Search size={17} />
          <input
            id="gene"
            class="min-w-0 flex-1"
            placeholder="Search genes"
            {disabled}
            autocomplete="off"
            bind:this={input}
            role="combobox"
            aria-expanded={open}
            aria-controls="genes"
            aria-autocomplete="list"
            aria-activedescendant={open && matches.length ? 'option-' + active : undefined}
            value={open ? query : root === undefined ? '' : features[root].gene}
            oninput={(e) => {
              query = e.currentTarget.value
              active = 0
              limit = 50
              document.getElementById('genes')?.scrollTo(0, 0)
            }}
            onkeydown={navigate}
            onfocus={() => {
              open = true
              active = 0
              query = ''
              limit = 50
            }}
            onblur={() => (open = false)}
          />
          {#if root !== undefined && !open}
            <small>{features[root].methylation ? 'Methylation' : 'Expression'}</small>
            <button
              class="btn btn-ghost btn-xs btn-square"
              aria-label="Clear selection"
              onclick={clear}
            >
              <X size={15} />
            </button>
          {/if}
        </div>
        {#if open}
          <div
            id="genes"
            class="absolute z-10 mt-1 max-h-[min(320px,47vh)] w-full overflow-auto overscroll-contain rounded-box bg-base-100 p-1 shadow-lg"
            role="listbox"
            aria-label="Gene features"
            onscroll={(e) => {
              const list = e.currentTarget
              if (
                list.scrollTop + list.clientHeight >= list.scrollHeight - 60 &&
                limit < matches.length
              )
                limit += 50
            }}
          >
            {#each matches.slice(0, limit) as feature, i}
              <button
                type="button"
                class="btn btn-ghost w-full justify-start font-normal"
                class:btn-active={active === i}
                id={'option-' + i}
                role="option"
                aria-selected={active === i}
                tabindex="-1"
                onmousedown={(e) => e.preventDefault()}
                onclick={() => select(feature.id)}
              >
                <i class:diamond={feature.methylation}></i>{feature.gene}<small class="ml-auto">
                  {feature.methylation ? 'Methylation' : 'Expression'}
                </small>
              </button>
            {:else}<p>No matching genes</p>{/each}
          </div>
        {/if}
      </div>
      <label class="label mt-5 mb-2" for="depth">Depth</label>
      <div class="join w-full">
        <button
          class="btn join-item btn-square"
          aria-label="Decrease depth"
          disabled={disabled || !depth}
          onclick={() => {
            depth = Math.max(0, (depth ?? 1) - 1)
            update()
          }}
        >
          <Minus size={16} />
        </button>
        <input
          id="depth"
          class="input join-item min-w-0 flex-1 text-center"
          type="number"
          min="0"
          step="1"
          {disabled}
          bind:value={
            () => depth,
            (value) => {
              depth = value
              update(false, 180)
            }
          }
        />
        <button
          class="btn join-item btn-square"
          aria-label="Increase depth"
          {disabled}
          onclick={() => {
            depth = (depth ?? 0) + 1
            update()
          }}
        >
          <Plus size={16} />
        </button>
      </div>
      {#if !validDepth}<p class="error mt-2 text-error text-sm">
          Enter a whole number of 0 or more.
        </p>{/if}
    {/if}
    <label class="label mt-5 mb-2" for="cutoff">Adjusted p-value cutoff</label>
    <div class="input w-full" class:input-disabled={disabled}>
      <span>p &lt;</span>
      <input
        id="cutoff"
        type="number"
        min="0"
        max="1"
        step="0.005"
        {disabled}
        bind:value={
          () => cutoff,
          (value) => {
            cutoff = value
            position = 0
            update(false, 250)
          }
        }
      />
    </div>
    {#if !validCutoff}<p class="error mt-2 text-error text-sm">
        Enter a value above 0 and up to 1.
      </p>{/if}
    <footer class="mt-auto">
      <div class="divider"></div>
      <h2 class="mb-3 text-base font-semibold">Legend</h2>
      <div class="my-3 flex items-center gap-3"><i class="diamond"></i>Promoter methylation</div>
      <div class="my-3 flex items-center gap-3"><i></i>Expression</div>
      <h3 class="mt-6 mb-2 font-medium">Partial correlation</h3>
      <svg
        width="100%"
        height="12"
        viewBox="0 0 280 12"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="scale">
            <stop stop-color="#1b5ec4" /><stop offset="37.5%" stop-color="#7498cf" /><stop
              offset="50%"
              stop-color="#ccd2d9"
            /><stop offset="62.5%" stop-color="#ce7b85" /><stop
              offset="100%"
              stop-color="#d02431"
            />
          </linearGradient>
        </defs>
        <path d="M0 1L105 3L140 5L175 3L280 1V11L175 9L140 7L105 9L0 11Z" fill="url(#scale)" />
      </svg>
      <div class="mt-1 grid grid-cols-[1fr_auto_1fr] text-xs tabular-nums">
        <span>−{maximum || ' Negative'}</span><span>0</span><span class="text-right">
          +{maximum || ' Positive'}
        </span>
      </div>
    </footer>
  </aside>
</main>
