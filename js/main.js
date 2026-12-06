console.log("DocMint main loaded");

// ---------- Routing between tools ----------
const buttons = Array.from(document.querySelectorAll(".tool-btn"));
const sections = Array.from(document.querySelectorAll(".tool"));
const content = document.getElementById("content");

const home = document.getElementById("home-section");
const workspace = document.getElementById("docmint-workspace");
const sidebar = document.getElementById("docmint-sidebar");
const sidebarButton = document.getElementById("mobile-show-tools");
const narrow = window.matchMedia("(max-width: 767px)");
const validTools = new Set(sections.map(section => section.id));
let activeTool = "";
function setSidebar(open) {
  workspace?.classList.toggle("dm-sidebar-closed", !open);
  sidebarButton?.setAttribute("aria-expanded", String(open));
  sidebar?.toggleAttribute("inert", !open);
}
setSidebar(!narrow.matches);
narrow.addEventListener("change", event => setSidebar(!event.matches));
sidebarButton?.addEventListener("click", () => {
  const open = workspace?.classList.contains("dm-sidebar-closed");
  setSidebar(Boolean(open));
  if (open && narrow.matches) sidebar?.scrollIntoView({ block: "nearest", behavior: "instant" });
});
function renderRoute(id, navigate = false) {
  activeTool = validTools.has(id) ? id : "";
  sections.forEach(section => section.classList.toggle("hidden", section.id !== activeTool));
  home?.classList.toggle("hidden", Boolean(activeTool));
  content?.classList.toggle("dm-tool-active", Boolean(activeTool));
  buttons.forEach(button => {
    if (button.dataset.target === activeTool) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (navigate) {
    if (narrow.matches) setSidebar(false);
    window.scrollTo({ top: 0, behavior: "instant" });
    content?.focus({ preventScroll: true });
  }
}
function showTool(id) {
  if (!validTools.has(id)) return;
  if (location.hash !== "#" + id) history.pushState(null, "", "#" + id);
  renderRoute(id, true);
}
function goHome() {
  if (location.hash) history.pushState(null, "", location.pathname + location.search);
  renderRoute("", true);
}
function syncRoute() { renderRoute(location.hash.slice(1)); }
window.addEventListener("popstate", syncRoute);
window.addEventListener("hashchange", syncRoute);
syncRoute();
const homeLink = document.getElementById("go-home-container");
homeLink?.setAttribute("role", "button");
homeLink?.setAttribute("tabindex", "0");
homeLink?.addEventListener("click", goHome);
homeLink?.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); goHome(); }
});
document.getElementById("go-home-logo")?.addEventListener("click", goHome);
buttons.forEach(button => button.addEventListener("click", () => showTool(button.dataset.target)));
document.querySelectorAll("[data-quick-target]").forEach(card =>
  card.addEventListener("click", () => showTool(card.dataset.quickTarget)));
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault(); setSidebar(true); document.getElementById("search")?.focus();
  }
});
document.addEventListener("paste", event => {
  if (event.target.closest?.("input:not([type=file]), textarea, [contenteditable=true]")) return;
  const files = Array.from(event.clipboardData?.files || []);
  const images = files.filter(file => file.type.startsWith("image/"));
  if (!images.length) {
    for (const item of Array.from(event.clipboardData?.items || [])) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile(); if (file) images.push(file);
      }
    }
  }
  if (!images.length) return;
  if (activeTool === "tool-id-card-print") {
    event.preventDefault();
    document.dispatchEvent(new CustomEvent("docmint:id-paste",{detail:{files:images}}));
    return;
  }
  if (!activeTool) showTool("tool-images-to-pdf");
  const input = document.getElementById(activeTool)?.querySelector('input[type="file"][accept*="image/*"]');
  if (!input || input.disabled) return;
  event.preventDefault();
  assignFiles(input, images);
});
// Remember only non-sensitive tool settings, never filenames or documents.
const settingsIds = ["img-page", "img-fitmode", "desired-size", "desired-unit", "compress-width", "compress-height", "compress-unit-width", "compress-unit-height", "compress-target", "compress-target-unit", "ocr-lang", "ocr-mode"];
for (const id of settingsIds) {
  const input = document.getElementById(id);
  if (!input) continue;
  try {
    const saved = localStorage.getItem("docmint.setting." + id);
    if (saved !== null && (input.tagName !== "SELECT" || Array.from(input.options).some(option => option.value === saved))) input.value = saved;
  } catch {}
  input.addEventListener("change", () => {
    try { localStorage.setItem("docmint.setting." + id, input.value); } catch {}
  });
}
document.querySelectorAll("[data-preset-for]").forEach(group => {
  const label = document.createElement("span");
  label.textContent = "Quick size:";
  group.append(label);
  for (const kb of [20, 50, 100, 200, 500, 1024]) {
    const button = document.createElement("button");
    button.type = "button"; button.textContent = kb === 1024 ? "1 MB" : kb + " KB";
    button.addEventListener("click", () => {
      if (group.closest(".tool")?.querySelector('input[type="file"]')?.disabled) return;
      const target = document.getElementById(group.dataset.presetFor);
      const unit = document.getElementById(group.dataset.unit);
      const mode = document.getElementById(group.dataset.mode);
      if (!target || !unit) return;
      if (mode) { mode.checked = true; mode.dispatchEvent(new Event("change", { bubbles: true })); }
      target.value = kb === 1024 ? "1" : String(kb);
      unit.value = group.dataset.unit === "desired-unit" ? (kb === 1024 ? "MB" : "KB") : (kb === 1024 ? "mb" : "kb");
      for (const element of [target, unit]) element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    group.append(button);
  }
});

// ---------- Ordered favourites and sidebar search ----------
const search = document.getElementById("search");
const toolList = document.getElementById("toolList");
const originalToolOrder = buttons.map(button => button.dataset.target);
const favouriteKey = "docmint.favouriteTools.v1";
function sanitizeFavourites(value, order) {
  return Array.isArray(value) ? [...new Set(value.filter(id => order.includes(id)))] : [];
}
function orderedToolIds(order, favourites) {
  return [...favourites, ...order.filter(id => !favourites.includes(id))];
}
function toggleFavouriteId(favourites, id) {
  return favourites.includes(id) ? favourites.filter(value => value !== id) : [...favourites, id];
}
let favourites = [];
try { favourites = sanitizeFavourites(JSON.parse(localStorage.getItem(favouriteKey)), originalToolOrder); } catch {}
const toolRows = new Map();
const emptyState = document.createElement("p");
emptyState.id = "tool-search-empty";
emptyState.className = "hidden px-3 py-4 text-center text-sm text-gray-500";
emptyState.textContent = "No tools match your search.";
const favouriteDivider = document.createElement("div");
favouriteDivider.className = "dm-favourite-divider hidden";
favouriteDivider.setAttribute("aria-hidden","true");
favouriteDivider.textContent = "All other tools";
function filterTools() {
  const query = (search?.value || "").trim().toLowerCase();
  let visible = 0, visibleFavourites = 0, visibleOthers = 0;
  for (const [id, item] of toolRows) {
    const matches = (item.button.textContent + " " + (item.button.dataset.keywords || "")).toLowerCase().includes(query);
    item.row.classList.toggle("hidden", !matches);
    if (matches) { visible++; if (favourites.includes(id)) visibleFavourites++; else visibleOthers++; }
  }
  emptyState.classList.toggle("hidden", visible > 0);
  favouriteDivider.classList.toggle("hidden", !(visibleFavourites && visibleOthers));
}
// FLIP: capture the visible positions, reorder the real DOM, then animate only
// translations. Repeated clicks start from the current visual position.
const favouriteMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const rowAnimations = new Map();
function favouritePositions() {
  const positions = new Map();
  for (const [id, item] of toolRows) {
    if (item.row.getClientRects().length) {
      const rect = item.row.getBoundingClientRect();
      positions.set(id, {x:rect.left,y:rect.top});
    }
  }
  return positions;
}
function cancelFavouriteAnimations() {
  for (const animation of rowAnimations.values()) animation.cancel();
  rowAnimations.clear();
}
function animateFavouriteOrder(before, focusId) {
  if (!before || favouriteMotion.matches) return;
  // Read all final positions before starting animations to avoid layout thrashing.
  const after = favouritePositions();
  for (const [id, old] of before) {
    const next = after.get(id), item = toolRows.get(id);
    if (!next || !item || typeof item.row.animate !== "function") continue;
    const dx = old.x-next.x, dy = old.y-next.y;
    if (Math.abs(dx)+Math.abs(dy)<1) continue;
    const moving = id===focusId;
    const animation = item.row.animate(
      [{transform:"translate3d("+dx+"px,"+dy+"px,0)",zIndex:moving?3:1},
       {transform:"translate3d(0,0,0)",zIndex:moving?3:1}],
      {duration:moving?340:280,easing:"cubic-bezier(.22,.78,.25,1)",fill:"none"}
    );
    rowAnimations.set(id,animation);
    const done = () => { if(rowAnimations.get(id)===animation)rowAnimations.delete(id); };
    animation.addEventListener("finish",done,{once:true});
    animation.addEventListener("cancel",done,{once:true});
  }
}
function renderFavourites(focusId) {
  if (!toolList) return;
  const before = focusId && !favouriteMotion.matches ? favouritePositions() : null;
  cancelFavouriteAnimations();
  const ids = orderedToolIds(originalToolOrder, favourites);
  for (const id of ids) {
    const item = toolRows.get(id), selected = favourites.includes(id);
    if (!item) continue;
    item.star.setAttribute("aria-pressed", String(selected));
    item.star.setAttribute("aria-label", (selected ? "Remove " : "Add ") + item.label + (selected ? " from favourites" : " to favourites"));
    item.star.title = selected ? "Remove from favourites" : "Add to favourites";
    item.row.classList.toggle("dm-tool-favourite", selected);
    if (!selected && id === ids[favourites.length]) toolList.append(favouriteDivider);
    toolList.append(item.row);
  }
  if (favourites.length === ids.length) toolList.append(favouriteDivider);
  toolList.append(emptyState);
  filterTools();
  if (focusId) {
    const item=toolRows.get(focusId);
    item?.star.focus({preventScroll:true});
    animateFavouriteOrder(before,focusId);
    // A pinned tool from far down the scrollable sidebar should not disappear
    // above its visible area. Scroll only if the final tile is outside it.
    if(item && sidebar && sidebar.scrollHeight>sidebar.clientHeight+1){
      // offsetTop is relative to the closest positioned ancestor; use its chain
      // instead of transformed bounding rectangles.
      let y=0,node=item.row;
      while(node && node!==sidebar){y+=node.offsetTop;node=node.offsetParent;}
      if(node===sidebar && (y<sidebar.scrollTop || y+item.row.offsetHeight>sidebar.scrollTop+sidebar.clientHeight)){
        sidebar.scrollTo({top:Math.max(0,y-8),behavior:favouriteMotion.matches?"instant":"smooth"});
      }
    }
  }
}
if (toolList) {
  for (const button of buttons) {
    const id = button.dataset.target, label = button.textContent.trim().replace(/\s+/g," ");
    const row = document.createElement("div");
    row.className = "dm-tool-row";
    const star = document.createElement("button");
    star.type = "button";
    star.className = "dm-tool-star";
    star.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/></svg>';
    button.before(row); row.append(button, star);
    toolRows.set(id, {row, button, star, label});
    star.addEventListener("click", event => {
      event.stopPropagation();
      favourites = toggleFavouriteId(favourites, id);
      try { localStorage.setItem(favouriteKey, JSON.stringify(favourites)); } catch {}
      renderFavourites(id);
    });
  }
  renderFavourites();
  search?.addEventListener("input", filterTools);
  window.addEventListener("storage", event => {
    if (event.key !== favouriteKey && event.key !== null) return;
    try { favourites = sanitizeFavourites(JSON.parse(event.newValue), originalToolOrder); } catch { favourites = []; }
    renderFavourites();
  });
}

// Announce tool progress and result messages to assistive technology.
document.querySelectorAll(".status-box").forEach((status) => {
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
});

// ---------- Lazy-loaded external libraries ----------
const externalScriptPromises = new Map();

export function loadExternalScript(src, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (!externalScriptPromises.has(src)) {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    const promise = new Promise((resolve, reject) => {
      script.onload = () => {
        const library = globalName ? window[globalName] : true;
        if (globalName && !library) {
          externalScriptPromises.delete(src);
          script.remove();
          reject(new Error("The library loaded but did not expose " + globalName + "."));
          return;
        }
        resolve(library);
      };
      script.onerror = () => {
        externalScriptPromises.delete(src);
        script.remove();
        reject(new Error("Could not load a required library. Check your internet connection and try again."));
      };
    });
    externalScriptPromises.set(src, promise);
    document.head.appendChild(script);
  }
  return externalScriptPromises.get(src);
}

export async function ensurePdfJs() {
  const library = await loadExternalScript(
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js", "pdfjsLib"
  );
  library.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js";
  return library;
}

export function ensurePdfLib() {
  return loadExternalScript(
    "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js", "PDFLib"
  );
}

export function ensureJsZip() {
  return loadExternalScript(
    "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "JSZip"
  );
}

// ---------- Helpers (shared utilities) ----------
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
export const toMB = (n) => (n / 1024 / 1024).toFixed(2) + " MB";

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (ch) =>
    ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[ch])
  );

