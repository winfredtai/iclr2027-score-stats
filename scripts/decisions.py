"""Acceptance analysis, called from build.py once decisions are public.

Writes two files next to stats.json:
  decisions.json       per-group (all areas + each primary area) acceptance statistics
  decision_papers.json the "surprises": accepted papers with low averages and rejected
                       papers with high averages, with their Nov 17 and final ratings

Groups mirror stats.json (key "all" first, then the full OpenReview area name as key).
"""
import json
import math
import statistics
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

# Averages where most of the accept/reject uncertainty sits. Used for the
# rating-composition breakdown.
BORDERLINE = [2.33, 2.5, 2.67, 3.0]
# Ordered change groups for the rebuttal analysis: net change in the sum of a paper's
# ratings between the baseline snapshot and the final scores (same number of reviews).
CHANGE_GROUPS = ["down", "same", "up1", "up2"]
# Surprise lists: accepted at or below LOW_ACCEPT, rejected at or above HIGH_REJECT.
LOW_ACCEPT = 2.5
HIGH_REJECT = 2.75
TIERS = ["oral", "spotlight", "poster"]


def r2(x):
    return round(x + 1e-9, 2)


def classify(p, venue):
    """Return (outcome, conditional, tier). outcome is 'accept', 'reject' or None.

    Reads the public Decision reply first; falls back to venueid, which OpenReview
    switches to the venue id (accepted) or .../Rejected_Submission some time after
    decisions are released.
    """
    dec = (p.get("decision") or "").strip()
    low = dec.lower()
    vid = p.get("venueid") or ""
    outcome = None
    if dec:
        if low.startswith("reject"):
            outcome = "reject"
        elif "accept" in low:
            outcome = "accept"
    elif vid == venue:
        outcome = "accept"
    elif vid.endswith("/Rejected_Submission") and "Desk" not in vid:
        outcome = "reject"
    tier = None
    if outcome == "accept":
        text = low + " " + (p.get("venue") or "").lower()
        tier = next((t for t in TIERS if t in text), None)
    return outcome, "conditional" in low, tier


def logistic_cutoff(xs, ys):
    """Fit P(accept) = 1 / (1 + exp(-(b0 + b1 x))) by Newton's method.

    Returns the x where the fit crosses 50% (-b0 / b1), or None when the data cannot
    support a fit (too few papers, or no accepts / no rejects).
    """
    n = len(xs)
    k = sum(ys)
    if n < 30 or k < 5 or n - k < 5:
        return None
    b0, b1 = 0.0, 0.0
    ridge = 1e-6
    for _ in range(50):
        g0 = g1 = h00 = h01 = h11 = 0.0
        for x, y in zip(xs, ys):
            z = b0 + b1 * x
            p = 1 / (1 + math.exp(-z)) if z > -35 else 0.0
            w = p * (1 - p)
            g0 += y - p
            g1 += (y - p) * x
            h00 += w
            h01 += w * x
            h11 += w * x * x
        h00 += ridge
        h11 += ridge
        det = h00 * h11 - h01 * h01
        if det <= 0:
            return None
        d0 = (h11 * g0 - h01 * g1) / det
        d1 = (h00 * g1 - h01 * g0) / det
        b0 += d0
        b1 += d1
        if abs(d0) < 1e-9 and abs(d1) < 1e-9:
            break
    if b1 <= 0:
        return None
    return round(-b0 / b1, 3)


def pair(items):
    """[n, accepted] for a list of decided records."""
    return [len(items), sum(1 for r in items if r["acc"])]


def combo_key(ratings):
    return "".join(str(r) for r in sorted(ratings, reverse=True))


def positive_majority(ratings):
    """More ratings on the accept side (3 or 4) than on the reject side (1 or 2)."""
    pos = sum(1 for r in ratings if r >= 3)
    return pos > len(ratings) - pos


def conf_tilt(rec):
    """+1 if the confidence-weighted average is above the plain average (the more
    confident reviewers rated higher), -1 if below, 0 if equal or unknown."""
    pairs = [(r, c) for r, c in zip(rec["ratings"], rec["confidence"]) if c is not None]
    if len(pairs) != len(rec["ratings"]) or not pairs:
        return 0
    wsum = sum(c for _, c in pairs)
    if not wsum:
        return 0
    wavg = sum(r * c for r, c in pairs) / wsum
    d = wavg - rec["avg"]
    return 1 if d > 1e-9 else -1 if d < -1e-9 else 0


