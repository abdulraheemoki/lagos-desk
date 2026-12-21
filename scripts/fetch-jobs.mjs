#!/usr/bin/env node
/**
 * Lagos Desk job scraper.
 * Fetches live remote listings from public, no-key sources and keeps only
 * entry-level roles a person in Lagos, Nigeria can genuinely do remotely.
 */

import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_PATH = join(ROOT, "data", "jobs.json");
const UA =
  "Mozilla/5.0 (compatible; LagosDesk/1.0; +https://abdulraheemoki.github.io/lagos-desk/)";
const TIMEOUT_MS = 18000;
const DETAIL_TIMEOUT_MS = 14000;

const SOURCE_META = {
  remotive: { name: "Remotive", homepage: "https://remotive.com" },
  jobicy: { name: "Jobicy", homepage: "https://jobicy.com" },
  arbeitnow: { name: "Arbeitnow", homepage: "https://www.arbeitnow.com" },
  remoteok: { name: "Remote OK", homepage: "https://remoteok.com" },
  himalayas: { name: "Himalayas", homepage: "https://himalayas.app" },
  wwr: { name: "We Work Remotely", homepage: "https://weworkremotely.com" },
  nomads: { name: "Working Nomads", homepage: "https://www.workingnomads.com" },
  myjobmag: { name: "MyJobMag", homepage: "https://www.myjobmag.com" },
  jobberman: { name: "Jobberman Nigeria", homepage: "https://www.jobberman.com" },
  hotnigerianjobs: {
    name: "HotNigerianJobs",
    homepage: "https://www.hotnigerianjobs.com",
  },
};

const BOARD_EMAIL_BLOCKLIST = [
  "myjobmag.com",
  "jobberman.com",
  "hotnigerianjobs.com",
  "remotive.com",
  "jobicy.com",
  "arbeitnow.com",
  "remoteok.com",
  "remoteok.io",
  "himalayas.app",
  "weworkremotely.com",
  "workingnomads.com",
  "example.com",
  "sentry.io",
  "wixpress.com",
  "schema.org",
];

const ENTRY_TITLE_RE =
  /\b(intern(?:ship)?|graduate(?:\s+trainee)?|trainee|junior|jr\.?|assistant|coordinator|associate|apprentice|entry[-\s]?level|fresher|fresh\s+graduate|nysc|no\s+experience|will\s+train)\b/i;

const ENTRY_TEXT_RE =
  /\b(intern(?:ship)?|graduate\s+trainee|trainee|junior|entry[-\s]?level|fresher|fresh\s+graduate|nysc|no\s+experience(?:\s+required)?|0\s*[-–to]+\s*1\s+years?|zero\s+experience|training\s+(?:is\s+)?provided|will\s+train|we\s+will\s+train|full\s+training|training\s+provided)\b/i;

const TRAINING_RE =
  /\b(training\s+(?:is\s+)?provided|will\s+train|we\s+will\s+train|full\s+training|structured\s+training|no\s+experience(?:\s+required)?|without\s+prior\s+(?:professional\s+)?experience|0\s*[-–to]+\s*1\s+years?|fresh\s+graduate|graduate\s+trainee|intern(?:ship)?)\b/i;

const SENIOR_TITLE_RE =
  /\b(senior|sr\.?|staff|principal|lead|manager|head\s+of|director|vp|vice\s+president|chief|architect)\b/i;

const LEAD_GEN_RE = /\blead\s+generation\b/i;

const EXPERIENCE_3PLUS_RE =
  /(?:(?:minimum|min\.?|at\s+least|over|more\s+than)\s+)?(?:[3-9]|[1-9]\d)\s*\+?\s*(?:\+|plus)?\s*(?:years?|yrs?)\b|(?:[3-9]|[1-9]\d)\s*[-–to]+\s*(?:[4-9]|[1-9]\d)\s*(?:years?|yrs?)/i;

const RECAP_RE =
  /\b(recap|weekly recap|job opportunities roundup|latest graduate & management trainee)\b/i;

const US_ONLY_TITLE_RE =
  /\b(us[-\s]?remote|usa only|us only|united states only|uk only|canada only)\b/i;