// ---------- Drag & Drop (shared) ----------
export function wireDrop(dz, input) {
  if (!dz || !input) return;
  dz.setAttribute("role", "button");
  dz.setAttribute("tabindex", "0");
  if (!dz.hasAttribute("aria-label")) dz.setAttribute("aria-label", "Choose files or drop them here");

  dz.addEventListener("click", (event) => {
    if (event.target !== input && !input.disabled) input.click();
  });
  dz.addEventListener("keydown", (event) => {
    if (!input.disabled && event.target === dz && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      input.click();
    }
  });

  ["dragenter", "dragover"].forEach((eventName) =>
    dz.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (!input.disabled) dz.classList.add("drag-over");
    })
  );
  ["dragleave", "drop"].forEach((eventName) =>
    dz.addEventListener(eventName, (event) => {
      event.preventDefault();
      if (eventName === "drop" || !(event.relatedTarget instanceof Node) || !dz.contains(event.relatedTarget)) dz.classList.remove("drag-over");
    })
  );
  dz.addEventListener("drop", (event) => {
    const files = event.dataTransfer?.files;
    if (!files?.length || input.disabled) return;
    assignFiles(input, Array.from(files));
  });
}


function assignFiles(input, files) {
  if (input.disabled) return false;
  try {
    const transfer = new DataTransfer();
    const accepts = input.accept.split(",").map(value => value.trim());
    const valid = files.filter(file => accepts.some(value =>
      value === "image/*" ? file.type.startsWith("image/") :
      value === "application/pdf" ? file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf") :
      value.startsWith(".") ? file.name.toLowerCase().endsWith(value.toLowerCase()) : value === file.type
    ));
    if (!valid.length) { showAlert("Choose a supported file type.", "warning"); return false; }
    (input.multiple ? valid : valid.slice(0, 1)).forEach(file => transfer.items.add(file));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  } catch (error) { showAlert("Could not read these files. Please browse for them instead.", "error"); return false; }
}

