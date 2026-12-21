const STORAGE_SAVED = "lagos-desk-saved";
const STORAGE_APPLIED = "lagos-desk-applied";

const state = {
  jobs: [],
  updatedAtWat: "",
  sources: [],
  activeId: null,
};

const els = {
  count: document.getElementById("job-count"),
  updated: document.getElementById("updated-at"),
  list: document.getElementById("job-list"),
  empty: document.getElementById("empty-state"),
  result: document.getElementById("result-line"),
  search: document.getElementById("search"),
  location: document.getElementById("location"),
  category: document.getElementById("category"),
  training: document.getElementById("training"),
  today: document.getElementById("today"),
  saved: document.getElementById("saved"),
  reset: document.getElementById("reset-filters"),
  drawer: document.getElementById("drawer"),
  backdrop: document.getElementById("drawer-backdrop"),
  drawerBody: document.getElementById("drawer-body"),
  close: document.getElementById("close-drawer"),
  sources: document.getElementById("source-links"),
};

function readSet(key) {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch {
    return new Set();
  }
}

function writeSet(key, set) {
  localStorage.setItem(key, JSON.stringify([...set]));
}

function watDateKey(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const wat = new Date(date.getTime() + 60 * 60 * 1000);
  return wat.toISOString().slice(0, 10);
}

function todayWatKey() {
  return watDateKey(new Date().toISOString());
}

function formatPosted(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date not listed";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  }).format(date);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function contactLines(job) {
  const emails = job.contacts?.emails || [];
  const whatsapp = job.contacts?.whatsapp || [];
  const phones = job.contacts?.phones || [];
  const lines = [];
  emails.forEach((email) => lines.push(`Email: ${email}`));
  whatsapp.forEach((phone) => lines.push(`WhatsApp: ${phone}`));
  phones
    .filter((phone) => !whatsapp.includes(phone))
    .forEach((phone) => lines.push(`Phone: ${phone}`));
  return lines;
}

function jobPrompt(job) {
  const contacts = contactLines(job);
  return [
    "I am a final-year university student in Lagos, Nigeria. Please help me apply for this remote entry-level role.",
    "",
    "Use ONLY true facts from my CV. Do not invent experience, tools, employers, grades, or results. I will paste my CV after this prompt.",
    "",
    "Please:",
    "1. Tailor my CV specifically for this remote entry-level role as a final-year university student in Lagos, using ONLY true facts from my CV (nothing invented).",
    "2. Write a short, punchy, human-sounding email pitch with a sharp subject line (no generic AI openers).",
    "3. Write a concise, natural WhatsApp pitch I can send if a WhatsApp number is available.",
    "",
    "Job details",
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    `Location scope: ${job.locationScope}`,
    `Category: ${job.category}`,
    `Posted: ${formatPosted(job.postedAt)}`,
    `Source: ${job.source}`,
    `Salary: ${job.salary || "Not listed"}`,
    `Original listing: ${job.url}`,
    `Contact: ${contacts.length ? contacts.join("; ") : "No direct email or WhatsApp listed — apply via the job link"}`,
    "",
    "Full job description",
    job.description || "No description was provided by the source.",
  ].join("\n");
}

function filteredJobs() {
  const query = els.search.value.trim().toLowerCase();
  const location = els.location.value;
  const category = els.category.value;
  const saved = readSet(STORAGE_SAVED);
  const applied = readSet(STORAGE_APPLIED);
  const today = todayWatKey();

  return state.jobs.filter((job) => {
    const haystack = `${job.title} ${job.company} ${job.category} ${(job.tags || []).join(" ")} ${job.description}`.toLowerCase();
    if (query && !haystack.includes(query)) return false;
    if (location !== "all" && job.locationScope !== location) return false;
    if (category !== "all" && job.category !== category) return false;
    if (els.training.checked && !job.trainingOrNoExp) return false;
    if (els.today.checked && watDateKey(job.postedAt) !== today) return false;
    if (els.saved.checked && !saved.has(job.id) && !applied.has(job.id)) return false;
    return true;
  });
}

function renderSources() {
  const links = (state.sources || [])
    .filter((source) => source.homepage)
    .map(
      (source) =>
        `<a href="${escapeHtml(source.homepage)}" rel="follow noopener" target="_blank">${escapeHtml(source.name)}</a>`
    );
  els.sources.innerHTML = links.join("");
}

function renderList() {
  const jobs = filteredJobs();
  els.count.textContent = String(state.jobs.length);
  els.updated.textContent = state.updatedAtWat || "Unknown";
  els.result.textContent = `${jobs.length} job${jobs.length === 1 ? "" : "s"} shown`;

  if (!jobs.length) {
    els.list.innerHTML = "";
    els.empty.hidden = false;
    return;
  }

  els.empty.hidden = true;
  const saved = readSet(STORAGE_SAVED);
  const applied = readSet(STORAGE_APPLIED);
  els.list.innerHTML = jobs
    .map((job) => {
      const marks = [];
      if (saved.has(job.id)) marks.push("Saved");
      if (applied.has(job.id)) marks.push("Applied");
      if (job.trainingOrNoExp) marks.push("Training or no experience");
      return `
        <button type="button" class="job-card" data-id="${escapeHtml(job.id)}">
          <h2>${escapeHtml(job.title)}</h2>
          <p class="company">${escapeHtml(job.company)}</p>
          <p class="meta">
            <span>${escapeHtml(job.locationScope)}</span>
            <span>${escapeHtml(job.category)}</span>
            <span>${escapeHtml(formatPosted(job.postedAt))}</span>
            <span>${escapeHtml(job.source)}</span>
          </p>
          <p class="job-excerpt">${escapeHtml(job.excerpt || "")}</p>
          ${marks.length ? `<p class="meta">${marks.map((mark) => `<span class="badge">${escapeHtml(mark)}</span>`).join("")}</p>` : ""}
        </button>
      `;
    })
    .join("");
}

