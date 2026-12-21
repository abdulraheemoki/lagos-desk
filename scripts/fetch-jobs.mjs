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
const TIMEOUT_MS = 20000;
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
  "tinyboards.co",
  "anonymous.com",
];

const BLOCKED_EMAIL_LOCAL = /^(noreply|no-reply|privacy|support|abuse|dmca|webmaster)$/i;
const BOARD_PHONE_DIGITS = new Set(["2348139859999", "2348097202945", "08139859999", "08097202945"]);

const ENTRY_TITLE_RE =
  /\b(intern(?:ship)?|graduate(?:\s+trainee)?|trainee|junior|jr\.?|assistant|coordinator|associate|apprentice|entry[-\s]?level|fresher|fresh\s+graduate|nysc|no\s+experience|will\s+train|customer\s+support|customer\s+service|resolution\s+officer|virtual\s+assistant|admin(?:istrative)?\s+assistant|social\s+media|content\s+(?:writer|assistant)|marketing\s+assistant|data\s+entry|community\s+moderator|research\s+assistant|sales\s+representative|appointment\s+setting|phone\s+sales|cold\s+caller|sdr|bdr|operations\s+associate|support\s+specialist|chat\s+support|customer\s+relations)\b/i;

const NON_BEGINNER_TITLE_RE =
  /\b(experienced|medical doctor|physician|general counsel|counsel|attorney|lawyer|consultant|strategist)\b/i;

const ENTRY_TEXT_RE =
  /\b(intern(?:ship)?|graduate\s+trainee|trainee|junior|entry[-\s]?level|fresher|fresh\s+graduate|nysc|no\s+experience(?:\s+required)?|0\s*[-–to]+\s*[12]\s+years?|1\s*[-–to]+\s*2\s+years?|zero\s+experience|training\s+(?:is\s+)?provided|will\s+train|we\s+will\s+train|full\s+training|training\s+provided|student[-\s]?friendly|recent\s+graduate)\b/i;

const TRAINING_RE =
  /\b(training\s+(?:is\s+)?provided|will\s+train|we\s+will\s+train|full\s+training|structured\s+training|no\s+experience(?:\s+required)?|without\s+prior\s+(?:professional\s+)?experience|0\s*[-–to]+\s*[12]\s+years?|fresh\s+graduate|graduate\s+trainee|intern(?:ship)?|student[-\s]?friendly)\b/i;

const SENIOR_TITLE_RE =
  /\b(senior|sr\.?|staff|principal|lead|manager|head\s+of|director|vp|vice\s+president|chief|architect)\b/i;

const LEAD_GEN_RE = /\blead\s+generation\b/i;

const EXPERIENCE_3PLUS_RE =
  /(?:(?:minimum|min\.?|at\s+least|over|more\s+than)\s+)?(?:[3-9]|[1-9]\d)\s*\+?\s*(?:\+|plus)?\s*(?:years?|yrs?)\b|(?:[3-9]|[1-9]\d)\s*[-–to]+\s*(?:[4-9]|[1-9]\d)\s*(?:years?|yrs?)/i;

const RECAP_RE =
  /\b(recap|weekly recap|job opportunities roundup|latest graduate & management trainee)\b/i;

const US_ONLY_TITLE_RE =
  /\b(us[-\s]?remote|usa only|us only|united states only|uk only|canada only|us\/ca|uk\s*&\s*ireland)\b/i;

const TITLE_REGION_RESTRICT_RE =
  /\b(usa|u\.s\.a?|united states|canada|uk|united kingdom|dach|latam|apac|australia|japan|poland|mexico|brazil|philippines|germany|netherlands|chile|argentina|colombia|türkiye|turkey|europe|francophone)\b/i;

const DESC_REGION_RESTRICT_RE =
  /\b(location:\s*remote\s*[\/–-]\s*(?:colombia|chile|argentina|brazil|mexico|türkiye|turkey|europe)|remote\s*[–-]\s*europe|located in (?:est|cst|pst|edt|cdt|pdt)|east or central us|headquarters:\s*(?:remote\s*-\s*)?(?:usa|united states|colombia|chile|argentina|türkiye|turkey)|francophone countries)\b/i;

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
  /\b(worldwide|world\s*wide|anywhere(?:\s+in\s+the\s+world)?|work\s+from\s+anywhere|global(?:ly)?|no\s+location\s+restriction|any\s+country)\b/i;

const NIGERIA_RE = /\b(lagos|nigeria|nigerian|west\s+africa)\b/i;
const AFRICA_EMEA_RE = /\b(africa|african|emea|west\s+africa|sub[-\s]?saharan)\b/i;
const GMT_WAT_RE =
  /\b(wat|west\s+africa\s+time|gmt(?:\s*[+-]\s*0)?|utc(?:\s*[+-]\s*0|\s*[+-]\s*1)?)\b/i;