// Explicit local tool chaining. Files are kept in browser memory, never uploaded.
export function sendToTool(toolId, blob, filename) {
  const section=document.getElementById(toolId),input=section?.querySelector('input[type="file"]');
  if(!input||!validTools.has(toolId)){showAlert("This tool is unavailable.","warning");return false;}
  if(input.disabled){showAlert("The destination tool is busy.","warning");return false;}
  if(!window.confirm("Open this result in the next tool? It may replace a single-file selection or append to a batch."))return false;
  const file=new File([blob],filename,{type:blob.type});
  if(!assignFiles(input,[file]))return false;
  showTool(toolId);return true;
}
export function resultToolActions(blob,filename) {
  const choices=blob.type==="application/pdf"?
    [["tool-pdf-compress","Compress"],["tool-split-pdf","Split"],["tool-pdf-edit","Watermark / number"],["tool-ocr","OCR"]]:
    blob.type.startsWith("image/")?
    [["tool-image-compress","Resize / compress"],["tool-images-to-pdf","Make PDF"],["tool-ocr","OCR"],["tool-passport-photo","Photo maker"]]:[];
  const host=document.createElement("div");host.className="dm-next-tools";
  const current=location.hash.slice(1),options=choices.filter(([id])=>id!==current);
  if(!options.length)return host;
  const label=document.createElement("span");label.textContent="Next tool:";
  host.append(label);
  for(const [id,title] of options){
    const b=document.createElement("button");b.type="button";b.textContent=title;b.addEventListener("click",()=>sendToTool(id,blob,filename));host.append(b);
  }
  return host;
}

