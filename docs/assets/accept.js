/* ICLR 2027 decisions page: renders accept.html from data/decisions.json
   (+ data/decision_papers.json, loaded when its section comes into view). Helpers in common.js. */
(function () {
  "use strict";

  const { el, svg, svgText, colPath, attachTip, fmtInt, pct, f2, forumUrl, downloadCsv, slug, whenNear, decisionText, decisionBadge } = window.Site;

  const MIN_N = 10; // cells / bars with fewer decided papers are greyed out
  const CHANGES = [
    ["down", "Lowered", "var(--r1)"],
    ["same", "Unchanged", "var(--neutral-a)"],
    ["up1", "+1 point", "var(--r3)"],
    ["up2", "+2 points or more", "var(--r4)"],
  ];
  const OUTCOMES = [
    ["accepted", "Accepted", "var(--r4)", "var(--r4-ink)"],
    ["rejected", "Rejected", "var(--r2)", "var(--r2-ink)"],
    ["pending", "Awaiting decision", "var(--grid)", "var(--text-primary)"],
    ["withdrawn", "Withdrawn", "var(--neutral-a)", "var(--neutral-a-ink)"],
    ["desk_rejected", "Desk rejected", "var(--neutral-b)", "var(--neutral-b-ink)"],
  ];
  const FACTORS = [
    ["majority", "Most ratings are 3 or 4"],
    ["has4", "At least one rating of 4"],
    ["has1", "At least one rating of 1"],
    ["split", "Ratings 2 or more points apart"],
    ["conf", "More confident reviewers rated higher*"],
  ];
  const TIER_NAMES = { oral: "Oral", spotlight: "Spotlight", poster: "Poster", unknown: "No tier listed" };

  let D = null;
  let sel = 0; // index into D.groups; 0 = all areas
  const G = () => D.groups[sel];
  const ALL = () => D.groups[0];
  const isAll = () => sel === 0;
  const visibleGroups = () => (isAll() ? [ALL()] : [ALL(), G()]);
  const where = (g) => (g.key === "all" ? "all areas" : g.name);
  const rateOf = (pair) => (pair && pair[0] ? pair[1] / pair[0] : null);
  const baseShort = () => (D.baseline_as_of_et || "Nov 17").split(",")[0];
  const binLabel = (i) => {
    const e = D.bin_edges, lo = e[i], hi = e[i + 1];
    return i === e.length - 2 ? `${lo.toFixed(2)}–${hi.toFixed(2)}` : `${lo.toFixed(2)}–${(hi - 0.01).toFixed(2)}`;
  };
  // Sequential blue fill for an acceptance rate in a table cell.
  function shade(td, r, n) {
    if (n < MIN_N) { td.classList.add("few"); return; }
    if (r > 0.004) td.style.background = `rgba(var(--pos), ${(0.06 + r * 0.6).toFixed(3)})`;
  }
  const tag = (g) => el("span", { class: "tag " + (g.key === "all" ? "all" : "area"), text: g.key === "all" ? "All areas" : g.name, title: g.full });

  // ---------- Area selector ----------
  function renderAreaControls() {
    const box = document.getElementById("area-sel");
    const areas = D.groups.map((g, i) => [g, i]).slice(1).sort((a, b) => a[0].name.localeCompare(b[0].name));
    box.replaceChildren(el("option", { value: "0", text: "All areas" }),
      ...areas.map(([g, i]) => el("option", { value: String(i), text: g.name, title: g.full })));
    const key = new URLSearchParams(location.search).get("area");
    const i = key ? D.groups.findIndex((g) => g.key === key) : -1;
    sel = i > 0 ? i : 0;
    box.addEventListener("change", () => setArea(parseInt(box.value, 10) || 0));
    document.getElementById("area-reset").addEventListener("click", () => setArea(0));
    syncAreaBar();
  }
  function syncAreaBar() {
    document.getElementById("area-sel").value = String(sel);
    document.getElementById("areabar").classList.toggle("selected", !isAll());
    document.getElementById("area-reset").hidden = isAll();
    document.getElementById("area-hint").textContent = isAll()
      ? "Pick an area to see its numbers next to all areas in every section."
      : `Showing ${G().name}, with all areas for comparison.`;
    document.getElementById("to-scores").href = "index.html" + (isAll() ? "" : "?area=" + encodeURIComponent(G().key));
  }
  function setArea(i) {
    sel = i;
    const url = new URL(location.href);
    if (isAll()) url.searchParams.delete("area"); else url.searchParams.set("area", G().key);
    history.replaceState(null, "", url);
    syncAreaBar();
    renderAreaDependent();
  }

  // ---------- Tiles ----------
  function renderTiles() {
    const g = G(), a = ALL(), c = g.counts, ref = g.ref_2026 || {};
    const reb = g.rebuttal, nt = reb.n_tracked || 1;
    const up = reb.groups.up1[0] + reb.groups.up2[0], down = reb.groups.down[0];
    const allSuffix = (s) => (isAll() ? "" : ` · all areas ${s}`);
    const tiles = [
      ["Accepted", fmtInt(c.accepted), c.conditional ? `incl. ${fmtInt(c.conditional)} conditional · of ${fmtInt(c.decided)} decided` : `of ${fmtInt(c.decided)} decided papers`],
      ["Acceptance rate", pct(g.rate_decided), `of decided papers · ICLR 2026: ${pct(ref.rate_decided)}` + allSuffix(pct(a.rate_decided))],
      ["Of all submissions", pct(g.rate_submitted), `incl. withdrawn, excl. desk rejects · ICLR 2026: ${pct(ref.rate_submitted)}`],
      ["50% line", f2(g.cutoff), "average where half the papers were accepted" + allSuffix(f2(a.cutoff))],
      [`Ratings rose after ${baseShort()}`, pct(up / nt, 0), `${pct(down / nt)} fell · ${fmtInt(reb.n_tracked)} papers tracked`],
    ];
    if (c.pending) tiles.push(["Awaiting decision", fmtInt(c.pending), "reviewed, no public decision yet"]);
    document.getElementById("tiles-cap").replaceChildren(document.createTextNode("Showing "), el("b", { text: where(g) }),
      document.createTextNode(D.decisions_posted ? ` · decisions posted ${D.decisions_posted}` : ""));
    document.getElementById("tiles").replaceChildren(...tiles.map(([l, v, n]) =>
      el("div", { class: "card tile" }, el("div", { class: "label", text: l }), el("div", { class: "value", text: v }), el("div", { class: "note", text: n }))));
  }

  // ---------- Funnel (100% stacked bar of all submissions) ----------
  function renderFunnel() {
    const groups = visibleGroups();
    const used = OUTCOMES.filter(([k]) => k !== "pending" || groups.some((g) => g.counts.pending));
    document.getElementById("funnel-legend").replaceChildren(...used.map(([, label, color]) =>
      el("span", null, el("span", { class: "sw", style: `background: ${color}` }), document.createTextNode(label))));
    const kids = [el("div", { class: "head", text: "Area" }), el("div", { class: "head", text: "Share of submissions by outcome" }), el("div", { class: "head mean", text: "Submitted" })];
    groups.forEach((g) => {
      const total = g.counts.submissions || 1;
      const name = el("div", { class: "name" + (g.key === "all" ? " all" : " sel"), title: g.full, text: g.key === "all" ? "All areas" : g.name });
      const stack = el("div", { class: "stack", role: "img" });
      stack.setAttribute("aria-label", g.name + ": " + used.map(([k, label]) => `${label} ${fmtInt(g.counts[k])}`).join(", "));
      used.forEach(([k, label, color, ink]) => {
        const n = g.counts[k];
        if (!n) return;
        const seg = el("div", { class: "seg", style: `flex-grow:${n}; background:${color}; color:${ink}` });
        seg.dataset.share = n / total;
        attachTip(seg, () => [["v", pct(n / total)], ["", `${label} · ${where(g)}`], ["k", `${fmtInt(n)} of ${fmtInt(total)} submissions`]]);
        stack.append(seg);
      });
      kids.push(name, stack, el("div", { class: "mean", text: fmtInt(g.counts.submissions) }));
    });
    document.getElementById("funnel").replaceChildren(...kids);
    labelSegments();
  }
  function labelSegments() {
    document.querySelectorAll("#funnel .seg").forEach((seg) => {
      const s = parseFloat(seg.dataset.share);
      const label = s >= 0.1 ? (s * 100).toFixed(0) + "%" : (s * 100).toFixed(1) + "%";
      seg.textContent = seg.clientWidth >= label.length * 7 + 10 ? label : "";
    });
  }

  // ---------- Acceptance rate by score interval ----------
  let draws = [];
  function yAxis(s, m, W, ih, y) {
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => {
      if (v > 0) s.append(svg("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: "gridline" }));
      s.append(svgText(m.l - 6, y(v) + 3.5, Math.round(v * 100) + "%", { "text-anchor": "end", class: "tick" }));
    });
    s.append(svg("line", { x1: m.l, x2: W - m.r, y1: m.t + ih, y2: m.t + ih, class: "baseline" }));
  }
  function drawAcceptBins(container, g) {
    const W = Math.max(280, container.clientWidth || 500), H = 250;
    const m = { l: 40, r: 8, t: 26, b: 24 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const e = D.bin_edges, nb = e.length - 1, slot = iw / nb, bw = Math.min(40, slot - 6);
    const xv = (v) => m.l + ((v - e[0]) / (e[nb] - e[0])) * iw;
    const y = (v) => m.t + ih - v * ih;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Acceptance rate by average rating, ${where(g)}` });
    yAxis(s, m, W, ih, y);
    g.by_bin.forEach(([n, k], i) => {
      const r = n ? k / n : 0, cx = m.l + slot * i + slot / 2, h = r * ih;
      const p = svg("path", { d: colPath(cx - bw / 2, m.t + ih - h, bw, h), class: "bar" + (n < MIN_N ? " faint" : "") });
      s.append(p);
      if (n >= MIN_N && r >= 0.005 && slot >= 28) s.append(svgText(cx, m.t + ih - h - 6, pct(r, 0), { "text-anchor": "middle", class: "lbl" }));
      const hit = svg("rect", { x: m.l + slot * i, y: m.t, width: slot, height: ih, class: "hit" });
      s.append(hit);
      attachTip(hit, () => [["v", n ? `${pct(r)} accepted` : "No papers"], ["", `Average ${binLabel(i)} · ${where(g)}`],
        ["k", `${fmtInt(k)} of ${fmtInt(n)} decided papers${n && n < MIN_N ? " · few papers" : ""}`]], p);
    });
    e.forEach((v, i) => {
      const isInt = Math.abs(v - Math.round(v)) < 1e-9;
      s.append(svgText(m.l + slot * i, H - 6, isInt ? String(v) : v.toFixed(2), { "text-anchor": "middle", class: isInt ? "xlbl tick" : "tick" }));
    });
    if (g.cutoff != null) {
      const cx = xv(g.cutoff);
      s.append(svg("line", { x1: cx, x2: cx, y1: m.t - 4, y2: m.t + ih, class: "cutline" }));
      s.append(svgText(cx, m.t - 10, `50% at ${f2(g.cutoff)}`, { "text-anchor": "middle", class: "lbl" }));
    }
    container.replaceChildren(s);
  }
  function scoreCard(g, tagged) {
    const card = el("div", { class: "card panel" });
    if (tagged) card.append(tag(g));
    const chart = el("div", { class: "chart" });
    card.append(el("div", { class: "meta" }, document.createTextNode(`n = ${fmtInt(g.counts.decided)} decided papers · `),
      el("b", { text: pct(g.rate_decided) }), document.createTextNode(" accepted · 50% line "), el("b", { text: f2(g.cutoff) })), chart);
    draws.push(() => drawAcceptBins(chart, g));
    return card;
  }
  function renderByScore() {
    const box = document.getElementById("by-score-charts");
    box.replaceChildren(isAll() ? scoreCard(ALL(), false) : el("div", { class: "grid-cmp" }, scoreCard(ALL(), true), scoreCard(G(), true)));
  }
  function renderAvgTable() {
    const groups = visibleGroups();
    document.getElementById("avg-min").textContent = String(MIN_N);
    const maps = groups.map((g) => new Map(g.by_avg.map(([a, n, k]) => [a.toFixed(2), [n, k]])));
    const keys = [...new Set(groups.flatMap((g) => g.by_avg.filter((r) => r[1] >= MIN_N).map((r) => r[0].toFixed(2))))]
      .sort((a, b) => parseFloat(a) - parseFloat(b));
    const head = [];
    if (groups.length > 1) head.push(el("tr", null, el("th"), ...groups.map((g) => el("th", { colspan: "3", class: "grp", text: g.key === "all" ? "All areas" : g.name }))));
    head.push(el("tr", null, el("th", { text: "Average" }), ...groups.flatMap(() => [el("th", { text: "Papers" }), el("th", { text: "Accepted" }), el("th", { text: "Rate" })])));
    const rows = keys.map((key) => el("tr", null, el("td", { text: key }), ...groups.flatMap((g, gi) => {
      const [n, k] = maps[gi].get(key) || [0, 0];
      const td = el("td", { text: n ? pct(k / n, 0) : "–" });
      if (n) { shade(td, k / n, n); td.title = `${fmtInt(k)} of ${fmtInt(n)} accepted (${where(g)})`; }
      return [el("td", { text: n ? fmtInt(n) : "–" }), el("td", { text: n ? fmtInt(k) : "–" }), td];
    })));
    document.getElementById("avg-table").replaceChildren(el("thead", null, ...head), el("tbody", null, ...rows));
  }

  // ---------- By area ----------
  function renderAreaBars() {
    const box = document.getElementById("area-bars");
    const vals = D.groups.flatMap((g) => [g.rate_decided || 0, (g.ref_2026 && g.ref_2026.rate_decided) || 0]);
    const max = Math.max(0.1, Math.ceil(Math.max(...vals) * 10 + 0.001) / 10);
    const ticks = [];
    for (let t = 0; t <= max + 1e-9; t += 0.1) ticks.push(Math.round(t * 10) / 10);
    const axis = el("div", { class: "axis" }, ...ticks.map((t) => el("span", { style: `left:${(t / max) * 100}%`, text: Math.round(t * 100) + "%" })));
    const kids = [el("div", { class: "head", text: "Area" }), axis, el("div", { class: "head mean", text: "2027" })];
    D.groups.forEach((g, i) => {
      const ref = g.ref_2026 && g.ref_2026.rate_decided;
      const cls = g.key === "all" ? " all" : i === sel && !isAll() ? " sel" : "";
      const name = el("div", { class: "name" + cls, title: g.full, text: g.key === "all" ? "All areas" : g.name });
      const track = el("div", { class: "track" }, ...ticks.slice(1).map((t) => el("span", { class: "gl", style: `left:${(t / max) * 100}%` })));
      const bar = el("div", { class: "hbar" + cls, style: `width:${((g.rate_decided || 0) / max) * 100}%` });
      track.append(bar);
      if (ref != null) track.append(el("span", { class: "refdot", style: `left:${(ref / max) * 100}%` }));
      const row = [name, track, el("div", { class: "mean" + cls, text: pct(g.rate_decided) })];
      const lines = () => {
        const d = ref != null ? (g.rate_decided - ref) * 100 : null;
        return [["v", `${pct(g.rate_decided)} accepted`], ["", g.key === "all" ? "All areas" : g.name],
          ["k", `${fmtInt(g.counts.accepted)} of ${fmtInt(g.counts.decided)} decided papers`],
          ["k", ref != null ? `ICLR 2026: ${pct(ref)} (${d >= 0 ? "+" : ""}${d.toFixed(1)} pts)` : "No ICLR 2026 figure"],
          ["k", g.key === "all" ? "" : "Click to select this area"]];
      };
      row.forEach((node) => {
        attachTip(node, lines);
        if (g.key !== "all") { node.classList.add("clickable"); node.addEventListener("click", () => setArea(i === sel ? 0 : i)); }
      });
      kids.push(...row);
    });
    box.replaceChildren(...kids);
  }
  function renderHeat() {
    // Intervals below 2.00 are merged into one column: almost nothing there was accepted.
    const e = D.bin_edges, nb = e.length - 1;
    const low = e.map((v, i) => i).filter((i) => i < nb && e[i + 1] <= 2.0 + 1e-9);
    const cols = [{ label: `< ${(2).toFixed(2)}`, idx: low }].concat(
      Array.from({ length: nb }, (_, i) => i).filter((i) => !low.includes(i)).map((i) => ({ label: binLabel(i), idx: [i] })));
    const head = el("tr", null, el("th", { text: "Area" }), el("th", { text: "Decided" }), el("th", { text: "Rate" }), el("th", { text: "2026" }), el("th", { text: "50% line" }),
      ...cols.map((c) => el("th", { text: c.label })));
    const rows = D.groups.map((g, gi) => {
      const tr = el("tr", g.key === "all" ? { class: "all" } : gi === sel && !isAll() ? { class: "sel" } : null);
      const ref = g.ref_2026 && g.ref_2026.rate_decided;
      tr.append(el("td", { class: "areaname", title: g.full, text: g.key === "all" ? "All areas" : g.name }),
        el("td", { text: fmtInt(g.counts.decided) }), el("td", { text: pct(g.rate_decided) }),
        el("td", { class: "muted", text: ref != null ? pct(ref) : "–" }), el("td", { text: f2(g.cutoff) }));
      cols.forEach((c) => {
        const n = c.idx.reduce((s, i) => s + g.by_bin[i][0], 0), k = c.idx.reduce((s, i) => s + g.by_bin[i][1], 0);
        const td = el("td", { text: n ? pct(k / n, 0) : "–" });
        if (n) shade(td, k / n, n);
        td.title = `${g.key === "all" ? "All areas" : g.name}, average ${c.label}: ${fmtInt(k)} of ${fmtInt(n)} accepted`;
        tr.append(td);
      });
      return tr;
    });
    document.getElementById("heat-table").replaceChildren(el("thead", null, head), el("tbody", null, ...rows));
  }

  // ---------- Composition at borderline averages ----------
  const chips = (digits) => {
    const box = el("span", { class: "ratings" }, ...String(digits).split("").map((r) => el("span", { class: "chip r" + r, text: r })));
    box.setAttribute("aria-label", "Ratings " + String(digits).split("").join(", "));
    return box;
  };
  function renderComposition() {
    const g = G(), minN = isAll() ? 20 : 5;
    document.getElementById("comp-sub").textContent = `Papers with the same average can have very different sets of ratings. For each borderline average, the acceptance rate of each combination of ratings in ${where(g)}` +
      (isAll() ? "." : ". Dots mark the same combination across all areas.") + ` Combinations with fewer than ${minN} papers are hidden.`;
    const cards = D.borderline.map((b) => {
      const key = b.toFixed(2), comp = g.composition[key], allComp = ALL().composition[key];
      const [n, k] = comp.n;
      const card = el("div", { class: "card panel" }, el("h3", { text: `Average ${key}` }),
        el("div", { class: "meta" }, document.createTextNode(`n = ${fmtInt(n)} papers · `), el("b", { text: n ? pct(k / n, 0) : "–" }), document.createTextNode(" accepted")));
      const shown = comp.combos.filter((c) => c[1] >= minN).slice(0, 6);
      const rest = comp.combos.filter((c) => !shown.includes(c));
      if (!shown.length) { card.append(el("p", { class: "muted", text: "Too few papers with this average." })); return card; }
      const list = el("div", { class: "combos" });
      shown.forEach(([c, cn, ck]) => {
        const r = ck / cn;
        const track = el("div", { class: "track" }, ...[0.25, 0.5, 0.75].map((t) => el("span", { class: "gl", style: `left:${t * 100}%` })),
          el("div", { class: "hbar", style: `width:${r * 100}%` }));
        const ref = !isAll() ? allComp.combos.find((x) => x[0] === c) : null;
        if (ref) track.append(el("span", { class: "refdot", style: `left:${(ref[2] / ref[1]) * 100}%` }));
        const val = el("div", { class: "val" }, el("b", { text: pct(r, 0) }), el("span", { class: "muted", text: ` · ${fmtInt(cn)}` }));
        const row = [el("div", { class: "lab" }, chips(c)), track, val];
        row.forEach((node) => attachTip(node, () => [["v", `${pct(r)} accepted`], ["", `Ratings ${c.split("").join(", ")} · ${where(g)}`],
          ["k", `${fmtInt(ck)} of ${fmtInt(cn)} papers`], ["k", ref ? `All areas: ${pct(ref[2] / ref[1])} of ${fmtInt(ref[1])}` : ""]]));
        list.append(...row);
      });
      card.append(list);
      if (rest.length) {
        const rn = rest.reduce((s, c) => s + c[1], 0);
        card.append(el("p", { class: "muted small", text: `+ ${rest.length} rarer combination${rest.length > 1 ? "s" : ""} (${fmtInt(rn)} paper${rn > 1 ? "s" : ""})` }));
      }
      return card;
    });
    document.getElementById("comp-cards").replaceChildren(...cards);
  }
  function renderFactors() {
    const g = G();
    const head = [
      el("tr", null, el("th", { text: "" }), ...D.borderline.map((b) => el("th", { colspan: "2", class: "grp", text: `Average ${b.toFixed(2)}` }))),
      el("tr", null, el("th", { text: "Property" }), ...D.borderline.flatMap(() => [el("th", { text: "Yes" }), el("th", { text: "No" })])),
    ];
    const rows = FACTORS.map(([key, label]) => el("tr", null, el("td", { text: label }), ...D.borderline.flatMap((b) => {
      const f = g.composition[b.toFixed(2)].factors[key];
      return f.map(([n, k], j) => {
        const ok = n >= MIN_N;
        const td = el("td", { text: ok ? pct(k / n, 0) : "–" });
        if (ok) shade(td, k / n, n); else td.classList.add("few");
        td.title = `${label.replace("*", "")}: ${j === 0 ? "yes" : "no"} · ${fmtInt(k)} of ${fmtInt(n)} accepted`;
        return td;
      });
    })));
    const foot = el("tr", { class: "foot" }, el("td", { colspan: String(1 + 2 * D.borderline.length),
      text: "* Yes = the confidence-weighted average is above the plain average; No = below. Papers where the two are equal are left out." }));
    document.getElementById("factor-table").replaceChildren(el("thead", null, ...head), el("tbody", null, ...rows, foot));
  }

  // ---------- Rebuttal / score changes ----------
  const REB_BINS = [2, 3, 4, 5, 6]; // initial-average intervals 1.67 … 3.32
  function drawRebuttal(container, g) {
    const reb = g.rebuttal;
    const W = Math.max(300, container.clientWidth || 600), H = 270;
    const m = { l: 40, r: 8, t: 20, b: 42 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const slot = iw / REB_BINS.length, gap = 2;
    const bw = Math.min(34, (slot * 0.82 - gap * (CHANGES.length - 1)) / CHANGES.length);
    const y = (v) => m.t + ih - v * ih;
    const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Acceptance rate by ${baseShort()} average and later change, ${where(g)}` });
    yAxis(s, m, W, ih, y);
    REB_BINS.forEach((bi, gi) => {
      const cx = m.l + slot * gi + slot / 2;
      const groupW = CHANGES.length * bw + gap * (CHANGES.length - 1);
      const cell = reb.by_initial_bin[bi];
      let total = 0;
      CHANGES.forEach(([key, label, color], j) => {
        const [n, k] = cell[key];
        total += n;
        if (!n) return;
        const r = k / n, h = r * ih, x = cx - groupW / 2 + j * (bw + gap);
        const p = svg("path", { d: colPath(x, m.t + ih - h, bw, Math.max(h, 0.5)), style: `fill:${color}`, class: "gbar" + (n < MIN_N ? " faint" : "") });
        s.append(p);
        if (bw >= 20 && n >= MIN_N) s.append(svgText(x + bw / 2, m.t + ih - h - 5, pct(r, 0), { "text-anchor": "middle", class: "lbl small" }));
        const hit = svg("rect", { x: x - gap / 2, y: m.t, width: bw + gap, height: ih, class: "hit" });
        s.append(hit);
        attachTip(hit, () => [["v", `${pct(r)} accepted`], ["", `${label} · ${baseShort()} average ${binLabel(bi)}`],
          ["k", `${fmtInt(k)} of ${fmtInt(n)} papers${n < MIN_N ? " · few papers" : ""}`]], p);
      });
      s.append(svgText(cx, m.t + ih + 16, binLabel(bi), { "text-anchor": "middle", class: "xlbl" }));
      s.append(svgText(cx, m.t + ih + 31, `n = ${fmtInt(total)}`, { "text-anchor": "middle", class: "tick" }));
    });
    container.replaceChildren(s);
  }
  function pathMap(g) {
    return new Map(g.rebuttal.paths3.map(([a, f, n, k]) => [`${a.toFixed(2)}|${f.toFixed(2)}`, [n, k]]));
  }
  function renderRebuttal() {
    const g = G(), reb = g.rebuttal, nt = reb.n_tracked || 1;
    document.getElementById("reb-sub").textContent = `Change in each paper's ratings between the earliest saved snapshot (${D.baseline_as_of_et}) and the final scores, in ${where(g)}. Only papers with the same number of reviews at both times are included.`;
    // Headline finding, computed from the selected group.
    const mid = reb.by_initial_bin[4]; // 2.33–2.66
    const pm = pathMap(g);
    const up = pm.get("2.33|2.67"), stay = pm.get("2.67|2.67");
    const parts = [];
    if (mid.same[0] >= MIN_N && mid.up1[0] >= MIN_N) {
      parts.push(el("p", null, document.createTextNode(`Of papers averaging ${binLabel(4)} on ${baseShort()}, `),
        el("b", { text: pct(rateOf(mid.same), 0) }), document.createTextNode(" were accepted when their ratings did not change, "),
        el("b", { text: pct(rateOf(mid.up1), 0) }), document.createTextNode(" after a +1 point change"),
        ...(mid.up2[0] >= MIN_N ? [document.createTextNode(" and "), el("b", { text: pct(rateOf(mid.up2), 0) }), document.createTextNode(" after +2 points or more")] : []),
        document.createTextNode(".")));
    }
    if (up && stay && up[0] >= MIN_N && stay[0] >= MIN_N) {
      parts.push(el("p", null, document.createTextNode("What counted was the final average, not how a paper got there: 3-review papers that moved from 2.33 to 2.67 were accepted "),
        el("b", { text: pct(rateOf(up), 0) }), document.createTextNode(" of the time, compared with "),
        el("b", { text: pct(rateOf(stay), 0) }), document.createTextNode(" for papers that were at 2.67 all along.")));
    }
    parts.push(el("p", { class: "muted", text: `${pct((reb.groups.up1[0] + reb.groups.up2[0]) / nt, 0)} of tracked papers ended with higher ratings than on ${baseShort()}, ${pct(reb.groups.down[0] / nt)} with lower ones.` }));
    document.getElementById("reb-finding").replaceChildren(...parts);
    document.getElementById("reb-meta").textContent = `${fmtInt(reb.n_tracked)} papers tracked · ${fmtInt(reb.n_untracked)} left out because their number of reviews changed · bars with fewer than ${MIN_N} papers are faded`;
    document.getElementById("reb-legend").replaceChildren(...CHANGES.map(([key, label, color]) =>
      el("span", null, el("span", { class: "sw", style: `background:${color}` }), document.createTextNode(`${label} (${fmtInt(reb.groups[key][0])})`))));
    const chart = document.getElementById("reb-chart");
    draws.push(() => drawRebuttal(chart, g));
    renderPathTable(g, pm);
  }
  function renderPathTable(g, pm) {
    const ROWS = [1.67, 2.0, 2.33, 2.67, 3.0, 3.33], COLS = [1.67, 2.0, 2.33, 2.67, 3.0, 3.33, 3.67];
    const head = el("tr", null, el("th", { text: `${baseShort()} ↓ · final →` }), ...COLS.map((c) => el("th", { text: c.toFixed(2) })), el("th", { text: "Papers" }));
    const rows = ROWS.map((a) => {
      let tot = 0;
      const tds = COLS.map((f) => {
        const v = pm.get(`${a.toFixed(2)}|${f.toFixed(2)}`);
        const td = el("td", { text: v ? pct(v[1] / v[0], 0) : "" });
        if (Math.abs(a - f) < 1e-9) td.classList.add("diag");
        if (v) {
          tot += v[0];
          shade(td, v[1] / v[0], v[0]);
          td.title = `${a.toFixed(2)} on ${baseShort()} → ${f.toFixed(2)} final: ${fmtInt(v[1])} of ${fmtInt(v[0])} accepted`;
        }
        return td;
      });
      return el("tr", null, el("td", { class: "rowhead", text: a.toFixed(2) }), ...tds, el("td", { class: "muted", text: fmtInt(tot) }));
    });
    document.getElementById("path-table").replaceChildren(el("thead", null, head), el("tbody", null, ...rows));
  }

  // ---------- Presentation tiers (shown once OpenReview publishes them) ----------
  function renderTiers() {
    const sec = document.getElementById("tiers"), g = G(), t = D.has_tiers && g.tiers;
    sec.hidden = !t;
    document.getElementById("toc-tiers").hidden = !t;
    if (!t) return;
    const acc = g.counts.accepted || 1;
    const names = ["oral", "spotlight", "poster"].concat(t.counts.unknown ? ["unknown"] : []);
    document.getElementById("tier-tiles").replaceChildren(...names.map((k) => el("div", { class: "card tile" },
      el("div", { class: "label", text: TIER_NAMES[k] }), el("div", { class: "value", text: fmtInt(t.counts[k]) }),
      el("div", { class: "note", text: `${pct(t.counts[k] / acc)} of accepted papers` + (t.mean_avg[k] != null ? ` · mean average ${f2(t.mean_avg[k])}` : "") }))));
    const head = el("tr", null, el("th", { text: "Average" }), el("th", { text: "Accepted" }), ...names.map((k) => el("th", { text: TIER_NAMES[k] })));
    const rows = t.by_bin.map((c, i) => {
      const tot = names.reduce((s, k) => s + c[k], 0);
      if (!tot) return null;
      return el("tr", null, el("td", { text: binLabel(i) }), el("td", { text: fmtInt(tot) }),
        ...names.map((k) => el("td", { text: c[k] ? `${fmtInt(c[k])} (${pct(c[k] / tot, 0)})` : "–" })));
    }).filter(Boolean);
    document.getElementById("tier-table").replaceChildren(el("thead", null, head), el("tbody", null, ...rows));
  }

  // ---------- Surprising decisions ----------
  const SP_PAGE = 100;
  let SP = null, spMode = "low", spShown = SP_PAGE, spRows = [];
  function spFiltered() {
    const area = isAll() ? -1 : SP.areas.indexOf(G().name);
    const q = document.getElementById("sp-q").value.trim().toLowerCase();
    const rows = SP.papers.filter((p) => (spMode === "low" ? p.d === 1 : p.d === 0) && (area < 0 || p.a === area) && (!q || p.t.toLowerCase().includes(q)));
    return spMode === "low" ? rows.sort((a, b) => a.avg - b.avg || a.n - b.n) : rows.sort((a, b) => b.avg - a.avg || a.n - b.n);
  }
  function renderSurprises(resetPaging) {
    if (!SP) return;
    if (resetPaging) spShown = SP_PAGE;
    spRows = spFiltered();
    const showArea = isAll();
    const lim = spMode === "low" ? `≤ ${SP.low_accept_max.toFixed(2)}` : `≥ ${SP.high_reject_min.toFixed(2)}`;
    document.getElementById("sp-count").replaceChildren(el("b", { text: fmtInt(spRows.length) }),
      document.createTextNode(` ${spMode === "low" ? "accepted" : "rejected"} papers with an average ${lim} in ${where(G())}`));
    const head = el("tr", null, el("th", { text: "#" }), el("th", { class: "l", text: "Title" }), showArea ? el("th", { class: "l", text: "Area" }) : null,
      el("th", { text: `${baseShort()} ratings` }), el("th", { text: "Final ratings" }), el("th", { text: "Avg" }), el("th", { class: "l", text: "Decision" }));
    const body = el("tbody");
    const ratingCell = (rs) => {
      const td = el("td", { class: "ratings" }, ...rs.map((r) => el("span", { class: "chip r" + r, text: String(r) })));
      td.setAttribute("aria-label", "Ratings " + rs.join(", "));
      return td;
    };
    spRows.slice(0, spShown).forEach((p, i) => {
      const a = el("a", { href: forumUrl(p.id), target: "_blank", rel: "noopener", text: p.t });
      const same = p.r0 && p.r0.join("") === p.r.join("");
      const before = !p.r0 ? el("td", { class: "muted", text: "–" }) : same ? el("td", { class: "muted", text: "no change" }) : ratingCell(p.r0);
      body.append(el("tr", null, el("td", { class: "rank", text: String(i + 1) }), el("td", { class: "title" }, a, el("span", { class: "num", text: "#" + p.n })),
        showArea ? el("td", { class: "area", text: SP.areas[p.a] }) : null, before, ratingCell(p.r), el("td", { text: p.avg.toFixed(2) }),
        el("td", { class: "l" }, decisionBadge(p))));
    });
    document.getElementById("sp-table").replaceChildren(el("thead", null, head), body);
    const more = document.getElementById("sp-more"), left = spRows.length - spShown;
    more.hidden = left <= 0;
    more.textContent = `Show ${Math.min(SP_PAGE, left)} more (${fmtInt(left)} remaining)`;
  }
  function initSurprises() {
    const section = document.getElementById("surprises");
    let started = false;
    whenNear(section, () => {
      if (started) return;
      started = true;
      fetch("data/decision_papers.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
        SP = d;
        const lo = document.getElementById("sp-low"), hi = document.getElementById("sp-high");
        lo.textContent = `Accepted, average ≤ ${SP.low_accept_max.toFixed(2)}`;
        hi.textContent = `Rejected, average ≥ ${SP.high_reject_min.toFixed(2)}`;
        const setMode = (m) => { spMode = m; lo.classList.toggle("on", m === "low"); hi.classList.toggle("on", m === "high"); renderSurprises(true); };
        lo.addEventListener("click", () => setMode("low"));
        hi.addEventListener("click", () => setMode("high"));
        document.getElementById("sp-q").addEventListener("input", () => renderSurprises(true));
        document.getElementById("sp-more").addEventListener("click", () => { spShown += SP_PAGE; renderSurprises(false); });
        document.getElementById("sp-csv").addEventListener("click", () => {
          const rows = spRows.map((p) => [p.n, p.t, SP.areas[p.a], p.r0 ? p.r0.join(" ") : "", p.r.join(" "), p.avg.toFixed(2), decisionText(p), forumUrl(p.id)]);
          downloadCsv(`iclr2027_${spMode === "low" ? "accepted_low_avg" : "rejected_high_avg"}${isAll() ? "" : "_" + slug(G().name)}.csv`,
            ["submission_number", "title", "primary_area", "ratings_" + slug(baseShort()), "final_ratings", "average", "decision", "openreview_url"], rows);
        });
        renderSurprises(true);
      }).catch(() => { document.getElementById("sp-count").textContent = "The paper list is not available for this snapshot."; });
    });
  }

  // ---------- Main ----------
  function drawResponsive() {
    draws.forEach((d) => d());
    labelSegments();
  }
  function renderAreaDependent() {
    draws = [];
    renderTiles();
    renderFunnel();
    renderByScore();
    renderAvgTable();
    renderAreaBars();
    renderHeat();
    renderComposition();
    renderFactors();
    renderRebuttal();
    renderTiers();
    renderSurprises(true);
    drawResponsive();
  }
  async function main() {
    try {
      const r = await fetch("data/decisions.json", { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status);
      D = await r.json();
    } catch (e) {
      document.getElementById("asof").textContent = "unavailable";
      document.getElementById("tiles").append(el("p", { class: "error", text: "Decisions are not available yet (data/decisions.json is missing)." }));
      return;
    }
    document.getElementById("asof").textContent = D.as_of_et;
    document.getElementById("footer-asof").textContent = `Last updated ${D.as_of_et}.`;
    document.getElementById("n-cond").textContent = fmtInt(ALL().counts.conditional);
    if (D.baseline_as_of_et) document.getElementById("n-base").textContent = D.baseline_as_of_et;
    if (D.has_tiers) document.getElementById("note-tiers").replaceChildren(el("b", { text: "Oral and spotlight." }),
      document.createTextNode(" Read from each accepted paper's decision or venue on OpenReview. Accepted papers without a listed tier are shown as “No tier listed”."));
    renderAreaControls();
    renderAreaDependent();
    initSurprises();
    let t;
    window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(drawResponsive, 120); });
  }
  main();
})();