const EXCLUDE_REGION_RE =
  /\b(usa\s+only|us\s+only|united\s+states\s+only|uk\s+only|united\s+kingdom\s+only|eu\s+only|europe\s+only|canada\s+only|australia\s+only|latam\s+only|latin\s+america\s+only|apac\s+only|asia\s+only|north\s+america\s+only)\b/i;

const US_AUTH_RE =
  /\b(must\s+(?:be\s+)?(?:authorized|eligible)\s+to\s+work\s+in\s+the\s+(?:us|usa|united\s+states)|us\s+work\s+authorization|green\s+card|uscis)\b/i;

const NON_WAT_TZ_ONLY_RE =
  /\b((?:us|usa|eastern|pacific|central|mountain)\s+time(?:zone)?s?\s+only|must\s+(?:work|overlap|reside).{0,20}(?:pst|pdt|est|edt|cst|mst)|(?:pst|pdt|est|edt)\s+only)\b/i;

const COUNTRY_HINTS = [
  "united states",
  "usa",
  "u.s.",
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
  "nigeria",
  "lagos",
];

const SCOPE_RANK = {
  "Lagos / Nigeria Remote": 0,
  "Africa / EMEA Remote": 1,
  "Worldwide Remote": 2,
};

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
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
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
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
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

function normalizeNgPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("234") && digits.length === 13) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `+234${digits.slice(1)}`;
  if (digits.length === 10 && /^(70|80|81|90|91)/.test(digits)) return `+234${digits}`;
  return "";
}

function decodeCloudflareEmail(hex) {
  const value = String(hex || "").trim();
  if (!/^[0-9a-f]+$/i.test(value) || value.length < 4) return "";
  const key = parseInt(value.slice(0, 2), 16);
  let email = "";
  for (let i = 2; i < value.length; i += 2) {
    email += String.fromCharCode(parseInt(value.slice(i, i + 2), 16) ^ key);
  }
  return email;
}