const FIELD_ONSITE_RE =
  /\b(attend assigned|match venues|visual estimates|same-day or next-day|travel to assigned|classroom and workshop|based in abuja|territories \(|field sales|door[-\s]?to[-\s]?door)\b/i;

const CLOSED_AUDIENCE_RE =
  /\b(students only|miis students only|must be a current student at)\b/i;

const NON_ENGLISH_ROLE_RE =
  /\b(kundenbetreuer|german speaker|deutschsprachig|nur deutsch|french speaker only|spanish speaker only)\b/i;

const REMOTE_RE =
  /\b(remote|work\s+from\s+home|wfh|telecommut(?:e|ing)|work\s+from\s+anywhere|virtual(?:\s+assistant)?|fully\s+remote)\b/i;

const ONSITE_ONLY_RE =
  /\b(on[-\s]?site\s+only|fully\s+on[-\s]?site|in[-\s]?office\s+only|must\s+work\s+from\s+(?:the\s+)?office|no\s+remote)\b/i;

const WORLDWIDE_RE =
  /\b(worldwide|world\s*wide|anywhere(?:\s+in\s+the\s+world)?|work\s+from\s+anywhere|global(?:ly)?|international(?:ly)?|no\s+location\s+restriction|any\s+country)\b/i;

const NIGERIA_RE = /\b(lagos|nigeria|nigerian|abuja|west\s+africa)\b/i;
const AFRICA_RE = /\b(africa|african|emea|west\s+africa|sub[-\s]?saharan)\b/i;
const GMT_WAT_RE =
  /\b(wat|west\s+africa\s+time|gmt(?:\s*[+-]\s*0)?|utc(?:\s*[+-]\s*0|\s*[+-]\s*1)?)\b/i;

const EXCLUDE_REGION_RE =
  /\b(usa\s+only|us\s+only|united\s+states\s+only|uk\s+only|united\s+kingdom\s+only|eu\s+only|europe\s+only|canada\s+only|australia\s+only|latam\s+only|latin\s+america\s+only|apac\s+only|asia\s+only|north\s+america\s+only)\b/i;

const US_AUTH_RE =
  /\b(must\s+(?:be\s+)?(?:authorized|eligible)\s+to\s+work\s+in\s+the\s+(?:us|usa|united\s+states)|us\s+work\s+authorization|green\s+card|uscis)\b/i;

const COUNTRY_HINTS = [
  "united states",
  "usa",
  "u.s.",
  "u.s.a",
  "canada",
  "united kingdom",
  "uk",
  "england",
  "germany",
  "france",
  "spain",
  "italy",
  "netherlands",
  "ireland",
  "poland",
  "portugal",
  "sweden",
  "australia",
  "new zealand",
  "india",
  "philippines",
  "brazil",
  "mexico",
  "argentina",
  "colombia",
  "japan",
  "singapore",
  "south africa",
  "kenya",
  "ghana",
  "egypt",
  "morocco",
  "ukraine",
  "serbia",
  "romania",
  "hungary",
  "czechia",
  "czech republic",
  "greece",
  "belgium",
  "switzerland",
  "austria",
  "denmark",
  "norway",
  "finland",
  "israel",
  "uae",
  "dubai",
  "pakistan",
  "bangladesh",
  "indonesia",
  "vietnam",
  "thailand",
  "malaysia",
  "turkey",
  "türkiye",
  "chile",
  "peru",
  "nigeria",
  "lagos",
  "ghana",
  "kenya",
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) =>
      String.fromCharCode(parseInt(n, 16))
    );
}

function stripHtml(html) {
  return decodeEntities(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n")
      .replace(/<\/li>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function collapse(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .trim();
}

function hashId(parts) {
  return createHash("sha1").update(parts.filter(Boolean).join("|")).digest("hex").slice(0, 16);
}

async function fetchText(url, { timeout = TIMEOUT_MS, accept = "*/*" } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": UA,
        Accept: accept,
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} for ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, options) {
  const text = await fetchText(url, {
    ...options,
    accept: "application/json, text/plain, */*",
  });
  return JSON.parse(text);
}

function parseDate(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number") {
    const ms = value < 1e12 ? value * 1000 : value;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function formatSalary(min, max, currency, period) {
  const hasMin = Number(min) > 0;
  const hasMax = Number(max) > 0;
  if (!hasMin && !hasMax) return "";
  const cur = currency ? `${currency} ` : "";
  const per = period ? ` / ${String(period).toLowerCase()}` : "";
  if (hasMin && hasMax && Number(min) !== Number(max)) {
    return `${cur}${Number(min).toLocaleString("en-US")}–${Number(max).toLocaleString("en-US")}${per}`;
  }
  const amount = hasMin ? min : max;
  return `${cur}${Number(amount).toLocaleString("en-US")}${per}`;
}

function extractContacts(text) {
  const source = String(text || "");
  const emails = [
    ...new Set(
      (source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])
        .map((email) => email.replace(/[.,;:]+$/, "").toLowerCase())
        .filter((email) => {
          const domain = email.split("@")[1] || "";
          return !BOARD_EMAIL_BLOCKLIST.some(
            (blocked) => domain === blocked || domain.endsWith(`.${blocked}`)
          );
        })
    ),
  ];

  const phones = new Set();
  const whatsapp = new Set();

  const waLinks = source.match(
    /(?:https?:\/\/)?(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)\+?\d{10,15}/gi
  );
  for (const link of waLinks || []) {
    const digits = link.replace(/\D/g, "");
    if (digits) whatsapp.add(normalizeNgPhone(digits) || `+${digits}`);
  }

  const phoneMatches = source.match(
    /(?:\+?234|0)(?:70|80|81|90|91)\d{8}\b|\+234[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}/g
  );
  for (const raw of phoneMatches || []) {
    const normalized = normalizeNgPhone(raw);
    if (normalized) phones.add(normalized);
  }

  const waContext = /\bwhats?app\b/i.test(source);
  if (waContext) {
    for (const phone of phones) whatsapp.add(phone);
  }

  return {
    emails,
    phones: [...phones],
    whatsapp: [...whatsapp],
  };
}

function normalizeNgPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10 && /^(70|80|81|90|91)/.test(digits)) return `+234${digits}`;
  return "";
}

