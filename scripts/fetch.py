#!/usr/bin/env python3
"""Fetch every ICLR 2027 submission + official review score from OpenReview.

Pages through submissions sorted by number with `details=directReplies`, the
pattern OpenReview documents for pulling a venue's reviews. Official reviews are
direct replies to the submission, so each page brings its papers' reviews along.
Only the score fields are kept; the review text is dropped right after download.
Once decisions are out, the same pages also carry each paper's `Decision` reply
(decision string + time) and whether a meta-review exists.

(Until Dec 2026 this used a single sorted query over the venue meta-invitation
`/-/Edit`; OpenReview now rejects that with `MaxTimeMSExpired`, because sorting or
deep-paging ~170k notes exceeds its ~10 s query limit. Submission pages take ~2 s.)

Credentials come from env vars OPENREVIEW_USERNAME / OPENREVIEW_PASSWORD
(a local `.env` file in the repo root is loaded automatically).

Output: data/raw/latest.json (plus a timestamped copy).
"""
import argparse
import json
import os
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import orapi  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
VENUE = "ICLR.cc/2027/Conference"
SCORE_FIELDS = ["rating", "confidence", "soundness", "presentation", "informativeness"]


def as_int(v):
    """Score values are ints; tolerate legacy '3: label' strings just in case."""
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return int(v)
    s = str(v).strip()
    head = s.split(":", 1)[0].strip()
    try:
        return int(float(head))
    except ValueError:
        return None


def ms_iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="seconds") if ms else None


def cval(note, key):
    v = note.get("content", {}).get(key)
    return v.get("value") if isinstance(v, dict) else v


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--venue", default=VENUE)
    ap.add_argument("--page-size", type=int, default=1000)
    ap.add_argument("--pause", type=float, default=0.5, help="seconds between pages")
    ap.add_argument("--out", default=str(ROOT / "data" / "raw"))
    args = ap.parse_args()

    orapi.load_dotenv(ROOT / ".env")
    user, pw = os.environ.get("OPENREVIEW_USERNAME"), os.environ.get("OPENREVIEW_PASSWORD")
    if not (user and pw):
        sys.exit("Set OPENREVIEW_USERNAME and OPENREVIEW_PASSWORD (env vars or .env file).")

    client = orapi.Client(user, pw)
    print("Logged in to OpenReview.", flush=True)

    started = datetime.now(timezone.utc)
    review_suffix = "/-/Official_Review"
    decision_suffix = "/-/Decision"
    meta_suffix = "/-/Meta_Review"

    papers = {}  # submission id -> paper record
    n_reviews = 0
    other = Counter()  # other direct-reply types, for the log only
    total = None
    offset = 0
    t0 = time.time()
    while True:
        res = client.get(
            "/notes",
            invitation=f"{args.venue}/-/Submission",
            sort="number:asc",
            limit=args.page_size,
            offset=offset,
            details="directReplies",
        )
        notes = res.get("notes", [])
        if total is None:
            total = res.get("count")
        for n in notes:
            revs = []
            decision = None  # latest Decision reply
            has_meta = False
            for rep in (n.get("details") or {}).get("directReplies") or []:
                invs = rep.get("invitations", [])
                if any(i.endswith(review_suffix) for i in invs):
                    revs.append({
                        **{f: as_int(cval(rep, f)) for f in SCORE_FIELDS},
                        "modified": rep.get("tmdate") != rep.get("tcdate"),
                    })
                elif any(i.endswith(decision_suffix) for i in invs):
                    if decision is None or (rep.get("tmdate") or 0) > (decision.get("tmdate") or 0):
                        decision = rep
                elif any(i.endswith(meta_suffix) for i in invs):
                    has_meta = True
                else:
                    other[next((i.split("/-/")[-1] for i in invs if not i.endswith("/-/Edit")), "?")] += 1
            if n["id"] not in papers:
                n_reviews += len(revs)
            papers[n["id"]] = {
                "id": n["id"],
                "number": n.get("number"),
                "title": cval(n, "title"),
                "area": cval(n, "primary_area"),
                "venueid": cval(n, "venueid"),
                # Public venue string; after decisions it may carry the tier ("ICLR 2027 Oral").
                "venue": cval(n, "venue"),
                "reviews": revs,
                "decision": cval(decision, "decision") if decision else None,
                "decision_time": ms_iso(decision.get("tcdate") or decision.get("cdate")) if decision else None,
                "has_metareview": has_meta,
            }
        offset += len(notes)
        elapsed = time.time() - t0
        print(f"  {offset:>6,} / {total or '?':>} submissions  ({n_reviews:,} reviews so far)  {elapsed:4.0f}s", flush=True)
        if not notes or (total is not None and offset >= total):
            break
        time.sleep(args.pause)

    n_reviews = sum(len(p["reviews"]) for p in papers.values())
    status = Counter((p["venueid"] or "").rsplit("/", 1)[-1] for p in papers.values())
    print(f"Done in {time.time() - t0:.0f}s: {len(papers):,} submissions, {n_reviews:,} reviews, "
          f"other direct replies: {dict(other)}")
    print(f"Submission status: {dict(status)}")
    decisions = Counter(p["decision"] for p in papers.values() if p["decision"])
    if decisions:
        print(f"Decisions: {dict(decisions)}; meta-reviews: {sum(p['has_metareview'] for p in papers.values()):,}")
    if total is not None and len(papers) < total * 0.98:
        sys.exit(f"Only got {len(papers):,} of {total:,} submissions; aborting so a partial snapshot is not published.")

    out = {
        "venue": args.venue,
        "fetched_at": started.isoformat(timespec="seconds"),
        "n_submissions": len(papers),
        "n_reviews": n_reviews,
        "papers": sorted(papers.values(), key=lambda p: p["number"] or 0),
    }
    outdir = Path(args.out)
    outdir.mkdir(parents=True, exist_ok=True)
    stamp = started.strftime("%Y%m%dT%H%MZ")
    for path in (outdir / f"snapshot-{stamp}.json", outdir / "latest.json"):
        path.write_text(json.dumps(out, separators=(",", ":")))
    print(f"Wrote {outdir / 'latest.json'}")


if __name__ == "__main__":
    main()
