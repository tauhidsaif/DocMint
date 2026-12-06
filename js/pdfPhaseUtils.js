import {resultToolActions} from "./main.js";
// Shared page selection and file-result utilities for Phase 2.
export function parsePageList(value, total, allowBlank = false) {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error("The PDF has no readable pages.");
  const text = String(value).trim();
  if (!text) {
    if (!allowBlank) throw new Error("Enter at least one page or range.");
    return Array.from({length:total}, (_, i) => i);
  }
  const selected = new Set();
  for (const token of text.split(",")) {
    const match = token.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw new Error("Use page numbers or ranges, for example 1, 3-5.");
    const first = Number(match[1]), last = Number(match[2] || match[1]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first || last > total)
      throw new Error("Choose valid pages between 1 and " + total + ".");
    for (let page = first; page <= last; page++) selected.add(page - 1);
  }
  return Array.from(selected);
}
export function splitGroups(mode, value, chunk, total) {
  if (!Number.isSafeInteger(total) || total < 1) throw new Error("The PDF has no readable pages.");
  if (mode === "extract") return [parsePageList(value,total,true)];
  if (mode === "ranges") {
    const segments = String(value).split(";");
    if (segments.length > 500) throw new Error("Limit one batch to 500 output PDFs.");
    return segments.map(segment => parsePageList(segment,total));
  }
  if (mode !== "each" && mode !== "chunks") throw new Error("Choose a valid split method.");
  const size = mode === "each" ? 1 : Number(chunk);
  if (!Number.isSafeInteger(size) || size < 1) throw new Error("Enter a whole number of pages greater than zero.");
  if (Math.ceil(total/size) > 500) throw new Error("Limit one batch to 500 output PDFs. Increase pages per PDF.");
  const groups = [];
  for (let first=0;first<total;first+=size) groups.push(Array.from({length:Math.min(size,total-first)},(_,i)=>first+i));
  return groups;
}
export function targetBytes(value, unit) {
  const amount = Number(value);
  const bytes = Math.floor(amount * (unit === "mb" ? 1048576 : 1024));
  if (!String(value).trim() || !Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(bytes) || bytes < 1) throw new Error("Enter a positive, valid maximum file size.");
  return bytes;
}
export function formatSize(bytes) {
  return bytes >= 1048576 ? (bytes/1048576).toFixed(2)+" MB" : (bytes/1024).toFixed(1)+" KB";
}
export function safeStem(name) {
  return String(name).replace(/\.pdf$/i,"").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,120) || "document";
}
export function isPdf(file) { return !!file && (file.type === "application/pdf" || /\.pdf$/i.test(file.name)); }
export function makeDownload(host, name, blob, detail, urls) {
  const url = URL.createObjectURL(blob); urls.add(url);
  const row = document.createElement("div"); row.className = "dm-result-row";
  const info = document.createElement("div");
  const title = document.createElement("strong"); title.textContent = name;
  const meta = document.createElement("p"); meta.className = "dm-muted"; meta.textContent = detail;
  const anchor = document.createElement("a"); anchor.className = "dm-primary"; anchor.href = url; anchor.download = name; anchor.textContent = "Download";
  info.append(title,meta,resultToolActions(blob,name)); row.append(info,anchor); host.append(row);
}
export function clearDownloads(host, urls) {
  for (const url of urls) URL.revokeObjectURL(url);
  urls.clear(); host.replaceChildren();
}
export function cancelled() { return new DOMException("Cancelled", "AbortError"); }
export function checkCancel(state) { if (state.cancel) throw cancelled(); }
export function pdfBlob(bytes) { return new Blob([bytes], {type:"application/pdf"}); }
