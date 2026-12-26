// Pure client-side exporters for Excel (.xls SpreadsheetML), UTF-8 BOM CSV, TSV (Google Sheets), and JSON.

function escapeCsvCell(val) {
  const str = String(val ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isPureNumber(str) {
  if (typeof str !== "string") return typeof str === "number" && Number.isFinite(str);
  const cleaned = str.trim();
  if (!cleaned || cleaned.length > 15) return false;
  // Avoid converting IDs with leading zeros like "00123"
  if (/^0\d/.test(cleaned)) return false;
  return /^-?\d+(\.\d+)?$/.test(cleaned);
}

export function toCSV(headers, rows) {
  const lines = [];
  if (headers.length > 0) {
    lines.push(headers.map(escapeCsvCell).join(","));
  }
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  // Prepend UTF-8 BOM so Microsoft Excel renders Chinese/Japanese/accented characters cleanly
  return "\uFEFF" + lines.join("\r\n");
}

export function toTSV(headers, rows) {
  const sanitize = (v) => String(v ?? "").replace(/[\t\r\n]+/g, " ").trim();
  const lines = [];
  if (headers.length > 0) {
    lines.push(headers.map(sanitize).join("\t"));
  }
  for (const row of rows) {
    lines.push(row.map(sanitize).join("\t"));
  }
  return lines.join("\n");
}

export function toJSON(headers, rows) {
  const keys = headers.map((h, i) => (h && h.trim() ? h.trim() : `Column_${i + 1}`));
  const records = rows.map((row) => {
    const obj = {};
    keys.forEach((k, i) => {
      obj[k] = row[i] ?? "";
    });
    return obj;
  });
  return JSON.stringify(records, null, 2);
}

export function toExcelXml(headers, rows, sheetName = "TableHarvest") {
  const safeSheet = escapeXml(sheetName.replace(/[\\/?*[\]:]/g, "").slice(0, 31) || "Sheet1");
  const buildRow = (cells, isHeader = false) => {
    const xmlCells = cells
      .map((val) => {
        const s = String(val ?? "");
        const isNum = !isHeader && isPureNumber(s);
        const type = isNum ? "Number" : "String";
        const style = isHeader ? ' ss:StyleID="hdr"' : "";
        return `<Cell${style}><Data ss:Type="${type}">${escapeXml(s)}</Data></Cell>`;
      })
      .join("");
    return `<Row>${xmlCells}</Row>`;
  };

  const allRows = [];
  if (headers.length > 0) allRows.push(buildRow(headers, true));
  for (const row of rows) allRows.push(buildRow(row, false));

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="hdr">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F766E" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="${safeSheet}">
  <Table>
   ${allRows.join("\n   ")}
  </Table>
 </Worksheet>
</Workbook>`;
}

export function downloadTextFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
