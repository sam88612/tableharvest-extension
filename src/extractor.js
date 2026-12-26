// On-demand DOM extraction functions injected via chrome.scripting.executeScript.
// Runs 100% locally in the active tab only when the user clicks the extension icon.

export function scanActivePage(includeUrls = false) {
  const cleanText = (el) => {
    if (!el) return "";
    const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (includeUrls) {
      const link = el.querySelector?.("a[href]");
      if (link && link.href && !link.href.startsWith("javascript:")) {
        return txt ? `${txt} (${link.href})` : link.href;
      }
    }
    return txt;
  };

  const isVisible = (el) => {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 10 && rect.height > 10;
  };

  // Clear old highlights & tag discovered containers
  document.querySelectorAll("[data-th-id]").forEach((el) => el.removeAttribute("data-th-id"));
  const oldBox = document.getElementById("__th_highlight_overlay");
  if (oldBox) oldBox.remove();

  const datasets = [];
  let idCounter = 1;

  // 1) Scan semantic HTML <table> elements
  const tables = Array.from(document.querySelectorAll("table"));
  tables.forEach((tbl) => {
    if (!isVisible(tbl)) return;
    const rawRows = Array.from(tbl.querySelectorAll("tr")).filter((tr) => tr.closest("table") === tbl);
    if (rawRows.length < 2) return;

    const matrix = [];
    let maxCols = 0;

    rawRows.forEach((tr) => {
      const cells = Array.from(tr.children).filter((c) => c.tagName === "TD" || c.tagName === "TH");
      if (cells.length === 0) return;
      const rowData = [];
      cells.forEach((cell) => {
        const val = cleanText(cell);
        const span = Math.min(12, Math.max(1, parseInt(cell.getAttribute("colspan") || "1", 10)));
        rowData.push(val);
        for (let k = 1; k < span; k++) rowData.push("");
      });
      if (rowData.some((v) => v.length > 0)) {
        maxCols = Math.max(maxCols, rowData.length);
        matrix.push({ isHeader: cells.every((c) => c.tagName === "TH"), values: rowData });
      }
    });

    if (matrix.length < 2 || maxCols < 1) return;

    const padRow = (arr) => {
      const out = arr.slice(0, maxCols);
      while (out.length < maxCols) out.push("");
      return out;
    };

    let headers;
    let bodyRows;
    if (matrix[0].isHeader || tbl.querySelector("thead")) {
      headers = padRow(matrix[0].values).map((v, i) => v || `Column ${i + 1}`);
      bodyRows = matrix.slice(1).map((r) => padRow(r.values));
    } else {
      headers = padRow(matrix[0].values).map((v, i) => v || `Column ${i + 1}`);
      bodyRows = matrix.slice(1).map((r) => padRow(r.values));
    }

    const thId = `th-${idCounter++}`;
    tbl.setAttribute("data-th-id", thId);
    datasets.push({
      id: thId,
      kind: "table",
      label: `Table ${datasets.filter((d) => d.kind === "table").length + 1} (${bodyRows.length} rows × ${headers.length} cols)`,
      score: bodyRows.length * headers.length * 2,
      headers,
      rows: bodyRows,
    });
  });

  // 2) Smart Repeating Card / List Detector (e-commerce grids, directories, search results)
  const candidates = Array.from(document.querySelectorAll("ul, ol, section, main, div"));
  const seenListNodes = new Set();

  for (const parent of candidates) {
    if (parent.closest("table") || !isVisible(parent)) continue;
    const kids = Array.from(parent.children).filter(
      (c) =>
        isVisible(c) &&
        !["SCRIPT", "STYLE", "NAV", "HEADER", "FOOTER", "SVG"].includes(c.tagName) &&
        (c.innerText || "").trim().length >= 8
    );
    if (kids.length < 4 || kids.length > 300) continue;

    // Group children by tag + primary class signature
    const sigMap = new Map();
    for (const k of kids) {
      const cls = typeof k.className === "string"
        ? k.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
      const sig = `${k.tagName}.${cls}`;
      if (!sigMap.has(sig)) sigMap.set(sig, []);
      sigMap.get(sig).push(k);
    }

    let bestGroup = [];
    for (const grp of sigMap.values()) {
      if (grp.length > bestGroup.length) bestGroup = grp;
    }
    if (bestGroup.length < 4) continue;
    if (bestGroup.some((el) => seenListNodes.has(el))) continue;

    // Extract structured text fields per card
    const extractedRows = bestGroup.map((card) => {
      const fields = [];
      const textParts = (card.innerText || "")
        .split(/\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.length < 240);
      fields.push(...textParts.slice(0, 8));
      const link = card.querySelector("a[href]");
      if (link && link.href && link.href.startsWith("http")) {
        fields.push(link.href);
      }
      return fields;
    });

    const maxCols = Math.max(...extractedRows.map((r) => r.length));
    if (maxCols < 2) continue;

    bestGroup.forEach((el) => seenListNodes.add(el));
    const headers = Array.from({ length: maxCols }, (_, i) =>
      i === maxCols - 1 && extractedRows.some((r) => String(r[i] || "").startsWith("http"))
        ? "Link"
        : `Field ${i + 1}`
    );
    const rows = extractedRows.map((r) => {
      const out = r.slice(0, maxCols);
      while (out.length < maxCols) out.push("");
      return out;
    });

    const thId = `th-${idCounter++}`;
    parent.setAttribute("data-th-id", thId);
    datasets.push({
      id: thId,
      kind: "list",
      label: `Smart List ${datasets.filter((d) => d.kind === "list").length + 1} (${rows.length} items × ${headers.length} fields)`,
      score: rows.length * headers.length,
      headers,
      rows,
    });
  }

  // Sort best tables/lists first & cap list count
  datasets.sort((a, b) => b.score - a.score);
  const topDatasets = datasets.slice(0, 18);

  // 3) Bonus B2B Contact & Email Extractor
  const bodyText = document.body?.innerText || "";
  const emailMatches = new Set(
    (bodyText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).map((e) => e.toLowerCase())
  );
  document.querySelectorAll('a[href^="mailto:"]').forEach((a) => {
    const addr = a.getAttribute("href").replace(/^mailto:/i, "").split("?")[0].trim().toLowerCase();
    if (addr) emailMatches.add(addr);
  });

  if (emailMatches.size > 0) {
    topDatasets.push({
      id: "th-emails",
      kind: "emails",
      label: `Page Emails (${emailMatches.size} found)`,
      score: 1,
      headers: ["Email", "Source Page"],
      rows: Array.from(emailMatches).map((email) => [email, window.location.href]),
    });
  }

  // 4) All Page Links fallback (useful for SEO / outreach / research)
  const linkRows = [];
  const seenUrls = new Set();
  document.querySelectorAll("a[href]").forEach((a) => {
    const href = a.href;
    if (!href || !href.startsWith("http") || seenUrls.has(href)) return;
    seenUrls.add(href);
    const label = (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 120);
    linkRows.push([label || "(no text)", href]);
  });
  if (linkRows.length > 0) {
    topDatasets.push({
      id: "th-links",
      kind: "links",
      label: `All Page Links (${linkRows.length} links)`,
      score: 0,
      headers: ["Anchor Text", "URL"],
      rows: linkRows.slice(0, 500),
    });
  }

  return {
    pageTitle: document.title || "webpage",
    pageUrl: window.location.href,
    datasets: topDatasets,
  };
}

export function highlightTargetElement(thId) {
  const prev = document.getElementById("__th_highlight_overlay");
  if (prev) prev.remove();
  if (!thId || thId === "th-emails" || thId === "th-links") return;

  const target = document.querySelector(`[data-th-id="${thId}"]`);
  if (!target) return;

  target.scrollIntoView({ behavior: "smooth", block: "center" });
  const rect = target.getBoundingClientRect();
  const box = document.createElement("div");
  box.id = "__th_highlight_overlay";
  Object.assign(box.style, {
    position: "fixed",
    left: `${Math.max(0, rect.left - 3)}px`,
    top: `${Math.max(0, rect.top - 3)}px`,
    width: `${Math.min(window.innerWidth, rect.width + 6)}px`,
    height: `${Math.min(window.innerHeight, rect.height + 6)}px`,
    border: "3px solid #14b8a6",
    background: "rgba(20, 184, 166, 0.12)",
    borderRadius: "8px",
    zIndex: "2147483647",
    pointerEvents: "none",
    boxSizing: "border-box",
    transition: "opacity 0.4s ease",
  });
  document.body.appendChild(box);
  setTimeout(() => {
    box.style.opacity = "0";
    setTimeout(() => box.remove(), 450);
  }, 1800);
}