def composition(recs):
    """Acceptance by rating combination and simple factors, at each borderline average."""
    out = {}
    for b in BORDERLINE:
        at = [r for r in recs if r2(r["avg"]) == b]
        combos = defaultdict(list)
        for r in at:
            combos[combo_key(r["ratings"])].append(r)
        has4 = [r for r in at if 4 in r["ratings"]]
        has1 = [r for r in at if 1 in r["ratings"]]
        split = [r for r in at if max(r["ratings"]) - min(r["ratings"]) >= 2]
        major = [r for r in at if positive_majority(r["ratings"])]
        tilt = Counter()
        tilt_groups = defaultdict(list)
        for r in at:
            t = conf_tilt(r)
            tilt[t] += 1
            tilt_groups[t].append(r)
        out[f"{b:.2f}"] = {
            "n": pair(at),
            "combos": sorted(([c, *pair(v)] for c, v in combos.items()), key=lambda x: (-x[1], x[0])),
            "factors": {
                "majority": [pair(major), pair([r for r in at if not positive_majority(r["ratings"])])],
                "has4": [pair(has4), pair([r for r in at if 4 not in r["ratings"]])],
                "has1": [pair(has1), pair([r for r in at if 1 not in r["ratings"]])],
                "split": [pair(split), pair([r for r in at if max(r["ratings"]) - min(r["ratings"]) < 2])],
                "conf": [pair(tilt_groups[1]), pair(tilt_groups[-1])],
            },
        }
    return out


def change_group(delta):
    if delta < 0:
        return "down"
    if delta == 0:
        return "same"
    return "up1" if delta == 1 else "up2"


def rebuttal(recs, bin_index, n_bins):
    """Acceptance vs score change between the baseline snapshot and the final scores."""
    tracked = [r for r in recs if r["r0"] is not None and len(r["r0"]) == len(r["ratings"])]
    groups = defaultdict(list)
    by_bin = [defaultdict(list) for _ in range(n_bins)]
    paths = defaultdict(list)
    for r in tracked:
        delta = sum(r["ratings"]) - sum(r["r0"])
        g = change_group(delta)
        groups[g].append(r)
        a0 = sum(r["r0"]) / len(r["r0"])
        by_bin[bin_index(a0)][g].append(r)
        if len(r["ratings"]) == 3:
            paths[(r2(a0), r2(r["avg"]))].append(r)
    return {
        "n_tracked": len(tracked),
        "n_untracked": len(recs) - len(tracked),
        "groups": {g: pair(groups[g]) for g in CHANGE_GROUPS},
        "by_initial_bin": [{g: pair(b[g]) for g in CHANGE_GROUPS} for b in by_bin],
        # 3-review papers only, so both averages fall on thirds: [initial, final, n, accepted]
        "paths3": sorted(([a, f, *pair(v)] for (a, f), v in paths.items()), key=lambda x: (x[0], x[1])),
    }


def tier_stats(recs, bin_index, n_bins):
    acc = [r for r in recs if r["acc"]]
    counts = Counter(r["tier"] or "unknown" for r in acc)
    by_bin = [Counter() for _ in range(n_bins)]
    for r in acc:
        by_bin[bin_index(r["avg"])][r["tier"] or "unknown"] += 1
    return {
        "counts": {t: counts.get(t, 0) for t in TIERS + ["unknown"]},
        "by_bin": [{t: c.get(t, 0) for t in TIERS + ["unknown"]} for c in by_bin],
        "mean_avg": {t: round(statistics.fmean(r["avg"] for r in acc if r["tier"] == t), 3)
                     for t in TIERS if any(r["tier"] == t for r in acc)},
    }


