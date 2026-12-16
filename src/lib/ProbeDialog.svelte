<script lang="ts">
  import { onDestroy } from 'svelte'
  import X from '@lucide/svelte/icons/x'
  import ProbeTrack from './ProbeTrack.svelte'
  import type { TrackResult } from './tracks.worker'
  import type { Track } from './tracks'

  let dialog: HTMLDialogElement
  let worker: Worker | undefined
  let gene = $state('')
  let tracks = $state.raw<Track[] | null>()

  export function show(symbol: string) {
    gene = symbol
    tracks = undefined
    dialog.showModal()
    dialog.scrollTop = 0

    if (!worker) {
      worker = new Worker(new URL('./tracks.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<TrackResult>) => {
        if (gene === data.gene) tracks = data.tracks
      }
      worker.onerror = () => {
        tracks = null
        worker?.terminate()
        worker = undefined
      }
    }
    worker.postMessage(gene)
  }

  export function close() {
    dialog.close()
  }

  onDestroy(() => worker?.terminate())
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="probe-title"
  closedby="any"
  class="m-auto max-h-[90dvh] w-[min(96vw,1010px)] overflow-auto rounded-box bg-white text-black shadow-xl backdrop:bg-black/30"
>
  <header class="sticky top-0 flex h-10 items-center justify-center bg-white">
    <h2 id="probe-title" class="text-lg">{gene}<span class="sr-only"> methylation probes</span></h2>
    <button
      class="btn btn-ghost btn-sm btn-circle absolute right-2"
      aria-label="Close"
      onclick={close}
    >
      <X size={18} />
    </button>
  </header>
  {#if tracks?.length}
    {#each tracks as track}
      <ProbeTrack {track} />
    {/each}
  {:else}
    <p role="status" class="px-6 py-10 text-center text-sm">
      {#if tracks === undefined}Loading methylation probes…
      {:else if tracks === null}Could not load methylation probes. Close and reopen to try again.
      {:else}No mapped HM450 probes for {gene}.{/if}
    </p>
  {/if}
</dialog>
