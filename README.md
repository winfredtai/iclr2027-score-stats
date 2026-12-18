# ICLR 2027 Review Score Statistics

A static site showing how ICLR 2027 review scores are distributed overall and within each of the 21 primary areas, and, now that decisions are out (Dec 16, 2026), how scores relate to acceptance. The data is scraped from public OpenReview reviews and decisions and refreshed by hand.

**Site:** https://winfredtai.github.io/iclr2027-score-stats/ (review scores) and https://winfredtai.github.io/iclr2027-score-stats/accept.html (decisions & acceptance)

## What's on the review-scores page (`index.html`)

- **Primary-area picker:** a selector pinned to the top of the page. "All areas" shows the complete view. Picking an area shows all areas (left) next to that area (right) in every chart, trims each table to the "All areas" row plus that area, and filters the paper list. The choice is kept in the URL (`?area=…`).
- **Score lookup:** enter an average rating to get "Top x%" in the selected area and across all areas, plus the share of decided papers with that exact average that were accepted.
- **Overall distribution:** a histogram of per-paper average ratings and the mix of individual 1–4 ratings.
- **Area comparison table:** share of papers with an average ≥ 2.00 / 2.33 / 2.50 / 2.67 / 3.00, shaded against all areas, plus the ICLR 2026 acceptance rate for each area.
- **Rating mix by area:** stacked bars showing each area's split of ratings 1–4.
- **Per-area histograms:** one-third-wide intervals (2.00–2.32, 2.33–2.66, …) on a shared y-axis. Shown only in the complete view.
- **Score-interval table:** percent or counts for every interval and area.
- **High-scoring papers:** a list of every active paper with an average ≥ 3.00, saved with each refresh. You can filter it by cut-off (3.00 / 3.33 / 3.50 / 3.67 / 4.00) and title search; the area comes from the page-wide picker. Titles link to OpenReview, the list can be downloaded as CSV, and it shows changes since the previous refresh. Once decisions are out it also has a Decision column and an Accepted / Rejected filter.
- **Snapshot history:** one row per refresh, to follow score changes through the rebuttal and the reviewer–AC discussion.

## What's on the decisions page (`accept.html`)

Uses the same primary-area picker (and the same `?area=…` URL parameter).

- **Overview:** accepted count, acceptance rate (of decided papers, and of all non-desk-rejected submissions) next to ICLR 2026 with the same definitions, the "50% line", and a bar showing where every submission ended up (accepted / rejected / withdrawn / desk rejected).
- **Acceptance by score:** acceptance rate per score interval, with the average at which a logistic fit crosses 50%, and a table by exact average.
- **By area:** acceptance rate per area against ICLR 2026, and an area × score-interval table of acceptance rates with each area's 50% line.
- **Same average, different ratings:** at the borderline averages 2.33 / 2.50 / 2.67 / 3.00, acceptance by rating combination (e.g. 3 3 2 vs 4 2 2) and by simple properties (most ratings ≥ 3, any 4, any 1, ratings 2+ apart, confidence).
- **Score changes:** acceptance by the Nov 17 average and the change since then, plus a Nov 17 → final transition table for 3-review papers.
- **Oral / Spotlight:** hidden until OpenReview publishes presentation tiers; then it appears automatically on the next refresh.
- **Surprising decisions:** accepted papers with average ≤ 2.50 and rejected papers with average ≥ 2.75, with Nov 17 and final ratings, searchable and downloadable as CSV.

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
| Fetch | `scripts/fetch.py` | Logs in to the OpenReview API v2 and pages through submissions sorted by number with `details=directReplies`, which brings in each paper's official reviews and, after decisions, its decision. That is 43 pages of 1,000, about 2 s each on the server and roughly 750 MB downloaded in total. Only the score fields, the decision and whether a meta-review exists are kept. It writes `data/raw/latest.json`, which is git-ignored. |
| Build | `scripts/build.py` | Computes per-area statistics, writes `docs/data/stats.json` and `docs/data/top_papers.json`, and appends a summary row to `docs/data/history.json`. |
| Decisions | `scripts/decisions.py` | Called by `build.py` once decisions are public. Writes `docs/data/decisions.json` (per-area acceptance statistics) and `docs/data/decision_papers.json` (the surprising-decisions lists). |
| Baseline | `data/baseline/ratings-20261117T1007Z.json` | Every paper's ratings as of Nov 17, 2026, 05:07 ET (the earliest saved snapshot), kept in the repo for the score-change analysis. |
| Reference | `scripts/fetch_ref_2026.py` | One-off script that computes the ICLR 2026 acceptance rate per primary area and writes `docs/data/ref_iclr2026.json`. |
| Site | `docs/` | Plain HTML, CSS and JS with no build step. Charts are drawn as SVG from the JSON files. |
| CI | `.github/workflows/update.yml` | Manual `workflow_dispatch` refresh, plus a Pages deploy on every push to `docs/`. |

Anonymous OpenReview API requests for notes now get a "challenge" 403, which is why the fetch logs in. The fetch used to make one sorted query over the venue-wide `/-/Edit` invitation, about 169k notes. Since early December 2026, OpenReview rejects that query with `MaxTimeMSExpired`, because it exceeds their roughly 10 s database time limit. The fetch now uses the per-submission pages described above, and it waits and retries if `MaxTimeMSExpired` comes back.

## Definitions

- **Paper average:** the unweighted mean of a paper's current overall ratings, on a 1–4 scale.
- **Population:** active submissions with at least one review. Withdrawn and desk-rejected papers are excluded.
- **Primary area:** the area the authors chose at submission.
- **ICLR 2026 acceptance rate:** accepted ÷ (accepted + rejected + withdrawn), with desk rejects excluded. That was 28% overall. Counting only papers that received a decision, it was 39%.
- **ICLR 2027 acceptance rate:** accepted ÷ decided papers (headline), and accepted ÷ (decided + withdrawn) to match the 2026 figure. Conditional accepts count as accepted.
- **50% line:** the average rating at which a logistic regression of the decision on the average crosses 50%, fitted per area.
- **Score change:** difference in the sum of a paper's ratings between Nov 17 and the final scores, for papers with the same number of reviews at both times. Changes between the review release (Nov 5) and Nov 17 are not captured.

Unofficial; not affiliated with ICLR or OpenReview.