function hasSeniorTitle(title) {
  const cleaned = String(title || "").replace(LEAD_GEN_RE, " ");
  return SENIOR_TITLE_RE.test(cleaned);
}

function requiresThreePlusYears(text) {
  const source = String(text || "");
  if (!EXPERIENCE_3PLUS_RE.test(source)) return false;
  // Allow mentions that are clearly not a requirement, e.g. company history.
  const requirementLike =
    /(?:experience|experienced|minimum|at least|require[sd]?|must have).{0,40}(?:[3-9]|[1-9]\d)\s*\+?\s*(?:years?|yrs?)/i.test(
      source
    ) ||
    /(?:[3-9]|[1-9]\d)\s*\+?\s*(?:years?|yrs?).{0,30}(?:experience|required)/i.test(
      source
    ) ||
    /at least\s+[3-9]\s*yrs?\b/i.test(source);
  return requirementLike;
}

function isEntryLevel(job) {
  const title = job.title || "";
  const text = `${title}\n${job.descriptionText || ""}\n${job.level || ""}`;
  if (hasSeniorTitle(title)) return false;
  if (requiresThreePlusYears(job.descriptionText || "")) return false;
  if (
    /\b(highly experienced|extensive (?:demonstrable )?experience|seasoned professional)\b/i.test(
      `${title}\n${job.descriptionText || ""}`
    )
  ) {
    return false;
  }

  const level = String(job.level || "").toLowerCase();
  if (
    /(senior|director|manager|lead|principal|staff|executive)/.test(level) &&
    !/(entry|junior|intern|graduate|trainee)/.test(level)
  ) {
    return false;
  }

  if (ENTRY_TITLE_RE.test(title)) return true;
  if (/(entry|junior|intern|graduate|trainee|apprentice|student)/i.test(level)) {
    return true;
  }
  if (ENTRY_TEXT_RE.test(text)) return true;
  return false;
}

function mentionsCountryList(location) {
  const loc = String(location || "").toLowerCase();
  return COUNTRY_HINTS.filter((country) => loc.includes(country));
}

function classifyLocation(job) {
  const location = collapse(job.location || "");
  const title = job.title || "";
  const description = job.descriptionText || "";
  const blob = `${title}\n${location}\n${description}`;

  if (RECAP_RE.test(title) || RECAP_RE.test(description.slice(0, 240))) return null;
  if (US_ONLY_TITLE_RE.test(title) || US_ONLY_TITLE_RE.test(location)) return null;
  if (NON_ENGLISH_ROLE_RE.test(`${title}\n${description.slice(0, 400)}`)) return null;
  if (CLOSED_AUDIENCE_RE.test(description)) return null;
  if (FIELD_ONSITE_RE.test(`${title}\n${description}`)) return null;
  if (
    /\b(classroom|in[-\s]?person|on[-\s]?site|work from (?:the )?office)\b/i.test(description) &&
    !REMOTE_RE.test(blob)
  ) {
    return null;
  }
  if (/\babuja\b/i.test(title) && !/\blagos\b/i.test(`${title} ${location}`)) {
    return null;
  }
  if (/\bhybrid\b/i.test(`${title} ${location} ${description}`) && /\b(office|on[-\s]?site)\b/i.test(description)) {
    return null;
  }
  if (ONSITE_ONLY_RE.test(blob) && !REMOTE_RE.test(blob)) {
    return null;
  }
  if (job.forceOnsite) return null;
  if (EXCLUDE_REGION_RE.test(`${location}\n${title}`)) return null;
  if (US_AUTH_RE.test(blob) && !NIGERIA_RE.test(blob) && !WORLDWIDE_RE.test(location)) {
    return null;
  }

  const nigeriaHit =
    NIGERIA_RE.test(`${location}\n${title}`) ||
    (/\bnigeria\b/i.test(description.slice(0, 500)) &&
      (REMOTE_RE.test(blob) || job.source === "myjobmag" || job.source === "jobberman" || job.source === "hotnigerianjobs"));
  const africaHit =
    /\b(africa|west africa|emea|sub[-\s]?saharan africa)\b/i.test(location) ||
    GMT_WAT_RE.test(location);
  const worldwideHit = WORLDWIDE_RE.test(location) || WORLDWIDE_RE.test(title);

  // A single foreign country is not Lagos-eligible, even if that country is in Africa.
  const singleForeignCountry =
    /^(south africa|kenya|ghana|egypt|morocco|uganda|tanzania|rwanda)$/i.test(location.trim());
  if (singleForeignCountry) return null;
  const remoteHit =
    job.remote === true ||
    REMOTE_RE.test(`${title}\n${location}\n${description}`) ||
    job.sourceIsRemoteBoard;

  if (!remoteHit) return null;

  if (nigeriaHit && (REMOTE_RE.test(blob) || job.remote === true || job.sourceIsRemoteBoard)) {
    return "Lagos / Nigeria Remote";
  }

  const listedCountries = mentionsCountryList(location);
  const nigeriaListed = listedCountries.some((c) => c === "nigeria" || c === "lagos");
  const onlyRestrictedCountries =
    listedCountries.length > 0 &&
    !nigeriaListed &&
    !africaHit &&
    !worldwideHit &&
    !/\b(emea|africa)\b/i.test(location);

  if (onlyRestrictedCountries) {
    // A closed country list that omits Nigeria is not Lagos-eligible.
    const africaCountry = listedCountries.some((c) =>
      ["south africa", "kenya", "ghana"].includes(c)
    );
    if (!(africaCountry && /\bafrica\b/i.test(location))) return null;
  }

  if (africaHit && !EXCLUDE_REGION_RE.test(location)) {
    if (/\beurope only\b|\beu only\b/i.test(location)) return null;
    return "Africa / EMEA Remote";
  }

  if (worldwideHit && listedCountries.length === 0) {
    return "Worldwide Remote";
  }

  if (worldwideHit && nigeriaListed) {
    return "Lagos / Nigeria Remote";
  }

  if (
    (!location || /^(remote|anywhere|worldwide|global)$/i.test(location)) &&
    job.sourceIsRemoteBoard &&
    !EXCLUDE_REGION_RE.test(blob) &&
    !onlyRestrictedCountries
  ) {
    if (NIGERIA_RE.test(description)) return "Lagos / Nigeria Remote";
    if (AFRICA_RE.test(description) && !EXCLUDE_REGION_RE.test(description)) {
      return "Africa / EMEA Remote";
    }
    if (
      !/\b(united states|usa|u\.s\.a?|canada only|uk only|europe only)\b/i.test(
        `${title} ${description.slice(0, 400)}`
      )
    ) {
      return "Worldwide Remote";
    }
  }

  // Explicit EMEA in a mixed location string still counts if Nigeria is not excluded.
  if (/\bemea\b/i.test(location) && !/\beurope only\b/i.test(location)) {
    return "Africa / EMEA Remote";
  }

  if (GMT_WAT_RE.test(location) && listedCountries.length === 0) {
    return "Africa / EMEA Remote";
  }

  return null;
}