// Ordered in-memory queue. Repeated selections append, and Reset clears everything.
export function mountFileQueue(input, host, accept, onChange) {
  let files = [];
  const fieldset = document.createElement("fieldset");
  fieldset.className = "dm-file-queue";
  const heading = document.createElement("div");
  heading.className = "dm-queue-heading";
  const title = document.createElement("strong");
  const add = document.createElement("button");
  add.type = "button"; add.textContent = "+ Add files";
  add.addEventListener("click", () => { if (!input.disabled) input.click(); });
  heading.append(title, add);
  const list = document.createElement("ol");
  fieldset.append(heading, list); host.replaceChildren(fieldset);
  const observer = new MutationObserver(() => { fieldset.disabled = input.disabled; });
  fieldset.disabled = input.disabled;
  observer.observe(input, { attributes: true, attributeFilter: ["disabled"] });
  function render() {
    title.textContent = files.length + " selected";
    list.replaceChildren();
    files.forEach((file, index) => {
      const row = document.createElement("li");
      const name = document.createElement("span");
      name.className = "dm-queue-name"; name.textContent = (index + 1) + ". " + file.name;
      name.title = file.name;
      const size = document.createElement("small"); size.textContent = toMB(file.size);
      row.append(name, size);
      for (const [text, label, disabled, action] of [
        ["↑", "Move up", index === 0, () => { [files[index-1], files[index]] = [files[index], files[index-1]]; }],
        ["↓", "Move down", index === files.length-1, () => { [files[index+1], files[index]] = [files[index], files[index+1]]; }],
        ["×", "Remove", false, () => files.splice(index, 1)]
      ]) {
        const button = document.createElement("button");
        button.type = "button"; button.textContent = text; button.disabled = disabled;
        button.setAttribute("aria-label", label + " " + file.name);
        button.addEventListener("click", () => { if (input.disabled) return; action(); notify(); });
        row.append(button);
      }
      list.append(row);
    });
  }
  function notify() { render(); onChange(files.slice()); }
  input.addEventListener("change", () => {
    if (input.disabled) return;
    const incoming = Array.from(input.files || []).filter(accept);
    input.value = "";
    if (!incoming.length) { showAlert("Choose a supported file type.", "warning"); return; }
    files.push(...incoming); notify();
  });
  render();
  return { reset() { files = []; input.value = ""; render(); } };
}