def group_stats(key, name, full, recs, counts, ref, bin_index, n_bins, with_tiers):
    decided = [r for r in recs if r["outcome"]]
    acc = [r for r in decided if r["acc"]]
    rej = [r for r in decided if not r["acc"]]
    by_bin = [[] for _ in range(n_bins)]
    by_avg = defaultdict(list)
    for r in decided:
        by_bin[bin_index(r["avg"])].append(r)
        by_avg[r2(r["avg"])].append(r)
    n_dec, n_acc = len(decided), len(acc)
    pool = n_dec + counts["withdrawn"]
    g = {
        "key": key,
        "name": name,
        "full": full,
        "counts": {
            **counts,
            "decided": n_dec,
            "accepted": n_acc,
            "conditional": sum(1 for r in acc if r["conditional"]),
            "rejected": len(rej),
            "pending": len(recs) - n_dec,
        },
        "rate_decided": round(n_acc / n_dec, 4) if n_dec else None,
        "rate_submitted": round(n_acc / pool, 4) if pool else None,
        "ref_2026": ref,
        "cutoff": logistic_cutoff([r["avg"] for r in decided], [1 if r["acc"] else 0 for r in decided]),
        "mean_avg_accepted": round(statistics.fmean(r["avg"] for r in acc), 3) if acc else None,
        "mean_avg_rejected": round(statistics.fmean(r["avg"] for r in rej), 3) if rej else None,
        "by_bin": [pair(b) for b in by_bin],
        "by_avg": [[a, *pair(v)] for a, v in sorted(by_avg.items())],
        "composition": composition(decided),
        "rebuttal": rebuttal(decided, bin_index, n_bins),
    }
    if with_tiers:
        g["tiers"] = tier_stats(decided, bin_index, n_bins)
    return g


def load_baseline(root):
    """The earliest saved snapshot of ratings (committed under data/baseline/)."""
    files = sorted((root / "data" / "baseline").glob("ratings-*.json"))
    if not files:
        return None
    b = json.loads(files[0].read_text())
    return {
        "as_of_et": b.get("as_of_et"),
        "fetched_at": b.get("fetched_at"),
        "ratings": {pid: [int(c) for c in s] for pid, s in b["ratings"].items()},
    }