function categorize(job) {
  const title = `${job.title} ${job.categoryHint || ""}`.toLowerCase();
  const blob = `${title} ${job.descriptionText || ""}`.toLowerCase();
  const pick = (pattern) => pattern.test(title) || pattern.test(blob);
  if (
    pick(
      /\b(virtual assistant|administrative assistant|office assistant|executive assistant|data entry|receptionist|secretary|admin assistant|operations assistant)\b/
    ) ||
    /\b(assistant|admin|administrative)\b/.test(title)
  ) {
    return "Admin & VA";
  }
  if (
    pick(
      /\b(customer support|customer service|customer success|helpdesk|help desk|chat support|technical support|community specialist)\b/
    )
  ) {
    return "Customer Support";
  }
  if (
    pick(
      /\b(social media|marketing|seo|content creator|community manager|growth|advertising)\b/
    )
  ) {
    return "Marketing & Social";
  }
  if (pick(/\b(writer|writing|copywriter|content writer|editor|editorial|transcription)\b/)) {
    return "Writing & Content";
  }
  if (
    /\b(design|designer|video|motion|graphic|photo|ui\/ux|illustration)\b/.test(title) ||
    pick(/\b(graphic designer|video editor|motion designer|ui\/ux)\b/)
  ) {
    return "Design & Media";
  }
  if (
    pick(
      /\b(developer|engineer|software|data|analyst|it support|qa|tester|wordpress|frontend|front-end|python|javascript)\b/
    )
  ) {
    return "Tech & Data";
  }
  if (pick(/\b(sales|sdr|business development|account executive|operations|ops|recruit)\b/)) {
    return "Sales & Ops";
  }
  return "Sales & Ops";
}

function normalizeJob(raw) {
  const descriptionText = collapse(stripHtml(raw.description || raw.descriptionText || ""));
  const job = {
    ...raw,
    title: collapse(decodeEntities(raw.title || "")),
    company: collapse(decodeEntities(raw.company || "Unknown company")),
    descriptionText,
    location: collapse(decodeEntities(raw.location || "")),
  };
  if (!job.title || !job.url) return null;

  const locationScope = classifyLocation(job);
  if (!locationScope) return null;
  if (!isEntryLevel(job)) return null;

  const contacts = extractContacts(`${job.descriptionText}\n${raw.contactText || ""}`);
  const trainingOrNoExp = TRAINING_RE.test(`${job.title}\n${job.descriptionText}`);
  const postedAt = parseDate(job.postedAt) || new Date().toISOString();

  return {
    id: hashId([job.source, job.url, job.title, job.company]),
    title: job.title,
    company: job.company,
    locationScope,
    locationLabel: job.location || locationScope,
    category: categorize(job),
    postedAt,
    source: SOURCE_META[job.source]?.name || job.source,
    sourceId: job.source,
    url: job.url,
    salary: job.salary || "",
    description: job.descriptionText,
    excerpt: job.descriptionText.slice(0, 280),
    contacts,
    trainingOrNoExp,
    tags: Array.isArray(job.tags) ? job.tags.slice(0, 12).map(String) : [],
  };
}