function openDrawer(id) {
  const job = state.jobs.find((item) => item.id === id);
  if (!job) return;
  state.activeId = id;
  const saved = readSet(STORAGE_SAVED);
  const applied = readSet(STORAGE_APPLIED);
  const contacts = contactLines(job);
  els.drawerBody.innerHTML = `
    <h2 id="drawer-title">${escapeHtml(job.title)}</h2>
    <p class="company">${escapeHtml(job.company)}</p>
    <div class="detail-grid">
      <div><strong>Location scope:</strong> ${escapeHtml(job.locationScope)}</div>
      <div><strong>Category:</strong> ${escapeHtml(job.category)}</div>
      <div><strong>Posted:</strong> ${escapeHtml(formatPosted(job.postedAt))}</div>
      <div><strong>Source:</strong> ${escapeHtml(job.source)}</div>
      <div><strong>Salary:</strong> ${escapeHtml(job.salary || "Not listed")}</div>
    </div>
    <p><a href="${escapeHtml(job.url)}" target="_blank" rel="noopener noreferrer">Open original listing</a></p>
    <div class="contact-box">
      <h3>Contact details</h3>
      <p>${
        contacts.length
          ? contacts.map((line) => escapeHtml(line)).join("<br />")
          : "No direct email or WhatsApp listed — apply via the job link"
      }</p>
    </div>
    <div class="actions">
      <button type="button" class="btn btn-primary" id="copy-prompt">Copy JD + ChatGPT Prompt</button>
      <button type="button" class="btn btn-secondary" id="copy-jd">Copy JD only</button>
      <button type="button" class="btn btn-secondary" id="save-job">${saved.has(job.id) ? "Saved" : "Save"}</button>
      <button type="button" class="btn btn-secondary" id="apply-job">${applied.has(job.id) ? "Applied" : "Mark applied"}</button>
    </div>
    <p class="status-note" id="copy-status" aria-live="polite"></p>
    <div class="jd-box">${escapeHtml(job.description || "No description was provided by the source.")}</div>
  `;
  els.drawer.hidden = false;
  els.backdrop.hidden = false;
  document.body.style.overflow = "hidden";
  els.close.focus();

  document.getElementById("copy-prompt").addEventListener("click", async (event) => {
    await copyText(jobPrompt(job), event.currentTarget);
  });
  document.getElementById("copy-jd").addEventListener("click", async (event) => {
    await copyText(job.description || "", event.currentTarget);
  });
  document.getElementById("save-job").addEventListener("click", () => {
    toggleMembership(STORAGE_SAVED, job.id);
    openDrawer(job.id);
    renderList();
  });
  document.getElementById("apply-job").addEventListener("click", () => {
    toggleMembership(STORAGE_APPLIED, job.id);
    openDrawer(job.id);
    renderList();
  });
}

function toggleMembership(key, id) {
  const set = readSet(key);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  writeSet(key, set);
}

async function copyText(text, button) {
  const status = document.getElementById("copy-status");
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
  if (status) status.textContent = "Copied";
  if (button) {
    const original = button.textContent;
    button.textContent = "Copied";
    setTimeout(() => {
      if (button.isConnected) button.textContent = original;
    }, 1800);
  }
}

function closeDrawer() {
  els.drawer.hidden = true;
  els.backdrop.hidden = true;
  document.body.style.overflow = "";
  state.activeId = null;
}

function resetFilters() {
  els.search.value = "";
  els.location.value = "all";
  els.category.value = "all";
  els.training.checked = false;
  els.today.checked = false;
  els.saved.checked = false;
  renderList();
}

async function loadJobs() {
  const response = await fetch("./data/jobs.json", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load jobs");
  const data = await response.json();
  state.jobs = Array.isArray(data.jobs) ? data.jobs : [];
  state.updatedAtWat = data.updatedAtWat || "";
  state.sources = Array.isArray(data.sources) ? data.sources : [];
  renderSources();
  renderList();
}

els.list.addEventListener("click", (event) => {
  const card = event.target.closest("[data-id]");
  if (card) openDrawer(card.getAttribute("data-id"));
});

["input", "change"].forEach((eventName) => {
  els.search.addEventListener(eventName, renderList);
  els.location.addEventListener(eventName, renderList);
  els.category.addEventListener(eventName, renderList);
  els.training.addEventListener(eventName, renderList);
  els.today.addEventListener(eventName, renderList);
  els.saved.addEventListener(eventName, renderList);
});

els.reset.addEventListener("click", resetFilters);
els.close.addEventListener("click", closeDrawer);
els.backdrop.addEventListener("click", closeDrawer);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !els.drawer.hidden) closeDrawer();
});

loadJobs().catch(() => {
  els.updated.textContent = "Could not load jobs";
  els.empty.hidden = false;
  els.empty.querySelector("h2").textContent = "Jobs could not be loaded";
  els.empty.querySelector("p").textContent =
    "Refresh the page in a moment. The daily update may still be running.";
});
