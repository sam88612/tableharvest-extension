import { scanActivePage, highlightTargetElement } from "./extractor.js";
import { toCSV, toTSV, toJSON, toExcelXml, downloadTextFile } from "./exporters.js";

class TableHarvestPopup {
  constructor() {
    this.selectEl = document.getElementById("datasetSelect");
    this.searchEl = document.getElementById("searchInput");
    this.chkClean = document.getElementById("chkClean");
    this.chkUrls = document.getElementById("chkUrls");
    this.summaryEl = document.getElementById("summaryText");
    this.emptyEl = document.getElementById("emptyState");
    this.tableEl = document.getElementById("previewTable");
    this.toastEl = document.getElementById("toast");

    this.activeTabId = null;
    this.pageTitle = "webpage";
    this.datasets = [];
    this.selectedIndex = 0;
    this.disabledCols = new Set();
    this.toastTimer = null;

    this._bindEvents();
    this.scan();
  }

  _bindEvents() {
    document.getElementById("btnRescan").addEventListener("click", () => this.scan());
    this.chkUrls.addEventListener("change", () => this.scan());
    this.chkClean.addEventListener("change", () => this.renderPreview());
    this.searchEl.addEventListener("input", () => this.renderPreview());

    this.selectEl.addEventListener("change", () => {
      this.selectedIndex = Number(this.selectEl.value);
      this.disabledCols.clear();
      this.renderPreview();
      this.highlightSelected();
    });

    document.getElementById("btnHighlight").addEventListener("click", () => this.highlightSelected());
    document.getElementById("btnCopyTsv").addEventListener("click", () => this.exportCopy());
    document.getElementById("btnExportXls").addEventListener("click", () => this.exportFile("xls"));
    document.getElementById("btnExportCsv").addEventListener("click", () => this.exportFile("csv"));
    document.getElementById("btnExportJson").addEventListener("click", () => this.exportFile("json"));
  }