function dedupe(jobs) {
  const seen = new Set();
  const out = [];
  for (const job of jobs) {
    const key = `${job.title.toLowerCase()}|${job.company.toLowerCase()}`;
    if (seen.has(key) || seen.has(job.url)) continue;
    seen.add(key);
    seen.add(job.url);
    out.push(job);
  }
  return out;
}

async function mapPool(items, limit, mapper) {
  const results = [];
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index++;
      results[current] = await mapper(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchRemotive() {
  const data = await fetchJson("https://remotive.com/api/remote-jobs");
  return (data.jobs || []).map((job) => ({
    source: "remotive",
    sourceIsRemoteBoard: true,
    remote: true,
    title: job.title,
    company: job.company_name,
    url: job.url,
    location: job.candidate_required_location,
    description: job.description,
    postedAt: job.publication_date,
    salary: job.salary || "",
    categoryHint: job.category,
    tags: job.tags || [],
    level: job.job_type,
  }));
}

async function fetchJobicy() {
  const pages = [];
  let cursor = "";
  for (let i = 0; i < 3; i++) {
    const url = cursor
      ? `https://jobicy.com/api/v2/remote-jobs?count=100&cursor=${encodeURIComponent(cursor)}`
      : "https://jobicy.com/api/v2/remote-jobs?count=100";
    const data = await fetchJson(url);
    pages.push(...(data.jobs || []));
    if (!data.hasMore || !data.nextCursor) break;
    cursor = data.nextCursor;
  }
  try {
    const anywhere = await fetchJson(
      "https://jobicy.com/api/v2/remote-jobs?count=100&geo=anywhere"
    );
    pages.push(...(anywhere.jobs || []));
  } catch {
    // Optional extra query; the main feed is enough if this fails.
  }
  return pages.map((job) => ({
    source: "jobicy",
    sourceIsRemoteBoard: true,
    remote: true,
    title: job.jobTitle,
    company: job.companyName,
    url: job.url,
    location: job.jobGeo,
    description: job.jobDescription || job.jobExcerpt,
    postedAt: job.pubDate,
    salary: formatSalary(job.salaryMin, job.salaryMax, job.salaryCurrency, job.salaryPeriod),
    categoryHint: Array.isArray(job.jobIndustry) ? job.jobIndustry.join(" ") : job.jobIndustry,
    tags: [...(job.jobIndustry || []), ...(job.jobType || [])],
    level: job.jobLevel,
  }));
}

async function fetchArbeitnow() {
  const jobs = [];
  for (let page = 1; page <= 3; page++) {
    const data = await fetchJson(
      `https://www.arbeitnow.com/api/job-board-api?page=${page}`
    );
    jobs.push(...(data.data || []));
    if (!data.links?.next) break;
  }
  return jobs.map((job) => ({
    source: "arbeitnow",
    sourceIsRemoteBoard: Boolean(job.remote),
    remote: Boolean(job.remote),
    forceOnsite: !job.remote,
    title: job.title,
    company: job.company_name,
    url: job.url,
    location: job.location,
    description: job.description,
    postedAt: job.created_at,
    salary: "",
    categoryHint: (job.tags || []).join(" "),
    tags: [...(job.tags || []), ...(job.job_types || [])],
    level: (job.job_types || []).join(" "),
  }));
}

async function fetchRemoteOk() {
  const data = await fetchJson("https://remoteok.com/api");
  return (Array.isArray(data) ? data : [])
    .filter((job) => job && job.id && job.position)
    .map((job) => ({
      source: "remoteok",
      sourceIsRemoteBoard: true,
      remote: true,
      title: job.position,
      company: job.company,
      url: job.url || job.apply_url,
      location: job.location,
      description: job.description,
      postedAt: job.date || job.epoch,
      salary: formatSalary(job.salary_min, job.salary_max, "USD", "year"),
      categoryHint: (job.tags || []).join(" "),
      tags: job.tags || [],
      level: (job.tags || []).join(" "),
    }));
}

async function fetchHimalayas() {
  const collected = [];
  let cursor = "";
  for (let i = 0; i < 4; i++) {
    const url = cursor
      ? `https://himalayas.app/jobs/api?cursor=${encodeURIComponent(cursor)}`
      : "https://himalayas.app/jobs/api?limit=20";
    const data = await fetchJson(url);
    collected.push(...(data.jobs || []));
    if (!data.nextCursor) break;
    cursor = data.nextCursor;
  }

  const searches = [
    "nigeria",
    "lagos",
    "africa",
    "graduate trainee",
    "intern nigeria",
    "junior assistant",
    "worldwide junior",
    "entry level remote",
  ];
  for (const query of searches) {
    try {
      const data = await fetchJson(
        `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(query)}&limit=20`
      );
      collected.push(...(data.jobs || []));
    } catch {
      // Keep going if one search query fails.
    }
  }

  return collected.map((job) => {
    const restrictions = Array.isArray(job.locationRestrictions)
      ? job.locationRestrictions.join(", ")
      : "";
    const worldwide = !job.locationRestrictions || job.locationRestrictions.length === 0;
    return {
      source: "himalayas",
      sourceIsRemoteBoard: true,
      remote: true,
      title: job.title,
      company: job.companyName,
      url: job.applicationLink || job.guid,
      location: worldwide ? "Worldwide" : restrictions,
      description: job.description || job.excerpt,
      postedAt: job.pubDate,
      salary: formatSalary(job.minSalary, job.maxSalary, job.currency, job.salaryPeriod),
      categoryHint: [...(job.categories || []), ...(job.parentCategories || [])].join(" "),
      tags: job.categories || [],
      level: Array.isArray(job.seniority) ? job.seniority.join(" ") : job.seniority,
    };
  });
}

function parseRssItems(xml) {
  const items = [];
  const chunks = String(xml).split(/<item>/i).slice(1);
  for (const chunk of chunks) {
    const body = chunk.split(/<\/item>/i)[0];
    const read = (tag) => {
      const match = body.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
      if (!match) return "";
      return decodeEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
    };
    items.push({
      title: read("title"),
      region: read("region"),
      country: read("country"),
      category: read("category"),
      type: read("type"),
      description: read("description"),
      pubDate: read("pubDate"),
      link: read("link") || read("guid"),
      skills: read("skills"),
    });
  }
  return items;
}

async function fetchWwr() {
  const xml = await fetchText("https://weworkremotely.com/remote-jobs.rss", {
    accept: "application/rss+xml, application/xml, text/xml, */*",
  });
  return parseRssItems(xml).map((item) => {
    const [company, ...rest] = item.title.split(":");
    const title = rest.length ? rest.join(":").trim() : item.title;
    return {
      source: "wwr",
      sourceIsRemoteBoard: true,
      remote: true,
      title,
      company: rest.length ? company.trim() : "Unknown company",
      url: item.link.split("?")[0],
      location: item.region || item.country || "Anywhere in the World",
      description: item.description,
      postedAt: item.pubDate,
      salary: "",
      categoryHint: item.category,
      tags: [item.category, item.type, item.skills].filter(Boolean),
      level: item.type,
    };
  });
}

async function fetchNomads() {
  const data = await fetchJson("https://www.workingnomads.com/api/exposed_jobs/");
  return (Array.isArray(data) ? data : []).map((job) => ({
    source: "nomads",
    sourceIsRemoteBoard: true,
    remote: true,
    title: job.title,
    company: job.company_name,
    url: job.url,
    location: job.location,
    description: job.description,
    postedAt: job.pub_date,
    salary: "",
    categoryHint: job.category_name,
    tags: String(job.tags || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
    level: job.category_name,
  }));
}

function parseMyJobMagList(html) {
  const jobs = [];
  const re = /<h2><a href="(\/job\/[^"]+)">([^<]+)<\/a><\/h2>/gi;
  let match;
  while ((match = re.exec(html))) {
    jobs.push({
      href: match[1],
      titleLine: decodeEntities(match[2]),
    });
  }
  return jobs;
}

async function fetchMyJobMag() {
  const listUrls = [
    "https://www.myjobmag.com/jobs-by-type/remote",
    "https://www.myjobmag.com/jobs-by-type/remote/2",
    "https://www.myjobmag.com/search/jobs?q=virtual+assistant",
    "https://www.myjobmag.com/search/jobs?q=intern",
    "https://www.myjobmag.com/search/jobs?q=graduate+trainee",
    "https://www.myjobmag.com/search/jobs?q=work+from+home",
  ];
  const listed = [];
  for (const url of listUrls) {
    try {
      const html = await fetchText(url, { accept: "text/html" });
      listed.push(...parseMyJobMagList(html));
    } catch {
      // Skip a failed listing page.
    }
  }

  const unique = [];
  const seen = new Set();
  for (const item of listed) {
    if (seen.has(item.href)) continue;
    seen.add(item.href);
    unique.push(item);
  }

  const details = await mapPool(unique.slice(0, 36), 4, async (item) => {
    try {
      const html = await fetchText(`https://www.myjobmag.com${item.href}`, {
        timeout: DETAIL_TIMEOUT_MS,
        accept: "text/html",
      });
      const posting = extractJsonLd(html).find((node) => node && node["@type"] === "JobPosting");
      const titleMatch = item.titleLine.match(/^(.*) at (.*)$/i);
      const descMatch =
        html.match(/<div class="job-details">([\s\S]*?)<\/div>/i) ||
        html.match(/class="job-details">([\s\S]*?)(?:<div class="mag-b"|<h2)/i);
      const description = posting?.description || (descMatch ? descMatch[1] : html);
      const salaryMatch = stripHtml(description).match(/Salary:\s*([^\n]+)/i);
      const plain = stripHtml(description);
      const remote =
        posting?.jobLocationType === "TELECOMMUTE" ||
        REMOTE_RE.test(`${item.titleLine}\n${plain}\n${html.slice(0, 2500)}`);
      const locality =
        posting?.jobLocation?.[0]?.address?.addressLocality ||
        posting?.jobLocation?.address?.addressLocality ||
        "";
      let location = posting?.applicantLocationRequirements?.name || "Nigeria";
      if (remote && /nigeria/i.test(location)) location = `Remote, ${location}`;
      else if (locality) location = `${locality}, Nigeria`;
      if (/location:\s*remote[^\n]{0,40}nigeria/i.test(plain) || /remote,\s*nigeria/i.test(plain)) {
        location = "Remote, Nigeria";
      }
      return {
        source: "myjobmag",
        sourceIsRemoteBoard: posting?.jobLocationType === "TELECOMMUTE",
        remote,
        forceOnsite: posting?.jobLocationType && posting.jobLocationType !== "TELECOMMUTE",
        title: posting?.title || (titleMatch ? titleMatch[1].trim() : item.titleLine),
        company:
          posting?.hiringOrganization?.name ||
          (titleMatch ? titleMatch[2].trim() : "Unknown company"),
        url: `https://www.myjobmag.com${item.href}`,
        location,
        description,
        postedAt: posting?.datePosted || new Date().toISOString(),
        salary: salaryMatch ? collapse(salaryMatch[1]) : "",
        categoryHint: item.titleLine,
        tags: [],
        level: "",
        contactText: stripHtml(html).slice(0, 4000),
      };
    } catch {
      return null;
    }
  });

  return details.filter(Boolean);
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  const nodes = [];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1]);
      if (Array.isArray(parsed)) nodes.push(...parsed);
      else if (parsed["@graph"]) nodes.push(...parsed["@graph"]);
      else nodes.push(parsed);
    } catch {
      // Ignore invalid JSON-LD.
    }
  }
  return nodes;
}

