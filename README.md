# DRAGON Network Explorer

Explore a DRAGON regulatory network in a desktop browser. The browser reads the
selected file locally. There is no upload, external service, or Python dependency.

## Run locally

Install Node.js 24 LTS or newer, then run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Choose **Load network** and open an
`edges.parquet` export. Search by gene symbol and select the measurement of
interest. Clicking a node changes the focus. Drag a node to let the surrounding network adjust in real time,
drag the background to pan, and scroll to zoom. Hover for details.

## Reading the graph

- Diamonds represent promoter methylation and circles represent expression.
- The cutoff keeps edges whose adjusted p-value is strictly below the chosen
  value, initially 0.05 with steps of 0.005. This includes within-layer and cross-layer pairs.
- Depth counts undirected steps from the selected feature. Depth 0 shows only
  that feature. The graph includes every qualifying edge between visible nodes.
- Blue means negative partial correlation and red means positive. Color
  intensity and width increase with absolute correlation. The scale uses the
  largest absolute value passing the cutoff across the file. The lowest quarter
  of the magnitude range uses half the visual range to distinguish weak edges.
- The explorer asks before drawing more than 300 nodes or 1,000 edges. Views
  above 2,000 nodes or 10,000 edges require a smaller depth or stricter cutoff
  to protect browser responsiveness. Counts include all matching connections.

## Input

Use one row per unordered pair, with string columns `feature_1` and `feature_2`
containing names such as `TP53_expr` and `TP53_methylation`, and numeric columns
`partial_correlation` and `p_adjusted`. Additional columns are ignored.
The reader supports Zstandard compression and dictionary-encoded names.
Missing or invalid values in the required columns cause the load to fail.
An unsuccessful replacement leaves the current network available.

## Build and test

```sh
npm run check
npm test
npm run build
npm run preview
```

The static site in `build/` can also be served at the root of an HTTP server.
After building, run the optional browser test with one or more DRAGON exports.
It starts its own local preview and uses Chromium. Set `CHROMIUM` to the browser
executable if it is not installed at `/usr/bin/chromium`.

```sh
node tests/browser.ts /path/to/edges.parquet
```

The browser test reports wall-clock timings and, on Linux, sampled changes in
renderer resident memory. Test data and build products stay out of Git.
