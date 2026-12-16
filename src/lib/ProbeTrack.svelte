<script lang="ts">
  import type { Strand, Track } from './tracks'

  let { track }: { track: Track } = $props()

  const colors = { promoter: '#17695f', other: '#777777', start: '#2c2c2c', neighbor: '#2c2c2c' }
  const span = $derived(track.right - track.left)
  const levels = $derived(Math.max(3, ...track.markers.map((marker) => Math.abs(marker.level) + 1)))
  const center = $derived(levels * 11)
  const axis = $derived(center * 2)
  const label = $derived(
    track.chromosome + ' position (Mb, hg38)' + (track.strand ? '' : ' · Strand unresolved'),
  )

  function x(position: number) {
    return 64 + ((position - track.left) / span) * 882
  }

  function rotation(strand?: Strand) {
    if (strand === '+') return 90
    if (strand === '-') return -90
    return 0
  }

  // Match the reference plot's integer genomic ticks and display only significant Mb decimals.
  const ticks = $derived.by(() => {
    const target = span / 5
    const scale = 10 ** Math.floor(Math.log10(target))
    const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((n) => n * scale).find((n) => n >= target)!
    const decimals = (step / 1e6).toFixed(6).replace(/0+$/, '').split('.')[1].length
    const midpoint = (track.left + track.right) / 2
    const offset = midpoint / span >= 100 ? 10 ** Math.floor(Math.log10(midpoint)) : 0
    const first = offset + Math.ceil((track.left - offset) / step) * step

    const ticks = []
    for (let bp = first; bp <= track.right; bp += step) {
      ticks.push({ position: bp, text: (bp / 1e6).toFixed(decimals) })
    }
    return ticks
  })
</script>

<figure class="overflow-x-auto">
  <svg
    class="w-full min-w-[760px]"
    viewBox="0 0 1010 {axis + 94}"
    role="img"
    aria-label={label}
    font-size="12.5"
    font-family="DejaVu Sans, sans-serif"
  >
    <g transform="translate(0 {center})">
      <g stroke="#646464" stroke-width="1.1" fill="none">
        <path d="M64 0H946" />
        {#if track.strand === '+'}
          <path d="M940 -3L946 0L940 3" />
        {:else if track.strand === '-'}
          <path d="M70 -3L64 0L70 3" />
        {/if}
      </g>
      {#each track.islands as [begin, end]}
        <line x1={x(begin)} x2={x(end)} stroke="#86aec8" stroke-width="5.8" />
      {/each}
      {#each track.markers as marker}
        {#if marker.level}
          <line
            x1={x(marker.position)}
            x2={x(marker.position)}
            y2={-11 * marker.level}
            stroke={colors[marker.kind]}
            stroke-width=".7"
            opacity=".58"
          />
        {/if}
      {/each}
      {#each track.markers as marker}
        <g
          transform="translate({x(marker.position)} {-11 * marker.level})"
          fill={colors[marker.kind]}
        >
          {#if marker.kind === 'start' || marker.kind === 'neighbor'}
            {@render triangle(marker.strand, marker.kind === 'neighbor')}
          {:else}
            <circle r={marker.kind === 'promoter' ? 3.45 : 2.22} />
          {/if}
        </g>
      {/each}
    </g>
    <g transform="translate(0 {axis})" fill="#646464" text-anchor="middle">
      {#each ticks as tick}
        <line
          x1={x(tick.position)}
          x2={x(tick.position)}
          y2="4"
          stroke="#646464"
          stroke-width=".8"
        />
        <text x={x(tick.position)} y="18">{tick.text}</text>
      {/each}
      <text x="505" y="33">{label}</text>
    </g>
    <g transform="translate(202 {axis + 64})">
      <rect y="-14" width="606" height="28" fill="white" stroke="#bfbfbf" />
      <g transform="translate(13 0)">{@render triangle(track.strand, false)}</g>
      <text x="25" y="4.5">Transcript start</text>
      <g transform="translate(145 0)">{@render triangle('-', true)}</g>
      <text x="157" y="4.5">Other gene start</text>
      <line x1="273" x2="286" stroke="#86aec8" stroke-width="5.8" />
      <text x="295" y="4.5">CpG island</text>
      <circle cx="381" r="3.45" fill={colors.promoter} />
      <text x="393" y="4.5">Promoter probe</text>
      <circle cx="508" r="2.22" fill={colors.other} />
      <text x="520" y="4.5">Other probe</text>
    </g>
  </svg>
</figure>

{#snippet triangle(strand: Strand | undefined, outline: boolean)}
  <path
    d="M0 -5.3L4.6 2.65H-4.6Z"
    transform="rotate({rotation(strand)})"
    fill={outline ? 'none' : colors.start}
    stroke={outline ? colors.start : 'none'}
    stroke-width="1.25"
  />
{/snippet}