function decodeContactHtml(raw) {
  let html = String(raw || "");
  html = html.replace(
    /<(?:span|a)[^>]*(?:data-cfemail=["']([0-9a-f]+)["']|href=["'][^"']*email-protection#([0-9a-f]+))[^>]*>[\s\S]*?<\/(?:span|a)>/gi,
    (_, hexA, hexB) => decodeCloudflareEmail(hexA || hexB)
  );
  html = html.replace(/data-cfemail=["']([0-9a-f]+)["']/gi, (_, hex) => decodeCloudflareEmail(hex));
  html = html.replace(/\/cdn-cgi\/l\/email-protection#([0-9a-f]+)/gi, (_, hex) => decodeCloudflareEmail(hex));
  html = decodeEntities(html)
    .replace(/&#0*64;|&#x0*40;|&commat;/gi, "@")
    .replace(/\[at\]|\(at\)/gi, "@")
    .replace(/\[dot\]|\(dot\)/gi, ".");
  return html;
}

function isBlockedEmail(email) {
  const value = String(email || "").toLowerCase();
  const [local, domain] = value.split("@");
  if (!local || !domain) return true;
  if (/\.(png|jpe?g|gif|webp|svg|css|js)$/i.test(domain) || /\.(png|jpe?g|gif|webp|svg)$/i.test(value)) {
    return true;
  }
  if (BLOCKED_EMAIL_LOCAL.test(local)) return true;
  return BOARD_EMAIL_BLOCKLIST.some(
    (blocked) => domain === blocked || domain.endsWith(`.${blocked}`)
  );
}

function extractApplySubject(text) {
  const source = String(text || "");
  const patterns = [
    /using\s+[“"']([^“"']{2,80})[”"']\s+as the subject/i,
    /subject(?:\s+line)?\s*[:\-]\s*[“"']?([^“"'\n.]{2,80})/i,
    /with\s+(?:the\s+)?subject\s+[“"']([^“"']{2,80})[”"']/i,
  ];
  for (const pattern of patterns) {
    const match = source.match(pattern);
    if (match) return collapse(decodeEntities(match[1]));
  }
  return "";
}

function looksLikeSalary(value) {
  const text = collapse(decodeEntities(value || ""));
  if (!text || text.length > 48) return false;
  if (/[{}<>]|salary benchmarks|location_id|publicised/i.test(text)) return false;
  return /(?:₦|N|NGN|USD|\$)\s*\d|\d[\d,]*\s*(?:\/\s*)?(?:month|monthly|year|hour)/i.test(text);
}

function extractSalaryHint(text) {
  const match = String(text || "").match(
    /Salary\s*[:\-]?\s*((?:₦|N|NGN|USD|\$)?\s*\d[\d,]*(?:\s*[–-]\s*(?:₦|N|NGN|USD|\$)?\s*\d[\d,]*)?\s*(?:\/\s*)?(?:month|monthly|year|hour)?)/i
  );
  const value = match ? collapse(decodeEntities(match[1])) : "";
  return looksLikeSalary(value) ? value : "";
}

function extractClosingDate(text) {
  const match = String(text || "").match(
    /(?:application\s+)?closing date\s*[:\-]?\s*([0-9]{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s*,?\s*[0-9]{4}|[0-9]{1,2}[\/\-.][0-9]{1,2}[\/\-.][0-9]{2,4})/i
  );
  return match ? collapse(match[1]) : "";
}

function extractContacts(raw) {
  const decoded = decodeContactHtml(raw);
  const withoutScripts = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ");
  const text = `${withoutScripts}\n${stripHtml(withoutScripts)}`;

  const emails = new Set();
  for (const match of withoutScripts.matchAll(/mailto:([^"'?\s>]+)/gi)) {
    emails.add(decodeURIComponent(match[1]).replace(/[.,;:]+$/, "").toLowerCase());
  }
  for (const match of text.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)) {
    emails.add(match[0].replace(/[.,;:]+$/, "").toLowerCase());
  }

  const phones = new Set();
  const whatsapp = new Set();
  for (const match of withoutScripts.matchAll(
    /(?:https?:\/\/)?(?:wa\.me\/|api\.whatsapp\.com\/send\?phone=)(\+?\d{10,15})/gi
  )) {
    const digits = match[1].replace(/\D/g, "");
    if (digits && !BOARD_PHONE_DIGITS.has(digits)) {
      whatsapp.add(normalizeNgPhone(digits) || `+${digits}`);
    }
  }
  for (const match of withoutScripts.matchAll(/tel:([+\d\s()-]{8,20})/gi)) {
    const normalized = normalizeNgPhone(match[1]) || match[1].replace(/[^\d+]/g, "");
    if (normalized) phones.add(normalized);
  }
  const phoneMatches = text.match(
    /(?:\+?234|0)(?:70|80|81|90|91)[\s-]?\d{3}[\s-]?\d{4}\b|\+234[\s-]?\d{3}[\s-]?\d{3}[\s-]?\d{4}/g
  );
  for (const rawPhone of phoneMatches || []) {
    const digits = rawPhone.replace(/\D/g, "");
    if (BOARD_PHONE_DIGITS.has(digits) || BOARD_PHONE_DIGITS.has(rawPhone.replace(/\D/g, ""))) continue;
    const normalized = normalizeNgPhone(rawPhone);
    if (normalized) phones.add(normalized);
  }
  if (/\bwhats?app\b/i.test(text)) {
    for (const phone of phones) whatsapp.add(phone);
  }

  return {
    emails: [...emails].filter((email) => !isBlockedEmail(email)),
    phones: [...phones].filter((phone) => !BOARD_PHONE_DIGITS.has(String(phone).replace(/\D/g, ""))),
    whatsapp: [...whatsapp].filter((phone) => !BOARD_PHONE_DIGITS.has(String(phone).replace(/\D/g, ""))),
    applySubject: extractApplySubject(text),
  };
}

function hasSeniorTitle(title) {
  return SENIOR_TITLE_RE.test(String(title || "").replace(LEAD_GEN_RE, " "));
}

function requiresThreePlusYears(text) {
  const source = String(text || "");
  if (!EXPERIENCE_3PLUS_RE.test(source)) return false;
  return (
    /(?:experience|experienced|minimum|at least|require[sd]?|must have).{0,40}(?:[3-9]|[1-9]\d)\s*\+?\s*(?:years?|yrs?)/i.test(
      source
    ) ||
    /(?:[3-9]|[1-9]\d)\s*\+?\s*(?:years?|yrs?).{0,30}(?:experience|required)/i.test(source) ||
    /at least\s+[3-9]\s*yrs?\b/i.test(source) ||
    /(?:you have|must have|requires?|minimum of)\s+[3-9]\+?\s*(?:years?|yrs?)/i.test(source) ||
    (/\b[3-9]\+\s*(?:years?|yrs?)\b/i.test(source) &&
      !/\b(?:over|for)\s+[3-9]\+\s*(?:years?|yrs?)\b/i.test(source))
  );
}

function isEntryLevel(job) {
  const title = job.title || "";
  const text = `${title}\n${job.descriptionText || ""}`;
  if (hasSeniorTitle(title)) return false;
  if (NON_BEGINNER_TITLE_RE.test(title)) return false;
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
    /(senior|director|manager|lead|principal|staff)/.test(level) &&
    !/(entry|junior|intern|graduate|trainee)/.test(level)
  ) {
    return false;
  }

  if (ENTRY_TITLE_RE.test(title)) return true;
  if (ENTRY_TEXT_RE.test(text)) return true;
  if (
    /(entry|junior|intern|graduate|trainee|apprentice|student)/i.test(level) &&
    ENTRY_TITLE_RE.test(`${title} ${job.categoryHint || ""}`)
  ) {
    return true;
  }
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
  const head = `${title}\n${location}\n${description.slice(0, 700)}`;

  if (RECAP_RE.test(title) || RECAP_RE.test(description.slice(0, 240))) return null;
  if (US_ONLY_TITLE_RE.test(title) || US_ONLY_TITLE_RE.test(location)) return null;
  if (DESC_REGION_RESTRICT_RE.test(head) && !NIGERIA_RE.test(head)) return null;
  if (NON_ENGLISH_ROLE_RE.test(`${title}\n${description.slice(0, 400)}`)) return null;
  if (CLOSED_AUDIENCE_RE.test(description)) return null;
  if (FIELD_ONSITE_RE.test(`${title}\n${description}`)) return null;
  if (/\bin-person\b/i.test(description) && /\b(demo|demonstration|visit|onboard schools|across nigeria)\b/i.test(description)) {
    return null;
  }
  if (
    /\b(classroom|in[-\s]?person|on[-\s]?site|work from (?:the )?office)\b/i.test(description) &&
    !REMOTE_RE.test(blob)
  ) {
    return null;
  }
  if (/\babuja\b/i.test(title) && !/\blagos\b/i.test(`${title} ${location}`)) return null;
  if (
    /\bhybrid\b/i.test(`${title} ${location} ${description}`) &&
    /\b(office|on[-\s]?site)\b/i.test(description)
  ) {
    return null;
  }
  if (ONSITE_ONLY_RE.test(blob) && !REMOTE_RE.test(blob)) return null;
  if (job.forceOnsite) return null;
  if (EXCLUDE_REGION_RE.test(`${location}\n${title}`)) return null;
  if (US_AUTH_RE.test(blob) && !NIGERIA_RE.test(blob) && !WORLDWIDE_RE.test(location)) return null;
  if (NON_WAT_TZ_ONLY_RE.test(head) && !NIGERIA_RE.test(head) && !WORLDWIDE_RE.test(location)) {
    return null;
  }

  const remoteHit =
    job.remote === true ||
    REMOTE_RE.test(`${title}\n${location}\n${description}`) ||
    job.sourceIsRemoteBoard;
  if (!remoteHit) return null;

  const nigeriaHit =
    NIGERIA_RE.test(`${location}\n${title}`) ||
    (/\bnigeria\b/i.test(description.slice(0, 500)) &&
      (REMOTE_RE.test(blob) ||
        ["myjobmag", "jobberman", "hotnigerianjobs"].includes(job.source)));
  if (
    TITLE_REGION_RESTRICT_RE.test(title) &&
    !NIGERIA_RE.test(title) &&
    !WORLDWIDE_RE.test(title) &&
    !AFRICA_EMEA_RE.test(title)
  ) {
    return null;
  }

  if (nigeriaHit) return "Lagos / Nigeria Remote";

  const listedCountries = mentionsCountryList(location);
  const nigeriaListed = listedCountries.some((c) => c === "nigeria" || c === "lagos");
  if (nigeriaListed) return "Lagos / Nigeria Remote";

  const africaHit = AFRICA_EMEA_RE.test(location) || GMT_WAT_RE.test(location);
  const worldwideHit =
    WORLDWIDE_RE.test(location) ||
    WORLDWIDE_RE.test(title) ||
    /^(remote|anywhere|worldwide|global)?$/i.test(location);

  if (
    TITLE_REGION_RESTRICT_RE.test(title) &&
    !NIGERIA_RE.test(title) &&
    !WORLDWIDE_RE.test(title) &&
    !AFRICA_EMEA_RE.test(title)
  ) {
    return null;
  }

  const onlyRestrictedCountries =
    listedCountries.length > 0 && !nigeriaListed && !africaHit && !worldwideHit;
  if (onlyRestrictedCountries) return null;

  if (
    /^(usa|us|united states|uk|united kingdom|canada|australia|europe|eu|latam|latin america|apac|asia|germany|south africa|kenya|ghana)$/i.test(
      location.trim()
    )
  ) {
    return null;
  }

  if (africaHit && !EXCLUDE_REGION_RE.test(location)) return "Africa / EMEA Remote";
  if (worldwideHit && listedCountries.length === 0) return "Worldwide Remote";
  if (/\bemea\b/i.test(location) && !/\beurope only\b/i.test(location)) {
    return "Africa / EMEA Remote";
  }
  if (GMT_WAT_RE.test(location) && listedCountries.length === 0) {
    return "Africa / EMEA Remote";
  }

  if (
    job.sourceIsRemoteBoard &&
    (!location || /^(remote|anywhere|worldwide|global)$/i.test(location)) &&
    !EXCLUDE_REGION_RE.test(head)
  ) {
    if (AFRICA_EMEA_RE.test(description.slice(0, 500))) return "Africa / EMEA Remote";
    if (
      !/\b(united states only|usa only|uk only|canada only|europe only|must be located in the (?:us|usa|united states|uk|united kingdom))\b/i.test(
        head
      )
    ) {
      return "Worldwide Remote";
    }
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
      /\b(customer support|customer service|customer success|helpdesk|help desk|chat support|technical support|community specialist|community moderator)\b/
    )
  ) {
    return "Customer Support";
  }
  if (pick(/\b(social media|marketing|seo|content creator|community manager|growth|advertising)\b/)) {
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
  if (pick(/\b(sales|sdr|bdr|business development|account executive|operations|ops|recruit)\b/)) {
    return "Sales & Ops";
  }
  return "Sales & Ops";
}

function cleanCompanyUrl(value) {
  const url = String(value || "").trim();
  if (!/^https?:\/\//i.test(url)) return "";
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    const blocked = [
      "myjobmag.com",
      "jobberman.com",
      "hotnigerianjobs.com",
      "remotive.com",
      "jobicy.com",
      "arbeitnow.com",
      "remoteok.com",
      "himalayas.app",
      "weworkremotely.com",
      "workingnomads.com",
      "linkedin.com",
      "ringier.com",
    ];
    if (blocked.some((item) => host === item || host.endsWith(`.${item}`))) return "";
    return url;
  } catch {
    return "";
  }
}

function readableText(raw) {
  return collapse(stripHtml(decodeContactHtml(raw)));
}

function normalizeJob(raw) {
  const descriptionText = readableText(raw.description || raw.descriptionText || raw.contactHtml || "");
  const job = {
    ...raw,
    title: collapse(decodeEntities(raw.title || "")),
    company: collapse(decodeEntities(raw.company || "Unknown company")),
    descriptionText,
    location: collapse(decodeEntities(raw.location || "")),
  };
  if (!job.title || !job.url || !/^https?:\/\//i.test(job.url)) return null;
  if (descriptionText.length < 60) return null;

  const locationScope = classifyLocation(job);
  if (!locationScope) return null;
  if (!isEntryLevel(job)) return null;

  const rawContactSource = `${raw.contactHtml || ""}\n${raw.description || ""}\n${raw.contactText || ""}`;
  const extracted = extractContacts(rawContactSource);
  const contacts = {
    emails: extracted.emails,
    phones: extracted.phones,
    whatsapp: extracted.whatsapp,
  };
  const applySubject = raw.applySubject || extracted.applySubject || "";
  const existingSalary = collapse(decodeEntities(job.salary || ""));
  const salary =
    existingSalary &&
    /\d/.test(existingSalary) &&
    existingSalary.length <= 60 &&
    !/[{}<>]|benchmarks|location_id|publicised/i.test(existingSalary)
      ? existingSalary
      : extractSalaryHint(rawContactSource) || "";
  const closingDate = raw.closingDate || extractClosingDate(rawContactSource) || "";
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
    companyUrl: cleanCompanyUrl(job.companyUrl),
    salary,
    closingDate,
    applySubject,
    description: job.descriptionText,
    excerpt: job.descriptionText.slice(0, 280),
    contacts,
    trainingOrNoExp: TRAINING_RE.test(`${job.title}\n${job.descriptionText}`),
    tags: Array.isArray(job.tags) ? job.tags.slice(0, 12).map(String) : [],
  };
}

function dedupe(jobs) {
  const seen = new Set();
  const out = [];
  for (const job of jobs) {
    const key = `${job.title.toLowerCase()}|${job.company.toLowerCase()}`;
    const urlKey = job.url.replace(/[?#].*$/, "").toLowerCase();
    if (seen.has(key) || seen.has(urlKey)) continue;
    seen.add(key);
    seen.add(urlKey);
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
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, worker));
  return results;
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
    const readAll = (tag) =>
      [...body.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi"))].map((match) =>
        decodeEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim()
      );
    items.push({ body, read, readAll });
  }
  return items;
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
  for (let i = 0; i < 5; i++) {
    const url = cursor
      ? `https://jobicy.com/api/v2/remote-jobs?count=100&cursor=${encodeURIComponent(cursor)}`
      : "https://jobicy.com/api/v2/remote-jobs?count=100";
    const data = await fetchJson(url);
    pages.push(...(data.jobs || []));
    if (!data.hasMore || !data.nextCursor) break;
    cursor = data.nextCursor;
  }
  for (const extra of [
    "https://jobicy.com/api/v2/remote-jobs?count=100&geo=anywhere",
    "https://jobicy.com/api/v2/remote-jobs?count=100&geo=emea",
    "https://jobicy.com/api/v2/remote-jobs?count=100&industry=customer-support",
  ]) {
    try {
      const data = await fetchJson(extra);
      pages.push(...(data.jobs || []));
    } catch {
      // Optional query.
    }
  }
  try {
    const xml = await fetchText("https://jobicy.com/feed/job_feed", {
      accept: "application/rss+xml, application/xml, text/xml, */*",
    });
    for (const item of parseRssItems(xml)) {
      pages.push({
        jobTitle: item.read("title"),
        companyName: item.read("dc:creator") || item.read("author") || "Unknown company",
        url: item.read("link"),
        jobGeo: item.read("region") || item.read("location") || "",
        jobDescription: item.read("content:encoded") || item.read("description"),
        pubDate: item.read("pubDate"),
        jobLevel: "",
        jobIndustry: item.readAll("category"),
        jobType: [],
      });
    }
  } catch {
    // RSS is optional.
  }

  const seen = new Set();
  return pages
    .filter((job) => {
      const key = job.url || job.jobTitle;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((job) => ({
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
  for (let page = 1; page <= 5; page++) {
    const data = await fetchJson(`https://www.arbeitnow.com/api/job-board-api?page=${page}`);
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
      location: job.location || "",
      description: job.description,
      postedAt: job.date || job.epoch,
      salary: formatSalary(job.salary_min, job.salary_max, "USD", "year"),
      categoryHint: (job.tags || []).join(" "),
      tags: job.tags || [],
      level: (job.tags || []).join(" "),
    }));
}

function mapHimalayasJob(job) {
  const restrictions = Array.isArray(job.locationRestrictions)
    ? job.locationRestrictions.join(", ")
    : job.locationRestriction || "";
  const worldwide = !restrictions;
  return {
    source: "himalayas",
    sourceIsRemoteBoard: true,
    remote: true,
    title: job.title,
    company: job.companyName,
    url: job.applicationLink || job.guid || job.link,
    location: worldwide ? "Worldwide" : restrictions,
    description: job.description || job.excerpt || job.content,
    postedAt: job.pubDate,
    salary: formatSalary(job.minSalary, job.maxSalary, job.currency, job.salaryPeriod),
    categoryHint: [...(job.categories || []), ...(job.parentCategories || [])].join(" "),
    tags: job.categories || [],
    level: Array.isArray(job.seniority) ? job.seniority.join(" ") : job.seniority,
  };
}

async function fetchHimalayas() {
  const collected = [];
  let cursor = "";
  for (let i = 0; i < 8; i++) {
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
    "africa remote",
    "graduate trainee",
    "intern nigeria",
    "junior assistant",
    "customer support",
    "virtual assistant",
    "data entry",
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
      // Keep going if one search fails.
    }
  }

  try {
    const xml = await fetchText("https://himalayas.app/jobs/rss", {
      accept: "application/rss+xml, application/xml, text/xml, */*",
    });
    for (const item of parseRssItems(xml)) {
      const locations = item.readAll("himalayasJobs:locationRestriction");
      collected.push({
        title: item.read("title"),
        companyName: item.read("himalayasJobs:companyName") || "Unknown company",
        applicationLink: item.read("link"),
        guid: item.read("guid"),
        locationRestrictions: locations,
        description: item.read("content:encoded") || item.read("description"),
        pubDate: item.read("pubDate"),
        categories: item.readAll("category"),
        seniority: "",
      });
    }
  } catch {
    // RSS is optional.
  }

  return collected.map(mapHimalayasJob);
}

async function fetchWwr() {
  const feeds = [
    "https://weworkremotely.com/remote-jobs.rss",
    "https://weworkremotely.com/categories/remote-customer-support-jobs.rss",
    "https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss",
    "https://weworkremotely.com/categories/remote-design-jobs.rss",
    "https://weworkremotely.com/categories/remote-management-and-finance-jobs.rss",
  ];
  const jobs = [];
  const seen = new Set();
  for (const feed of feeds) {
    try {
      const xml = await fetchText(feed, {
        accept: "application/rss+xml, application/xml, text/xml, */*",
      });
      for (const item of parseRssItems(xml)) {
        const link = (item.read("link") || item.read("guid")).split("?")[0];
        if (!link || seen.has(link)) continue;
        seen.add(link);
        const rawTitle = item.read("title");
        const [company, ...rest] = rawTitle.split(":");
        jobs.push({
          source: "wwr",
          sourceIsRemoteBoard: true,
          remote: true,
          title: rest.length ? rest.join(":").trim() : rawTitle,
          company: rest.length ? company.trim() : "Unknown company",
          url: link,
          location: item.read("region") || item.read("country") || "Anywhere in the World",
          description: item.read("description"),
          postedAt: item.read("pubDate"),
          salary: "",
          categoryHint: item.read("category"),
          tags: [item.read("category"), item.read("type"), item.read("skills")].filter(Boolean),
          level: item.read("type"),
        });
      }
    } catch {
      // Skip a failed category feed.
    }
  }
  return jobs;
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
    jobs.push({ href: match[1], titleLine: decodeEntities(match[2]) });
  }
  return jobs;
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

async function fetchMyJobMag() {
  const listUrls = [
    "https://www.myjobmag.com/jobs-by-type/remote",
    "https://www.myjobmag.com/jobs-by-type/remote/2",
    "https://www.myjobmag.com/jobs-by-type/remote/3",
    "https://www.myjobmag.com/jobs-by-type/remote/4",
    "https://www.myjobmag.com/jobs-by-type/remote/5",
    "https://www.myjobmag.com/jobs-by-type/remote/6",
    "https://www.myjobmag.com/jobs-by-type/remote/7",
    "https://www.myjobmag.com/jobs-by-type/remote/8",
    "https://www.myjobmag.com/jobs-by-type/remote/9",
    "https://www.myjobmag.com/jobs-by-type/remote/10",
    "https://www.myjobmag.com/search/jobs?q=virtual+assistant",
    "https://www.myjobmag.com/search/jobs?q=intern",
    "https://www.myjobmag.com/search/jobs?q=remote+intern",
    "https://www.myjobmag.com/search/jobs?q=graduate+trainee",
    "https://www.myjobmag.com/search/jobs?q=customer+service+remote",
    "https://www.myjobmag.com/search/jobs?q=data+entry",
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

  const details = await mapPool(unique.slice(0, 150), 5, async (item) => {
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
      const applyMatch =
        html.match(/Method of Application([\s\S]*?)(?:Never pay|class="job-details"|$)/i) ||
        html.match(/How to Apply([\s\S]*?)(?:Never pay|$)/i);
      const description = `${posting?.description || (descMatch ? descMatch[1] : html)}\n${applyMatch ? applyMatch[0] : ""}`;
      const plain = readableText(description);
      const remote =
        posting?.jobLocationType === "TELECOMMUTE" ||
        REMOTE_RE.test(`${item.titleLine}\n${plain}`);
      const locality =
        posting?.jobLocation?.[0]?.address?.addressLocality ||
        posting?.jobLocation?.address?.addressLocality ||
        "";
      let location = posting?.applicantLocationRequirements?.name || "Nigeria";
      if (remote && /nigeria/i.test(String(location))) location = `Remote, ${location}`;
      else if (locality) location = `${locality}, Nigeria`;
      const salaryMatch = plain.match(/Salary:\s*([^\n]+)/i);
      return {
        source: "myjobmag",
        sourceIsRemoteBoard: posting?.jobLocationType === "TELECOMMUTE",
        remote,
        forceOnsite: posting?.jobLocationType && posting.jobLocationType !== "TELECOMMUTE",
        title: posting?.title || (titleMatch ? titleMatch[1].trim() : item.titleLine),
        company:
          posting?.hiringOrganization?.name ||
          (titleMatch ? titleMatch[2].trim() : "Unknown company"),
        companyUrl: posting?.hiringOrganization?.url || posting?.hiringOrganization?.sameAs || "",
        url: `https://www.myjobmag.com${item.href}`,
        location,
        description,
        postedAt: posting?.datePosted || new Date().toISOString(),
        salary: salaryMatch && looksLikeSalary(salaryMatch[1]) ? collapse(decodeEntities(salaryMatch[1])) : extractSalaryHint(plain),
        closingDate: extractClosingDate(plain),
        categoryHint: item.titleLine,
        tags: [],
        level: posting?.qualifications || "",
        contactHtml: html,
        contactText: plain,
      };
    } catch {
      return null;
    }
  });

  return details.filter(Boolean);
}

async function fetchJobberman() {
  const listUrls = [
    "https://www.jobberman.com/jobs/remote",
    "https://www.jobberman.com/jobs/remote?page=2",
    "https://www.jobberman.com/jobs/remote?page=3",
    "https://www.jobberman.com/jobs/remote?page=4",
    "https://www.jobberman.com/jobs/remote?page=5",
    "https://www.jobberman.com/jobs/remote?page=6",
    "https://www.jobberman.com/jobs/remote?page=7",
    "https://www.jobberman.com/jobs/remote?page=8",
    "https://www.jobberman.com/jobs?q=intern",
    "https://www.jobberman.com/jobs?q=graduate+trainee",
    "https://www.jobberman.com/jobs?q=virtual+assistant",
  ];
  const links = [];
  const seen = new Set();
  for (const url of listUrls) {
    try {
      const html = await fetchText(url, { accept: "text/html" });
      for (const link of html.matchAll(/https:\/\/www\.jobberman\.com\/listings\/[a-z0-9-]+/gi)) {
        if (seen.has(link[0])) continue;
        seen.add(link[0]);
        links.push(link[0]);
      }
    } catch {
      // Skip a failed listing page.
    }
  }

  const details = await mapPool(links.slice(0, 110), 5, async (url) => {
    try {
      const page = await fetchText(url, { timeout: DETAIL_TIMEOUT_MS, accept: "text/html" });
      const posting = extractJsonLd(page).find((node) => node && node["@type"] === "JobPosting");
      if (!posting) return null;
      const pageTitle = (page.match(/<title>([^<]+)<\/title>/i) || [])[1] || "";
      const companyFromTitle = decodeEntities(pageTitle).match(/ at (.+?) \| Jobberman/i);
      const hiringId = posting.hiringOrganization?.["@id"] || posting.hiringOrganization?.id;
      const orgNode = extractJsonLd(page).find(
        (node) =>
          node &&
          node["@type"] === "Organization" &&
          ((hiringId && node["@id"] === hiringId) ||
            (node.name &&
              node.name !== "Jobberman Nigeria" &&
              node.name !== "Ringier" &&
              String(node["@id"] || "").includes("agency")))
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
        companyUrl: orgNode?.url || posting.hiringOrganization?.url || "",
        url,
        location: posting.applicantLocationRequirements?.name || "Nigeria",
        description: `${posting.description || ""}${experienceNote}`,
        postedAt: posting.datePosted,
        salary,
        contactHtml: `${posting.description || ""}\n${page}`,
        contactText: readableText(posting.description || ""),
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
  const pages = [
    "https://www.hotnigerianjobs.com/",
    "https://www.hotnigerianjobs.com/hotjobs/1010513/hnjobs-recap-remote-workathome-job-opportunities.html",
    "https://www.hotnigerianjobs.com/hotjobs/1010516/latest-graduate-management-trainee-job-recruitment.html",
  ];
  const listed = [];
  for (const url of pages) {
    try {
      const html = await fetchText(url, { accept: "text/html" });
      const pairs = [
        ...html.matchAll(
          /href=['"](https:\/\/www\.hotnigerianjobs\.com\/hotjobs\/\d+\/[^'"]+)['"][^>]*>([^<]+)</gi
        ),
      ];
      for (const match of pairs) {
        let title = decodeEntities(match[2]).trim();
        if (!title || /^click here to view details$/i.test(title) || /^\(0 comments\)$/i.test(title) || /^apply now$/i.test(title)) {
          title = decodeURIComponent(match[1].split("/").pop() || "")
            .replace(/\.html$/i, "")
            .replace(/-/g, " ");
        }
        listed.push({ url: match[1], title });
      }
    } catch {
      // Skip a failed HotNigerianJobs page.
    }
  }

  const unique = [];
  const seen = new Set();
  for (const item of listed) {
    if (seen.has(item.url) || RECAP_RE.test(item.title) || /hnjobs \(recap\)/i.test(item.title)) {
      continue;
    }
    seen.add(item.url);
    unique.push(item);
  }

  const likely = unique.filter(
    (item) =>
      /\b(remote|virtual|internship|intern|trainee|graduate|assistant|junior|work from home|wfh|coordinator|customer|support|data entry)\b/i.test(
        `${item.title} ${item.url}`
      )
  );

  const details = await mapPool(likely.slice(0, 40), 3, async (item) => {
    try {
      await sleep(120);
      const page = await fetchText(item.url, {
        timeout: DETAIL_TIMEOUT_MS,
        accept: "text/html",
      });
      const left =
        (page.match(/class="jobdetails_left_col"([\s\S]*?)(?:jobdetails_right_col|footerbox)/i) ||
          [])[1] || page;
      const text = readableText(left);
      const remoteEvidence = /\b(work from home|wfh|fully remote|remote job|remote role|\(remote\)|virtual assistant|telecommut)/i;
      if (!remoteEvidence.test(`${item.title}\n${item.url}\n${text}`)) return null;
      if (/\blocation:\s*(?!.*remote)[^\n]{0,40}(port harcourt|abuja|ibadan|kano|enugu|kaduna)/i.test(text)) {
        return null;
      }
      if (/\babuja\b/i.test(text) && !/\b(lagos|remote|work from home)\b/i.test(text)) return null;
      const pageTitle =
        decodeEntities((page.match(/<h1[^>]*>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i) || [])[1] || "") ||
        item.title;
      const company =
        pageTitle
          .replace(/\s+Job Recruitment.*$/i, "")
          .replace(/\s+at\s+.+$/i, "")
          .replace(/\s+\(.*Positions\)\s*$/i, "")
          .trim() || "Unknown company";
      return {
        source: "hotnigerianjobs",
        sourceIsRemoteBoard: false,
        remote: true,
        title: pageTitle.replace(/\s+Job Recruitment.*$/i, "").trim() || pageTitle,
        company: / at /i.test(pageTitle)
          ? (pageTitle.split(/\s+-\s+/).slice(-1)[0] || company).trim()
          : company,
        url: item.url,
        location: /lagos/i.test(text) ? "Lagos, Nigeria" : "Nigeria",
        description: text.slice(0, 8000),
        postedAt: new Date().toISOString(),
        salary: extractSalaryHint(text),
        closingDate: extractClosingDate(text),
        categoryHint: item.title,
        tags: [],
        level: "",
        contactHtml: left,
        contactText: text.slice(0, 8000),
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
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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
    const scope = (SCOPE_RANK[a.locationScope] ?? 9) - (SCOPE_RANK[b.locationScope] ?? 9);
    if (scope !== 0) return scope;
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
