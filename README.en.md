<h1 align="center">XHS Radar<br><sub>小红书雷达</sub></h1>

<p align="center"><a href="README.md">简体中文</a> · <strong><a href="README.en.md">English</a></strong></p>

<p align="center">
  <a href="https://zhangshixing0.github.io/xhs-radar/?sample=five-keywords"><img src="docs/assets/xhs-radar-cover.png" width="932" alt="Try the five-keyword field test. XHS Radar combined 100 search hits into 77 distinct Xiaohongshu posts."></a>
</p>

<p align="center"><a href="https://zhangshixing0.github.io/xhs-radar/?sample=five-keywords">Try the five-keyword demo. How many posts would you miss with one fewer keyword?</a></p>

<p align="center">
  <a href="#quick-start"><img src="docs/badges/python.svg" alt="Python 3.10+"></a>
  <a href="#batch-search-on-a-windows-device"><img src="docs/badges/powershell.svg" alt="Windows PowerShell 5.1"></a>
</p>

**Use your own keywords to search Xiaohongshu (RedNote) posts for free and export the results to CSV.** Open each search on the official site in Edge or Chrome. Starting at the top of the first screen, confirm the consecutive, fully visible rows in order, reading each row from left to right. Export one row per hit or group the hits by post ID to keep one row per post with its observed position for each keyword. [Install the browser extension and search your own keywords](browser-capture/README.md#english)

A Windows device with a configured read-only search provider and the necessary platform permissions can also search automatically, pausing between keywords. Use the web viewer to explore the five-keyword field test or open your own CSV of search hits.

[Compare costs, exports and original ranks (Chinese)](docs/five-keyword-comparison.md) · [Open your CSV in the browser](https://zhangshixing0.github.io/xhs-radar/)

<p><picture>
  <source media="(max-width: 660px)" srcset="docs/assets/pipeline-mobile.svg">
  <img src="docs/assets/pipeline.svg" width="932" alt="Three searches produce 12 hits. Grouping by post ID gives six distinct posts. The CSV lists one row per post and the JSONL keeps each search hit.">
</picture></p>

The diagram uses a synthetic example. Three Chinese exam-prep searches cover past papers (考研数学真题), mistake notebooks (考研数学错题本) and final review (考研数学冲刺). Each returns four hits. All three find post `N01`. Select keywords, switch between hits and distinct posts, and expand `N01` to inspect its rank in each search. [Explore the 12-hit, six-post example](https://zhangshixing0.github.io/xhs-radar/)

**Find overlap in your own CSV.** Choose **Open your CSV** in the browser. The file stays in the current tab. Use UTF-8 and supply one of these sets of headers: `keyword,rank,note_id`, `关键词,排名,笔记ID`, or the native device headers `query_text,result_rank,feed_id`. You can add a `title` or `标题` column. **Multi-keyword posts** lists posts found by at least two distinct keywords. Expand a post to inspect every observed rank, including repeated hits for the same keyword. [Sample CSV with 33 synthetic hits](examples/weekly/observations.csv)

[Download the deduplicated CSV](https://github.com/ZhangShixing0/xhs-radar/raw/refs/heads/main/examples/sample-output/samples.csv) · [Download the per-hit JSONL](https://github.com/ZhangShixing0/xhs-radar/raw/refs/heads/main/examples/sample-output/observations.jsonl) · [Quick start](#quick-start)

## Quick start

You can run the offline example with Python 3.10 or later. It uses the Python standard library and a temporary database. No account or search device is required. From the repository root, run

```shell
python -B examples/replay.py --out radar-demo
```

Look for `3 queries | 12 observations | 6 distinct notes | offline`. The example imports the synthetic hits, runs the report and writes three files to `radar-demo`.

| File | What to look for |
| --- | --- |
| `samples.csv` | Open in a spreadsheet. Each row is one post. The first post, `N01`, has 1,280 saves and matches three queries. |
| `observations.jsonl` | Open in a text editor and search for `"N01"`. You’ll find three lines, one for each search that found the post. |
| `sources.html` | Open in a browser and look up a post ID to see its synthetic title, author and ranks. Keep all three files together so you can trace a result back to its source. |

Open `radar-demo/sources.html` and find `N01`. It ranked first in all three searches. You can now [search your own keywords on an authorized device](#batch-search-on-a-windows-device) or [compare the exports for the same post](#working-with-csv-and-jsonl).

## Batch search on a Windows device

On a new Windows device, initialize a keyword configuration and a SQLite history database. Install Python 3.10 or later and run these commands in PowerShell at the repository root. If you already use the radar, keep your current device directory and start at step 1.

```powershell
$env:XHS_RADAR_ENGINE_ROOT = Join-Path $env:LOCALAPPDATA 'XhsRadar\device'
python -B scripts/xhs-radar/xhs_radar.py init-device --root "$env:XHS_RADAR_ENGINE_ROOT"
```

Initialization, the device check and search planning all work offline. Step 3 requires a configured search provider you have permission to use and a valid login. [Device configuration and paths (Chinese)](docs/device-guide.md)

**1. Check the device.** Run the following steps in the same PowerShell window so that `$device` and `$run` are available later.

```powershell
$device = powershell.exe -NoProfile -ExecutionPolicy Bypass `
  -File .\scripts\run-radar.ps1 -Action status | ConvertFrom-Json
$device | Select-Object status, provider_present, keyword_config_present, central_database_present
```

`ready` means the provider, configuration and history database were found locally. The provider checks the login when live search starts. If you see `device_incomplete`, the fields marked `False` identify the missing components.

**2. Save the keywords for this batch.** This example searches for commuter backpacks. Supply one `--keyword` per term. Use `inspect` to review the exact search plan. The sample filters request the most-saved posts (最多收藏) from the past week (一周内).

```powershell
$run = 'muse-' + [guid]::NewGuid().ToString('N')
python -B radar/radar.py plan --run $run `
  --keyword "通勤背包" --keyword "电脑双肩包" --keyword "轻量通勤包" `
  --sort "最多收藏" --time-filter "一周内"
python -B radar/radar.py inspect --run $run
```

The example reports `operations_planned: 3` and `network_request_made: false`. Custom-keyword run IDs require the `muse-` prefix. Create a new run ID when you change the terms so the previous batch remains available for review.

**3. Run the search and find the output.** After checking the plan, use the existing authorized login on the device to search one keyword at a time.

```powershell
python -B radar/radar.py search --run $run
```

Check `status`, `run_directory` and `report_path` at the end of the output. A `completed` run has imported its results into the history database. The run directory contains the raw exports, and the report path points to the Markdown report. List the raw files with

```powershell
$batch = Join-Path $device.engine_root "data\xhs-radar\runs\$run"
Get-ChildItem -LiteralPath $batch -Filter 'observations.*'
```

For a device that already has a daily keyword list, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\run-radar.ps1 -Action search` from the repository root. The final output gives the run ID and directory.

**If a batch stops**, check `stop_reason` and the batch’s `manifest.json`. Keep the batch stopped if the login has expired, verification is required or the platform has issued a rate limit. Once normal authorized access is available, you can resume a custom-keyword batch with `python -B radar/radar.py resume --run $run`. To read an existing report, use `python -B radar/radar.py report --run $run`. For batches started with the device’s own keyword list, use the same PowerShell wrapper with `-Action resume` or `-Action report` and the original `-RunId`.

## Working with CSV and JSONL

The device exports `observations.csv` and `observations.jsonl` with **one row or line per search hit**. The example `samples.csv` groups those hits by post ID so you can review each post once.

| File | What you can do | Main fields |
| --- | --- | --- |
| `samples.csv` · one row per post | Sort by saves or filter by author and matching keywords in a spreadsheet. The number of rows gives the distinct-post count for the batch. | Post ID, title, author, likes and saves, matching keywords, observation time, source |
| `observations.csv` · one row per hit | Compare what each search returned and look up the original rank. This CSV comes directly from the device search. | `query_text`, `result_rank`, `feed_id`, `liked_count`, `collected_count`, `observed_at` |
| `observations.jsonl` · one line per hit | Read hits from a script and trace their query, rank and actual filter settings. | Device records also include `author_id`, `canonical_url` and `fallback_used`. |

### Why group by post ID?

All three synthetic hits for `N01` show 936 likes and 1,280 saves. The post still has 1,280 saves after grouping. The three individual hit records tell you which keywords found it. After running the quick start, try this in PowerShell

```powershell
Get-Content -Encoding UTF8 .\radar-demo\observations.jsonl |
  ForEach-Object { $_ | ConvertFrom-Json } |
  Where-Object feed_id -eq 'N01' |
  Select-Object query_text, result_rank, collected_count
```

To find the three most-saved posts, sort the deduplicated CSV numerically by its `收藏` (saves) column. The sample headers `标题` and `作者` mean title and author.

```powershell
Import-Csv -Encoding UTF8 .\radar-demo\samples.csv |
  Sort-Object { [int]$_.'收藏' } -Descending |
  Select-Object -First 3 标题, 作者, 收藏
```

**Export a deduplicated CSV from your own batch.** Use `$batch` from step 3. Supply a new output filename. The export preserves all matching keywords and takes the author, title, likes and saves from the last observation of each post in that batch. Keep the per-hit file to recover original ranks.

```powershell
python -B examples/export_batch.py "$batch\observations.jsonl" "$batch\samples.csv"
```

For live results, `canonical_url` links back to the Xiaohongshu post. Offline examples use `example_source` for the local simulated source. `observed_at` is the time of observation. If `fallback_used` is true, use the row’s actual `sort_mode` and `time_filter` when interpreting its rank. For engagement counts omitted from a search card, the device JSONL retains the original display values for checking what was available.

## Shared search history and privacy

The S2 and exam-prep projects each choose their own queries. When they use the same authorized device database, a post keeps a shared `feed_id` and each batch retains a separate snapshot of likes and saves. Match posts by `feed_id` to compare two weeks. A post found in just one batch can be marked as newly observed or absent from the later batch. [Two-batch example report with synthetic data (Chinese)](examples/weekly/README.md)

The repository includes source code, the SQL schema, examples and documentation. Operational keyword lists, databases, login sessions, private query parameters, original media and run logs stay on the authorized device. The device supplies the third-party live search provider. See the source notes for provenance, permissions and distribution terms, and the device guide for reviewing existing post queues, detail batches and interrupted runs. [Source notes (Chinese)](SOURCES.md) · [Device guide (Chinese)](docs/device-guide.md)

## Tests and verification

A live browser test used three pour-over coffee keywords (手冲咖啡, 手冲咖啡入门 and 手冲咖啡器具). Four posts were confirmed on the first screen for each keyword. The 12 hits yielded 10 distinct posts. Two appeared under multiple keywords, and their positions were checked against the per-hit CSV.

The offline example runs `import-run` and `report-run`. It groups 12 synthetic hits into six posts, and importing the same batch again gives the same result. Verification of the automated Windows batch mode covered local initialization, planning and device status.

```powershell
python -B -m unittest discover -s tests -v
python -B radar/test_adapter.py -v
```
