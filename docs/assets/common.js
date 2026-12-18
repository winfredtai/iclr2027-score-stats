/* Shared helpers for index.html (app.js) and accept.html (accept.js). Exposes window.Site. */
(function () {
  "use strict";

  const SVGNS = "http://www.w3.org/2000/svg";
  const fmtInt = (n) => (n == null ? "–" : n.toLocaleString("en-US"));
  const pct = (x, d = 1) => (x == null || isNaN(x) ? "–" : (x * 100).toFixed(d) + "%");
  const pctSmart = (x) => (x == null || isNaN(x) ? "–" : x >= 0.1 ? (x * 100).toFixed(0) + "%" : (x * 100).toFixed(1) + "%");
  const f2 = (x) => (x == null ? "–" : x.toFixed(2));
  const forumUrl = (id) => "https://openreview.net/forum?id=" + encodeURIComponent(id);

  // ---------- DOM helpers ----------
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k === "style") e.setAttribute("style", v);
      else e.setAttribute(k, v);
    }
    for (const k of kids) if (k != null) e.append(k);
    return e;
  }
  function svg(tag, attrs) {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }
  function svgText(x, y, str, attrs) {
    const t = svg("text", Object.assign({ x, y }, attrs || {}));
    t.textContent = str;
    return t;
  }
  // Column with 4px rounded top, square bottom.
  function colPath(x, y, w, h) {
    const r = Math.min(4, w / 2, h);
    if (h <= 0) return "";
    return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
  }

  // ---------- Tooltip ----------
  const tip = document.getElementById("tooltip");
  function showTip(evt, lines) {
    tip.replaceChildren();
    lines.forEach(([cls, s]) => tip.append(el("div", { class: cls, text: s })));
    tip.style.display = "block";
    moveTip(evt);
  }
  function moveTip(evt) {
    const pad = 14, r = tip.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }
  function hideTip() { tip.style.display = "none"; }
  function attachTip(node, linesFn, activeNode) {
    node.addEventListener("pointerenter", (e) => { showTip(e, linesFn()); if (activeNode) activeNode.classList.add("active"); });
    node.addEventListener("pointermove", moveTip);
    node.addEventListener("pointerleave", () => { hideTip(); if (activeNode) activeNode.classList.remove("active"); });
  }

  // ---------- Misc ----------
  function downloadCsv(filename, header, rows) {
    const esc = (v) => { const t = String(v == null ? "" : v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const lines = [header.join(",")].concat(rows.map((r) => r.map(esc).join(",")));
    const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

  // Run load() once the section is close to the viewport (or right away when linked to).
  function whenNear(section, load) {
    if ("IntersectionObserver" in window && location.hash !== "#" + section.id) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "800px" });
      io.observe(section);
    } else {
      load();
    }
  }

  // Decision label for a paper record ({d, c, tier}); null when there is no decision.
  function decisionText(p) {
    if (p.d == null) return null;
    if (!p.d) return "Reject";
    const tier = p.tier ? p.tier[0].toUpperCase() + p.tier.slice(1) : null;
    if (p.c) return tier ? `Conditional accept (${tier})` : "Conditional accept";
    return tier ? `Accept (${tier})` : "Accept";
  }
  function decisionBadge(p) {
    const t = decisionText(p);
    if (!t) return el("span", { class: "muted", text: "–" });
    return el("span", { class: "dec " + (p.d ? "acc" : "rej"), text: t });
  }

  window.Site = { el, svg, svgText, colPath, showTip, moveTip, hideTip, attachTip, fmtInt, pct, pctSmart, f2, forumUrl, downloadCsv, slug, whenNear, decisionText, decisionBadge };
})();