// Disable editable options while a conversion is running. Keep previous disabled state.
export function lockToolOptions(section, locked) {
  if (!section) return;
  for (const el of section.querySelectorAll('input:not([type="file"]), select, .dm-presets button')) {
    if (locked) {
      if (!el.hasAttribute("data-dm-was-disabled")) el.setAttribute("data-dm-was-disabled", String(el.disabled));
      el.disabled = true;
    } else if (el.hasAttribute("data-dm-was-disabled")) {
      el.disabled = el.getAttribute("data-dm-was-disabled") === "true";
      el.removeAttribute("data-dm-was-disabled");
    }
  }
}

// ---------- Beautiful Alert System ----------
export function showAlert(message, type = 'success', duration = 4000) {
  const icons = {
    success: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
    </svg>`,
    error: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"></path>
    </svg>`,
    warning: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"></path>
    </svg>`,
    info: `<svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
    </svg>`
  };

  const alert = document.createElement('div');
  alert.className = `docmint-alert ${type}`;
  alert.innerHTML = `
    <div class="docmint-alert-icon">${icons[type] || icons.info}</div>
    <div class="docmint-alert-content">${escapeHtml(message)}</div>
    <button class="docmint-alert-close" aria-label="Close">
      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path>
      </svg>
    </button>
  `;

  alert.setAttribute("role", type === "error" ? "alert" : "status");
  document.querySelectorAll(".docmint-alert").forEach(old => old.remove());
  document.body.appendChild(alert);

  // Close button handler
  const closeBtn = alert.querySelector('.docmint-alert-close');
  const removeAlert = () => {
    if (!alert.isConnected || alert.classList.contains("removing")) return;
    alert.classList.add('removing');
    setTimeout(() => alert.remove(), 300);
  };
  closeBtn.addEventListener('click', removeAlert);

  // Auto-remove after duration
  if (duration > 0) {
    setTimeout(removeAlert, duration);
  }

  return alert;
}