async function fetchJobberman() {
  const html = await fetchText("https://www.jobberman.com/jobs/remote", {
    accept: "text/html",
  });
  const links = [
    ...new Set(
      [...html.matchAll(/https:\/\/www\.jobberman\.com\/listings\/[a-z0-9-]+/gi)].map(
        (match) => match[0]
      )
    ),
  ].slice(0, 24);

  const details = await mapPool(links, 4, async (url) => {
    try {
      const page = await fetchText(url, {
        timeout: DETAIL_TIMEOUT_MS,
        accept: "text/html",
      });
      const posting = extractJsonLd(page).find((node) => node && node["@type"] === "JobPosting");
      if (!posting) return null;
      const pageTitle = (page.match(/<title>([^<]+)<\/title>/i) || [])[1] || "";
      const companyFromTitle = decodeEntities(pageTitle).match(/ at (.+?) \| Jobberman/i);
      const orgNode = extractJsonLd(page).find(
        (node) =>
          node &&
          node["@type"] === "Organization" &&
          node.name &&
          node.name !== "Jobberman Nigeria"
      );
      const salary = posting.baseSalary?.value
        ? formatSalary(
            posting.baseSalary.value.minValue || posting.baseSalary.value.value,
            posting.baseSalary.value.maxValue,
            posting.baseSalary.currency,
            posting.baseSalary.value.unitText
          )
        : "";
      const months = posting.experienceRequirements?.monthsOfExperience;
      const experienceNote =
        typeof months === "number" ? ` Required experience: ${months} months.` : "";
      return {
        source: "jobberman",
        sourceIsRemoteBoard: posting.jobLocationType === "TELECOMMUTE",
        remote: posting.jobLocationType === "TELECOMMUTE" || REMOTE_RE.test(page),
        forceOnsite: posting.jobLocationType && posting.jobLocationType !== "TELECOMMUTE",
        title: posting.title,
        company: companyFromTitle?.[1] || orgNode?.name || "Unknown company",
        url,
        location:
          posting.applicantLocationRequirements?.name ||
          (posting.jobLocationType === "TELECOMMUTE" ? "Nigeria" : "Nigeria"),
        description: `${posting.description || ""}${experienceNote}`,
        postedAt: posting.datePosted,
        salary,
        categoryHint: posting.occupationalCategory || posting.industry,
        tags: [posting.employmentType, posting.qualifications].filter(Boolean),
        level: posting.qualifications || "",
      };
    } catch {
      return null;
    }
  });

  return details.filter(Boolean);
}

