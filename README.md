# ICLR 2027 Review Score Statistics

A static site showing how ICLR 2027 review scores are distributed overall and within each of the 21 primary areas. The data is scraped from public OpenReview reviews and refreshed by hand throughout the review process, first the rebuttal and now the reviewer–AC discussion.

**Site:** https://winfredtai.github.io/iclr2027-score-stats/

## What's on the page

- **Primary-area picker:** a selector pinned to the top of the page. "All areas" shows the complete view. Picking an area shows all areas (left) next to that area (right) in every chart, trims each table to the "All areas" row plus that area, and filters the paper list. The choice is kept in the URL (`?area=…`).
- **Score lookup:** enter an average rating to get "Top x%" in the selected area and across all areas.
- **Overall distribution:** a histogram of per-paper average ratings and the mix of individual 1–4 ratings.
- **Area comparison table:** share of papers with an average ≥ 2.00 / 2.33 / 2.50 / 2.67 / 3.00, shaded against all areas, plus the ICLR 2026 acceptance rate for each area.
- **Rating mix by area:** stacked bars showing each area's split of ratings 1–4.
- **Per-area histograms:** one-third-wide intervals (2.00–2.32, 2.33–2.66, …) on a shared y-axis. Shown only in the complete view.
- **Score-interval table:** percent or counts for every interval and area.
- **High-scoring papers:** a list of every active paper with an average ≥ 3.00, saved with each refresh. You can filter it by cut-off (3.00 / 3.33 / 3.50 / 3.67 / 4.00) and title search; the area comes from the page-wide picker. Titles link to OpenReview, the list can be downloaded as CSV, and it shows changes since the previous refresh.
- **Snapshot history:** one row per refresh, to follow score changes through the rebuttal and the reviewer–AC discussion.

## How to refresh the data

**Option A: GitHub, nothing to install.** Go to the Actions tab, choose **Update data & deploy site**, then **Run workflow**. From a terminal you can run:

```bash
gh workflow run update.yml -R winfredtai/iclr2027-score-stats
```

The run fetches the latest scores, commits `docs/data/`, and redeploys the site. The whole run takes about 3–5 minutes. This option needs the repo secrets `OPENREVIEW_USERNAME` and `OPENREVIEW_PASSWORD`.

**Option B: local.** Put your credentials in a `.env` file in the repo root. The file is git-ignored.

```
OPENREVIEW_USERNAME=you@example.com
OPENREVIEW_PASSWORD=...
```

Then run:

```bash
scripts/update.sh            # fetch, build, commit, push (the push triggers a redeploy)
scripts/update.sh --no-push  # fetch and build only
python3 -m http.server -d docs 8000   # preview at http://localhost:8000
```

Everything uses only the Python standard library (3.9+), so there is nothing to `pip install`.

## How it works

| Step | File | What it does |
|---|---|---|
| Fetch | `scripts/fetch.py` | Logs in to the OpenReview API v2 and pages through submissions sorted by number with `details=directReplies`, which brings in each paper's official reviews. That is 43 pages of 1,000, about 2 s each on the server and roughly 750 MB downloaded in total. Only the score fields are kept. It writes `data/raw/latest.json`, which is git-ignored. |
| Build | `scripts/build.py` | Computes per-area statistics, writes `docs/data/stats.json` and `docs/data/top_papers.json`, and appends a summary row to `docs/data/history.json`. |
| Reference | `scripts/fetch_ref_2026.py` | One-off script that computes the ICLR 2026 acceptance rate per primary area and writes `docs/data/ref_iclr2026.json`. |
| Site | `docs/` | Plain HTML, CSS and JS with no build step. Charts are drawn as SVG from the JSON files. |
| CI | `.github/workflows/update.yml` | Manual `workflow_dispatch` refresh, plus a Pages deploy on every push to `docs/`. |

Anonymous OpenReview API requests for notes now get a "challenge" 403, which is why the fetch logs in. The fetch used to make one sorted query over the venue-wide `/-/Edit` invitation, about 169k notes. Since early December 2026, OpenReview rejects that query with `MaxTimeMSExpired`, because it exceeds their roughly 10 s database time limit. The fetch now uses the per-submission pages described above, and it waits and retries if `MaxTimeMSExpired` comes back.

## Definitions

- **Paper average:** the unweighted mean of a paper's current overall ratings, on a 1–4 scale.
- **Population:** active submissions with at least one review. Withdrawn and desk-rejected papers are excluded.
- **Primary area:** the area the authors chose at submission.
- **ICLR 2026 acceptance rate:** accepted ÷ (accepted + rejected + withdrawn), with desk rejects excluded. That was 28% overall. Counting only papers that received a decision, it was 39%.

Unofficial; not affiliated with ICLR or OpenReview.