  _showToast(msg) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove("hidden");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastEl.classList.add("hidden"), 2000);
  }

  async scan() {
    this.summaryEl.textContent = "Scanning active tab...";
    this.tableEl.classList.add("hidden");
    this.emptyEl.classList.remove("hidden");
    this.emptyEl.textContent = "Scanning webpage for tables & structured lists...";

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id || !tab.url || /^(chrome|edge|about|chrome-extension):/i.test(tab.url)) {
        this.emptyEl.textContent = "Open any regular webpage (e.g. Wikipedia, Amazon, finance table, directory) and click TableHarvest!";
        this.summaryEl.textContent = "Restricted browser page";
        this.datasets = [];
        this.selectEl.innerHTML = "";
        return;
      }

      this.activeTabId = tab.id;
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: scanActivePage,
        args: [this.chkUrls.checked],
      });

      const payload = results?.[0]?.result;
      this.pageTitle = (payload?.pageTitle || "tableharvest").replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40) || "export";
      this.datasets = payload?.datasets || [];
      this.selectedIndex = 0;
      this.disabledCols.clear();

      this.selectEl.innerHTML = "";
      if (this.datasets.length === 0) {
        this.emptyEl.textContent = "No tables, repeating lists, or links detected on this page.";
        this.summaryEl.textContent = "0 datasets found";
        return;
      }

      this.datasets.forEach((ds, idx) => {
        const opt = document.createElement("option");
        opt.value = String(idx);
        opt.textContent = ds.label;
        this.selectEl.appendChild(opt);
      });

      this.renderPreview();
      this.highlightSelected();
    } catch (err) {
      this.emptyEl.textContent = "Could not access this tab. Try reloading the webpage and clicking TableHarvest again.";
      this.summaryEl.textContent = "Access unavailable";
    }
  }

  async highlightSelected() {
    const ds = this.datasets[this.selectedIndex];
    if (!ds || !this.activeTabId) return;
    try {
      await chrome.scripting.executeScript({
        target: { tabId: this.activeTabId },
        func: highlightTargetElement,
        args: [ds.id],
      });
    } catch (_) {}
  }

  _getFilteredData() {
    const ds = this.datasets[this.selectedIndex];
    if (!ds) return { headers: [], rows: [], rawHeaders: [], rawRows: [] };

    const q = this.searchEl.value.trim().toLowerCase();
    const clean = this.chkClean.checked;

    const rawRows = ds.rows.filter((row) => {
      if (clean && !row.some((c) => String(c || "").trim().length > 0)) return false;
      if (q && !row.some((c) => String(c || "").toLowerCase().includes(q))) return false;
      return true;
    });

    const activeIndices = ds.headers
      .map((_, i) => i)
      .filter((i) => !this.disabledCols.has(i));

    const headers = activeIndices.map((i) => ds.headers[i]);
    const rows = rawRows.map((row) => activeIndices.map((i) => row[i] ?? ""));

    return { headers, rows, rawHeaders: ds.headers, rawRows };
  }

  renderPreview() {
    const { headers, rows, rawHeaders, rawRows } = this._getFilteredData();
    if (rawHeaders.length === 0) {
      this.tableEl.classList.add("hidden");
      this.emptyEl.classList.remove("hidden");
      return;
    }

    this.emptyEl.classList.add("hidden");
    this.tableEl.classList.remove("hidden");
    this.summaryEl.textContent = `${rows.length} rows × ${headers.length} active columns`;

    const thead = document.createElement("thead");
    const hr = document.createElement("tr");
    rawHeaders.forEach((h, colIdx) => {
      const th = document.createElement("th");
      th.textContent = h;
      th.title = "Click to include/exclude this column";
      if (this.disabledCols.has(colIdx)) th.classList.add("col-off");
      th.addEventListener("click", () => {
        if (this.disabledCols.has(colIdx)) {
          this.disabledCols.delete(colIdx);
        } else if (rawHeaders.length - this.disabledCols.size > 1) {
          this.disabledCols.add(colIdx);
        }
        this.renderPreview();
      });
      hr.appendChild(th);
    });
    thead.appendChild(hr);

    const tbody = document.createElement("tbody");
    const previewSlice = rawRows.slice(0, 60);
    for (const row of previewSlice) {
      const tr = document.createElement("tr");
      rawHeaders.forEach((_, colIdx) => {
        const td = document.createElement("td");
        td.textContent = row[colIdx] ?? "";
        td.title = row[colIdx] ?? "";
        if (this.disabledCols.has(colIdx)) td.classList.add("col-off");
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    }

    this.tableEl.innerHTML = "";
    this.tableEl.appendChild(thead);
    this.tableEl.appendChild(tbody);
  }

  async exportCopy() {
    const { headers, rows } = this._getFilteredData();
    if (rows.length === 0) return;
    const tsv = toTSV(headers, rows);
    try {
      await navigator.clipboard.writeText(tsv);
      this._showToast(`Copied ${rows.length} rows — paste directly into Excel or Google Sheets!`);
    } catch (_) {
      this._showToast("Clipboard blocked — use Download Excel or CSV.");
    }
  }

  exportFile(format) {
    const { headers, rows } = this._getFilteredData();
    if (rows.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const base = `${this.pageTitle}_${stamp}`;

    if (format === "xls") {
      downloadTextFile(toExcelXml(headers, rows, this.pageTitle), `${base}.xls`, "application/vnd.ms-excel;charset=utf-8");
      this._showToast(`Downloaded ${base}.xls (${rows.length} rows)!`);
    } else if (format === "csv") {
      downloadTextFile(toCSV(headers, rows), `${base}.csv`, "text/csv;charset=utf-8");
      this._showToast(`Downloaded ${base}.csv (${rows.length} rows)!`);
    } else if (format === "json") {
      downloadTextFile(toJSON(headers, rows), `${base}.json`, "application/json;charset=utf-8");
      this._showToast(`Downloaded ${base}.json (${rows.length} rows)!`);
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  new TableHarvestPopup();
});