async function fetchHotNigerianJobs() {
  const html = await fetchText("https://www.hotnigerianjobs.com/", { accept: "text/html" });
  const pairs = [
    ...html.matchAll(
      /<a href='(https:\/\/www\.hotnigerianjobs\.com\/hotjobs\/\d+\/[^']+)'>([^<]+)<\/a>/gi
    ),
  ].map((match) => ({ url: match[1], title: decodeEntities(match[2]) }));

  const unique = [];
  const seen = new Set();
  for (const item of pairs) {
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    unique.push(item);
  }

  const likely = unique.filter(
    (item) =>
      !RECAP_RE.test(item.title) &&
      !/hnjobs \(recap\)/i.test(item.title) &&
      /\b(remote|virtual|internship|intern|trainee|graduate|assistant|junior|work from home|wfh|coordinator)\b/i.test(
        item.title
      )
  );
  const pool = likely.slice(0, 20);

  const details = await mapPool(pool, 3, async (item) => {
    try {
      await sleep(150);
      const page = await fetchText(item.url, {
        timeout: DETAIL_TIMEOUT_MS,
        accept: "text/html",
      });
      const left =
        (page.match(/class="jobdetails_left_col"([\s\S]*?)(?:jobdetails_right_col|footerbox)/i) ||
          [])[1] || page;
      const text = stripHtml(left);
      const remote = REMOTE_RE.test(`${item.title}\n${text}`);
      if (!remote) return null;
      if (/\babuja\b/i.test(text) && !/\b(lagos|remote|work from home)\b/i.test(text)) return null;
      const company =
        item.title.replace(/\s+Job Recruitment.*$/i, "").replace(/\s+\(.*Positions\)\s*$/i, "").trim() ||
        "Unknown company";
      return {
        source: "hotnigerianjobs",
        sourceIsRemoteBoard: false,
        remote: true,
        title: item.title.replace(/\s+Job Recruitment.*$/i, "").trim() || item.title,
        company,
        url: item.url,
        location: /lagos/i.test(text) ? "Lagos, Nigeria" : "Nigeria",
        description: text.slice(0, 8000),
        postedAt: new Date().toISOString(),
        salary: "",
        categoryHint: item.title,
        tags: [],
        level: "",
        contactText: text.slice(0, 5000),
      };
    } catch {
      return null;
    }
  });

  return details.filter(Boolean);
}