def write_decisions(out_dir, raw, root, area_short, bin_edges, bin_index, ref_path):
    """Build decisions.json + decision_papers.json.

    Returns (decided, groups): decided maps paper id -> (accepted, conditional, tier) for
    papers with a decision; groups maps group key -> its decisions.json entry. Both are
    empty if decisions are not out yet."""
    venue = raw["venue"]
    papers = raw["papers"]
    if not any(classify(p, venue)[0] for p in papers):
        print("decisions: none published yet, skipping decisions.json")
        return {}, {}

    baseline = load_baseline(root)
    base = baseline["ratings"] if baseline else {}
    ref = json.loads(ref_path.read_text()) if ref_path.exists() else {"areas": {}, "overall": {}}

    def ref_for(area):
        r = ref["overall"] if area is None else ref["areas"].get(area)
        return {"rate_decided": r.get("accept_rate_decided"), "rate_submitted": r.get("accept_rate")} if r else None

    n_bins = len(bin_edges) - 1
    recs = []
    status_by_area = defaultdict(Counter)
    decision_times = []
    for p in papers:
        area = p.get("area") or "(none)"
        vid = p.get("venueid") or ""
        if vid.endswith("/Withdrawn_Submission"):
            status_by_area[area]["withdrawn"] += 1
            continue
        if vid.endswith("/Desk_Rejected_Submission"):
            status_by_area[area]["desk_rejected"] += 1
            continue
        status_by_area[area]["active"] += 1
        revs = [r for r in p["reviews"] if r.get("rating") is not None]
        if not revs:
            status_by_area[area]["no_reviews"] += 1
            continue
        outcome, conditional, tier = classify(p, venue)
        if p.get("decision_time"):
            decision_times.append(p["decision_time"])
        ratings = [r["rating"] for r in revs]
        recs.append({
            "id": p["id"],
            "number": p.get("number"),
            "title": p.get("title"),
            "area": area,
            "ratings": ratings,
            "confidence": [r.get("confidence") for r in revs],
            "avg": sum(ratings) / len(ratings),
            "outcome": outcome,
            "acc": outcome == "accept",
            "conditional": conditional,
            "tier": tier,
            "r0": base.get(p["id"]),
        })

    with_tiers = any(r["tier"] for r in recs)

    def counts_for(area_keys):
        c = Counter()
        for a in area_keys:
            c.update(status_by_area[a])
        return {
            "submissions": c["active"] + c["withdrawn"] + c["desk_rejected"],
            "desk_rejected": c["desk_rejected"],
            "withdrawn": c["withdrawn"],
            "active": c["active"],
            "no_reviews": c["no_reviews"],
        }

    groups = [group_stats("all", "All areas", "All primary areas", recs, counts_for(status_by_area.keys()),
                          ref_for(None), bin_index, n_bins, with_tiers)]
    by_area = defaultdict(list)
    for r in recs:
        by_area[r["area"]].append(r)
    for area in status_by_area:
        groups.append(group_stats(area, area_short.get(area, area), area, by_area.get(area, []), counts_for([area]),
                                  ref_for(area), bin_index, n_bins, with_tiers))
    groups[1:] = sorted(groups[1:], key=lambda g: -(g["rate_decided"] or 0))

    posted = None
    if decision_times:
        first = min(decision_times)
        posted = datetime.fromisoformat(first).astimezone(ZoneInfo("America/New_York")).strftime("%b %-d, %Y")

    fetched = datetime.fromisoformat(raw["fetched_at"]).astimezone(ZoneInfo("America/New_York"))
    out = {
        "venue": "ICLR 2027",
        "fetched_at_utc": raw["fetched_at"],
        "as_of_et": fetched.strftime("%b %-d, %Y, %H:%M ET"),
        "decisions_posted": posted,
        "baseline_as_of_et": baseline["as_of_et"] if baseline else None,
        "bin_edges": bin_edges,
        "borderline": BORDERLINE,
        "has_tiers": with_tiers,
        "groups": groups,
    }
    (out_dir / "decisions.json").write_text(json.dumps(out, separators=(",", ":")))

    # Surprise lists.
    areas = sorted({r["area"] for r in recs}, key=lambda a: area_short.get(a, a))
    area_idx = {a: i for i, a in enumerate(areas)}
    rows = []
    for r in recs:
        if not r["outcome"]:
            continue
        avg = r2(r["avg"])
        if (r["acc"] and avg <= LOW_ACCEPT) or (not r["acc"] and avg >= HIGH_REJECT):
            row = {
                "n": r["number"],
                "id": r["id"],
                "t": r["title"] or f"Submission {r['number']}",
                "a": area_idx[r["area"]],
                "r": sorted(r["ratings"], reverse=True),
                "avg": avg,
                "d": 1 if r["acc"] else 0,
            }
            if r["r0"] is not None:
                row["r0"] = sorted(r["r0"], reverse=True)
            if r["conditional"]:
                row["c"] = 1
            if r["tier"]:
                row["tier"] = r["tier"]
            rows.append(row)
    rows.sort(key=lambda x: (x["avg"], x["n"]))
    (out_dir / "decision_papers.json").write_text(json.dumps({
        "as_of_et": out["as_of_et"],
        "baseline_as_of_et": out["baseline_as_of_et"],
        "low_accept_max": LOW_ACCEPT,
        "high_reject_min": HIGH_REJECT,
        "areas": [area_short.get(a, a) for a in areas],
        "papers": rows,
    }, separators=(",", ":"), ensure_ascii=False))

    g = groups[0]
    print(f"decisions.json: {g['counts']['decided']:,} decided, {g['counts']['accepted']:,} accepted "
          f"({g['counts']['conditional']} conditional), rate {g['rate_decided']:.1%} of decided / "
          f"{g['rate_submitted']:.1%} of non-desk-rejected; 50% cutoff {g['cutoff']}; tiers: {with_tiers}")
    print(f"decision_papers.json: {sum(1 for x in rows if x['d']):,} accepted <= {LOW_ACCEPT}, "
          f"{sum(1 for x in rows if not x['d']):,} rejected >= {HIGH_REJECT}")
    decided = {r["id"]: (r["acc"], r["conditional"], r["tier"]) for r in recs if r["outcome"]}
    return decided, {g["key"]: g for g in groups}
