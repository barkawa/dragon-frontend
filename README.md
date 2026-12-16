# DRAGON Network Explorer

[Open the hosted explorer](https://barkawa.github.io/dragon-frontend/)

Explore a DRAGON regulatory network in a desktop browser. The browser reads the
selected file locally. There is no upload, external service, or Python dependency.

## Run locally

Install Node.js 24 LTS or newer, then run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Choose **Load network** and open an
`edges.parquet` export. **Neighborhood** opens first. Browse groups with the
arrows above the graph. Click a node and choose **Re-center** to focus on it
in **Gene**, or switch to **Gene** to search by gene symbol and select a
measurement. Switching back restores the last neighborhood unless a filter changed.

In either view, click a methylation diamond and choose **Show meth. probes**
to inspect the locus while keeping your graph view. Close the overlay with
Escape, the close button or a click outside it.

Drag a node to let the surrounding network adjust in real time,
drag the background to pan, and scroll to zoom. Hover for details.

## Reading the graph

- Diamonds represent promoter methylation and circles represent expression.
- The cutoff keeps edges whose adjusted p-value is strictly below the chosen
  value, initially 0.05 with steps of 0.005. This includes within-layer and cross-layer pairs.
- Neighborhoods are connected groups of at least two features with no depth
  limit. Each displayed edge must also meet the minimum absolute partial
  correlation. A single qualifying bridge joins two groups.
- Enter a percentile of absolute partial correlations among edges passing the
  current adjusted p-value cutoff. The default is 95. The arrow keys adjust it
  in 0.1-point steps. Changing the cutoff recalculates the minimum at the selected
  percentile using linear interpolation. At 0 all qualifying edges remain.
  At 100 only the strongest remain, including ties.
- Larger groups appear first. The most connected feature gives each group
  its title. Ties use gene name alphabetically, then expression before methylation.
- Gene view ignores the correlation minimum. Depth counts undirected steps from the selected feature. Depth 0 shows only
  that feature. The graph includes every qualifying edge between visible nodes.
- Blue means negative partial correlation and red means positive. Color
  intensity and width increase with absolute correlation. The scale uses the
  largest absolute value passing the cutoff across the file. The lowest quarter
  of the magnitude range uses half the visual range to distinguish weak edges.
- The explorer asks before drawing more than 300 nodes or 1,000 edges. Views
  above 2,000 nodes or 10,000 edges require a smaller depth or stricter filters
  to protect browser responsiveness. Counts include all matching connections.

## Input

Use one row per unordered pair, with string columns `feature_1` and `feature_2`
containing names such as `TP53_expr` and `TP53_methylation`, and numeric columns
`partial_correlation` and `p_adjusted`. Additional columns are ignored.
The reader supports Zstandard compression and dictionary-encoded names.
Missing or invalid values in the required columns cause the load to fail.
An unsuccessful replacement leaves the current network available.

## Methylation probe tracks

The tracks show Illumina HM450 reference annotations for hg38 (GENCODE v36).
They match gene symbols exactly and show each chromosome separately. The
positions describe the reference array, independent of which probes passed
filtering in a particular study.

Teal dots mark probes assigned to the selected gene's promoter. Each probe
goes to the closest downstream transcript start at a distance strictly between
0 and 1,500 bp, breaking ties by gene symbol. Gray dots show the remaining
mapped probes annotated to this gene. Filled triangles mark transcript starts
and outlined triangles mark other genes' starts that won a probe assignment.
Blue bars show CpG islands. Vertical offsets separate nearby markers.

The app loads compressed reference data from `static/tracks/` on demand.
Normal builds use the bundled files. To regenerate them, decompress the
[InfiniumAnnotation HM450 manifest](https://raw.githubusercontent.com/zhou-lab/InfiniumAnnotationV1/main/Anno/HM450/HM450.hg38.manifest.gencode.v36.tsv.gz)
and run the following command from the repository root.

```sh
npm run generate-tracks -- /path/to/HM450.hg38.manifest.gencode.v36.tsv
```

The uncompressed TSV used for this bundle has SHA-256
`5a3197dab74f5ac06eaa211182d7dbbbddc2396686101cc6c8921671bb0d300b`.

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