const FETCHERS = [
  ["remotive", fetchRemotive],
  ["jobicy", fetchJobicy],
  ["arbeitnow", fetchArbeitnow],
  ["remoteok", fetchRemoteOk],
  ["himalayas", fetchHimalayas],
  ["wwr", fetchWwr],
  ["nomads", fetchNomads],
  ["myjobmag", fetchMyJobMag],
  ["jobberman", fetchJobberman],
  ["hotnigerianjobs", fetchHotNigerianJobs],
];

function watStamp(date = new Date()) {
  const wat = new Date(date.getTime() + 60 * 60 * 1000);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const day = wat.getUTCDate();
  const month = months[wat.getUTCMonth()];
  const year = wat.getUTCFullYear();
  const hours = String(wat.getUTCHours()).padStart(2, "0");
  const minutes = String(wat.getUTCMinutes()).padStart(2, "0");
  return `${day} ${month} ${year}, ${hours}:${minutes} WAT`;
}

async function runSource(id, fetcher) {
  const started = Date.now();
  try {
    const rawJobs = await fetcher();
    const kept = [];
    for (const raw of rawJobs) {
      const normalized = normalizeJob(raw);
      if (normalized) kept.push(normalized);
    }
    return {
      id,
      name: SOURCE_META[id].name,
      homepage: SOURCE_META[id].homepage,
      ok: true,
      fetched: rawJobs.length,
      kept: kept.length,
      ms: Date.now() - started,
      jobs: kept,
    };
  } catch (error) {
    return {
      id,
      name: SOURCE_META[id].name,
      homepage: SOURCE_META[id].homepage,
      ok: false,
      fetched: 0,
      kept: 0,
      ms: Date.now() - started,
      error: error?.name === "AbortError" ? "timeout" : String(error.message || error),
      jobs: [],
    };
  }
}

async function main() {
  const results = [];
  for (const [id, fetcher] of FETCHERS) {
    const result = await runSource(id, fetcher);
    results.push(result);
    const status = result.ok ? "ok" : `skip (${result.error})`;
    console.log(
      `${result.name}: ${status}; fetched ${result.fetched}, kept ${result.kept} (${result.ms}ms)`
    );
  }

  const jobs = dedupe(results.flatMap((result) => result.jobs)).sort((a, b) => {
    return new Date(b.postedAt) - new Date(a.postedAt);
  });

  const now = new Date();
  const payload = {
    updatedAt: now.toISOString(),
    updatedAtWat: watStamp(now),
    sources: results.map(({ jobs: _jobs, ...summary }) => summary),
    jobs,
  };

  await mkdir(dirname(OUT_PATH), { recursive: true });
  await writeFile(OUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`Wrote ${jobs.length} jobs to ${OUT_PATH}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
