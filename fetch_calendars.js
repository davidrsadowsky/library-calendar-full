'use strict';

/**
 * Westchester Library Events
 * Fetches event schedules from Westchester County libraries and
 * generates index.html — open it in any browser.
 *
 * Usage:
 *   node fetch_calendars.js
 */

const cheerio = require('cheerio');
const fs      = require('fs');
const path    = require('path');
const { execSync } = require('child_process');

// ---------------------------------------------------------------------------
// Library configuration
// ---------------------------------------------------------------------------

const LIBRARIES = {
  // --- Original 9 ---
  katonah:                { name: 'Katonah Village Library',                 color: '#3a86ff' },
  pound_ridge:            { name: 'Pound Ridge Library',                     color: '#06d6a0' },
  bedford_free:           { name: 'Bedford Free Library',                    color: '#fb5607' },
  bedford_hills:          { name: 'Bedford Hills Free Library',              color: '#8338ec' },
  north_castle:           { name: 'North Castle Library (Armonk)',           color: '#e07a5f' },
  mount_kisco:            { name: 'Mount Kisco Public Library',              color: '#f72585' },
  mount_pleasant:         { name: 'Mount Pleasant Library (Pleasantville)',  color: '#43aa8b' },
  chappaqua:              { name: 'Chappaqua Library',                       color: '#d4a017' },
  larchmont:              { name: 'Larchmont Public Library',                color: '#577590' },
  // --- New libraries ---
  ardsley:                { name: 'Ardsley Public Library',                  color: '#e63946' },
  briarcliff:             { name: 'Briarcliff Manor Public Library',         color: '#023e8a' },
  bronxville:             { name: 'Bronxville Public Library',               color: '#4a4e69' },
  croton:                 { name: 'Croton Free Library',                     color: '#f3722c' },
  dobbs_ferry:            { name: 'Dobbs Ferry Public Library',              color: '#f8961e' },
  eastchester:            { name: 'Eastchester Public Library',              color: '#f9c74f' },
  field_library:          { name: 'The Field Library (Peekskill)',           color: '#90be6d' },
  greenburgh:             { name: 'Greenburgh Public Library',               color: '#264653' },
  harrison_halperin:      { name: 'Harrison Library (Halperin)',             color: '#6a994e' },
  harrison_west:          { name: 'Harrison Library (West Harrison)',        color: '#5a7d4e' },
  hastings:               { name: 'Hastings Public Library',                 color: '#bc6c25' },
  hendrick_hudson:        { name: 'Hendrick Hudson Free Library',            color: '#7b2fff' },
  irvington:              { name: 'Irvington Public Library',                color: '#b5838d' },
  lewisboro:              { name: 'Lewisboro Library (South Salem)',         color: '#6d6875' },
  mamaroneck:             { name: 'Mamaroneck Public Library',              color: '#d62828' },
  mount_pleasant_valhalla:{ name: 'Mount Pleasant Library (Valhalla)',       color: '#48cae4' },
  mount_vernon:           { name: 'Mount Vernon Public Library',             color: '#0096c7' },
  new_rochelle_main:      { name: 'New Rochelle Library (Main)',             color: '#2b9348' },
  new_rochelle_huguenot:  { name: 'New Rochelle Library (Huguenot)',        color: '#80b918' },
  north_white_plains:     { name: 'North Castle Library (North White Plains)', color: '#4cc9f0' },
  ossining:               { name: 'Ossining Public Library',                 color: '#9d4edd' },
  pelham:                 { name: 'Town of Pelham Public Library',           color: '#ffbe0b' },
  port_chester:           { name: 'Port Chester-Rye Brook Library',          color: '#52b788' },
  purchase:               { name: 'Purchase Free Library',                   color: '#ef476f' },
  somers:                 { name: 'Somers Library',                         color: '#06a77d' },
  ruth_keeler:            { name: 'Ruth Keeler Memorial Library (North Salem)', color: '#7209b7' },
  rye:                    { name: 'Rye Free Reading Room',                   color: '#3a0ca3' },
  scarsdale:              { name: 'Scarsdale Public Library',                color: '#4361ee' },
  tuckahoe:               { name: 'Tuckahoe Public Library',                 color: '#f77f00' },
  warner:                 { name: 'Warner Library (Tarrytown)',              color: '#e76f51' },
  white_plains:           { name: 'White Plains Public Library',             color: '#3d405b' },
  yorktown:               { name: 'John C. Hart Library (Yorktown)',         color: '#c9184a' },
  yonkers_riverfront:     { name: 'Yonkers Library (Riverfront)',           color: '#ff6b6b' },
  yonkers_will:           { name: 'Yonkers Library (Will)',                  color: '#ffd166' },
  yonkers_crestwood:      { name: 'Yonkers Library (Crestwood)',            color: '#02c39a' },
};

const GA_MEASUREMENT_ID = 'G-SFW77F51MG';

// SEO: one dedicated landing page per library (e.g. mount-kisco.html), each pre-filtered
// to that library with a unique title/description, plus a small footer linking between them.
// Set to false to fully disable — no extra pages generated, no footer links, site behaves
// exactly as it did before this feature existed.
const GENERATE_LIBRARY_PAGES = true;

// Alert email: sent when a library returns 0 fresh events for this many
// consecutive runs (i.e. has been silently relying on cached events), and
// re-sent every ALERT_REPEAT_DAYS if still silent. Needs BREVO_SMTP_USER /
// BREVO_SMTP_PASS / ALERT_EMAIL_TO set as env vars (GitHub secrets in CI) —
// silently skipped if they're not set, so local runs without credentials
// still work fine. ALERT_EMAIL_TO is a personal address, not a secret
// Brevo needs, but it's kept out of source the same way — hardcoding it
// here previously tripped this machine's privacy-guard plugin on every
// Bash command touching this file (Dec 2026).
const ALERT_SILENT_THRESHOLD = 3;
const ALERT_REPEAT_DAYS      = 7;
const ALERT_EMAIL_TO         = process.env.ALERT_EMAIL_TO;
const ALERT_EMAIL_FROM       = 'admin@westchesterlibraryevents.com';

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/124.0.0.0 Safari/537.36',
};

// Pelham's site 403s any Chrome/Chromium-pattern User-Agent specifically
// (confirmed Oct 2026: Firefox, Safari-only, curl's default, and no custom
// UA at all all pass fine — only the "...Chrome/X Safari/X" shape is
// blocked, likely an overly blunt anti-scraping rule since that's the most
// commonly spoofed UA). Use this instead of FETCH_HEADERS for Pelham only.
const FIREFOX_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:109.0) ' +
    'Gecko/20100101 Firefox/131.0',
};

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

const MONTH_MAP = {
  january:1, february:2, march:3, april:4, may:5, june:6,
  july:7, august:8, september:9, october:10, november:11, december:12,
};
const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const DAY_NAMES = [
  'Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday',
];

/**
 * Normalize a time range string to consistent format: "10:30am – 11:00am"
 * Handles mixed capitalisation ("AM"/"am"), optional spaces before AM/PM,
 * and various separators (-, –, —).
 */
function normalizeTimeStr(timeStr) {
  if (!timeStr) return '';
  return timeStr
    .replace(/(\d{1,2}:\d{2})\s*([ap]m)\b/gi, (_, t, ampm) => t + ampm.toLowerCase())
    .replace(/\s*[-–—]+\s*/g, ' – ')
    .trim();
}

/** Convert the start time of a normalised time string to minutes since midnight for sorting. */
function parseStartMinutes(timeStr) {
  if (!timeStr) return 9999;
  const m = timeStr.match(/(\d{1,2}):(\d{2})\s*([ap]m)/i);
  if (!m) return 9999;
  let hour = parseInt(m[1]);
  const min  = parseInt(m[2]);
  const ampm = m[3].toLowerCase();
  if (ampm === 'am' && hour === 12) hour = 0;
  if (ampm === 'pm' && hour !== 12) hour += 12;
  return hour * 60 + min;
}

/** Parse "April 25, 2026" or "Friday, April 25, 2026" → Date (local midnight). */
function parseDateStr(str) {
  const m = str.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (!m) return null;
  const month = MONTH_MAP[m[1].toLowerCase()];
  if (!month) return null;
  return new Date(parseInt(m[3]), month - 1, parseInt(m[2]));
}

/** Date → "YYYY-MM-DD" string for comparison/dedup. */
function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

/** LIBRARIES key → URL slug, e.g. "mount_kisco" → "mount-kisco". */
function librarySlug(key) {
  return key.replace(/_/g, '-');
}

// Many platforms tag an event's audience too narrowly at the category/type-ID
// level, but state the true audience explicitly in the event's own description
// (e.g. a "Chess Club" tagged internally as an adult program whose description
// says "all ages welcome"). Where description text is available — often for
// free, since we already fetched the page/response it lives in — check it and
// widen the category rather than trusting the coarser tag alone.
const ALL_AGES_RE = /\ball ages\b|\bopen to all\b|families welcome|everyone welcome|for all ages|kids and adults|children and adults|\beveryone\b|\beverybody\b|\banyone\b|\banybody\b|\bfamil(?:y|ies)\b/i;

function widenIfAllAges(category, ...texts) {
  if (category === 'both') return category;
  const blob = texts.filter(Boolean).join(' ');
  return ALL_AGES_RE.test(blob) ? 'both' : category;
}

/** Today at local midnight. */
function today() {
  const s = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Next n month starts as [year, month] arrays. */
function getMonths(n = 3) {
  const result = [];
  let d = new Date(today().getFullYear(), today().getMonth(), 1);
  for (let i = 0; i < n; i++) {
    result.push([d.getFullYear(), d.getMonth() + 1]);
    d = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  }
  return result;
}

/**
 * Format a Date for display in the HTML.
 * Deliberately does NOT label "Today"/"Tomorrow" here — this is a static
 * site regenerated on an unreliable schedule (GitHub Actions cron runs land
 * anywhere from ~10am to ~3pm ET, hours later than the 7am UTC schedule, and
 * vary day to day). Baking "Today" in at generation time means it stays
 * frozen — and wrong — on whatever day the last run happened until the next
 * one finally catches up (confirmed Dec 2026: an afternoon run's "Today"
 * label was still showing the next morning). The actual label is added by
 * client-side JS at page-load time instead (see the inline <script> in
 * generateHtml), using each day's data-date attribute, so it's always
 * correct regardless of when the site last regenerated.
 */
function formatDate(d) {
  return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

// got-scraping (ESM-only) reconstructs browser-like TLS/HTTP fingerprints
// that plain fetch()/curl lack. Some sites (e.g. Bedford Free Library) run
// bot-protection that flat-403s any request whose TLS handshake doesn't look
// like a real browser, regardless of headers or cookies — a plain fetch()
// can't fix that no matter what headers it sends, so this is only tried as a
// fallback when the normal fetch is blocked, keeping the common case cheap.
let _gotScrapingPromise = null;
async function fetchWithBrowserFingerprint(url, timeoutMs) {
  try {
    if (!_gotScrapingPromise) _gotScrapingPromise = import('got-scraping');
    const { gotScraping } = await _gotScrapingPromise;
    const res = await gotScraping({ url, timeout: { request: timeoutMs }, throwHttpErrors: false });
    if (res.statusCode >= 200 && res.statusCode < 300) return res.body;
    console.log(`    [warn] got-scraping fallback also failed: ${url}\n           HTTP ${res.statusCode}`);
    return null;
  } catch (e) {
    console.log(`    [warn] got-scraping fallback errored: ${url}\n           ${e.message}`);
    return null;
  }
}

// Last-resort relay through a Cloudflare Worker (see cloudflare-proxy-worker.js).
// Some blocks (e.g. New Rochelle's "inaccessible due to geographical
// restrictions") are tied to whichever random Azure IP GitHub Actions draws
// that night — a browser-fingerprint fix like got-scraping can't help with
// that since it doesn't change where the request is coming from. Cloudflare's
// network uses different IPs, so relaying through it sidesteps a geo-block.
// Only reached once both earlier fetch attempts have already failed, and only
// configured at all if the GitHub secrets below are set.
async function fetchViaCloudflareWorker(url, timeoutMs) {
  const workerUrl = process.env.CF_PROXY_WORKER_URL;
  const token = process.env.CF_PROXY_TOKEN;
  if (!workerUrl || !token) return null;
  try {
    const proxied = `${workerUrl}?token=${encodeURIComponent(token)}&url=${encodeURIComponent(url)}`;
    const res = await fetch(proxied, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      console.log(`    [warn] Cloudflare Worker fallback also failed: ${url}\n           HTTP ${res.status}`);
      return null;
    }
    return await res.text();
  } catch (e) {
    console.log(`    [warn] Cloudflare Worker fallback errored: ${url}\n           ${e.message}`);
    return null;
  }
}

async function fetchWithFallbacks(url, timeoutMs) {
  const viaFingerprint = await fetchWithBrowserFingerprint(url, timeoutMs);
  if (viaFingerprint !== null) return viaFingerprint;
  return await fetchViaCloudflareWorker(url, timeoutMs);
}

async function fetchHtml(url, timeoutMs = 20_000, headers = FETCH_HEADERS) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      // Diagnostic dump for blocked requests — some sites' bot-protection
      // identifies itself via headers/body (like Field Library's Sucuri
      // challenge did), which a bare "HTTP 403" doesn't surface.
      const headerDump = [...res.headers.entries()]
        .filter(([k]) => /server|via|cf-|x-|denied|block|waf|cache/i.test(k))
        .map(([k, v]) => `${k}: ${v}`).join(' | ');
      const bodySnippet = (await res.text().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ');
      console.log(`    [warn] ${url}\n           HTTP ${res.status}\n           headers: ${headerDump}\n           body: ${bodySnippet}`);
      return await fetchWithFallbacks(url, timeoutMs);
    }
    return await res.text();
  } catch (e) {
    console.log(`    [warn] ${url}\n           ${e.message}`);
    return await fetchWithFallbacks(url, timeoutMs);
  }
}

// Some sites (e.g. Field Library) sit behind Sucuri's Cloudproxy WAF, which
// serves a 307 plus a tiny obfuscated JS "challenge" before allowing real
// requests through. The script just deterministically builds one fixed
// cookie value (no per-request timestamp/nonce, confirmed by inspection) —
// safe and lightweight to solve with Node's built-in vm module rather than
// needing a real/headless browser. Found & fixed via the silent-library
// alert (Sept 2026, 14 days silent — the whole site was behind it, not just
// our endpoint).
function solveSucuriChallenge(html) {
  const scriptMatch = html.match(/<script>([\s\S]*)<\/script>/);
  if (!scriptMatch) return null;
  const vm = require('vm');
  let capturedCookie = null;
  const sandbox = {
    document: { set cookie(v) { capturedCookie = v; }, get cookie() { return ''; } },
    location: { reload: () => {} },
    String,
  };
  try {
    vm.createContext(sandbox);
    vm.runInContext(scriptMatch[1], sandbox, { timeout: 2000 });
  } catch (_) { return null; }
  return capturedCookie ? capturedCookie.split(';')[0] : null;
}

// Wraps fetch() to transparently solve a Sucuri challenge (a 307 with the
// script above) and retry once with the resulting cookie. Returns a normal
// Response either way, so callers can .json()/.text() it as usual.
async function fetchWithSucuriBypass(url, options = {}) {
  let res = await fetch(url, options);
  if (res.status === 307) {
    const challengeHtml = await res.text();
    const cookie = solveSucuriChallenge(challengeHtml);
    if (cookie) {
      res = await fetch(url, { ...options, headers: { ...(options.headers || {}), Cookie: cookie } });
    }
  }
  return res;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Scrapers
// ---------------------------------------------------------------------------

// --- 1. librarycalendar.com / Drupal library_calendar (Katonah, Pound Ridge, Bedford Hills)

const LC_BASES = {
  katonah:                 'https://katonah.librarycalendar.com',
  pound_ridge:             'https://poundridge.librarycalendar.com',
  bedford_hills:           'https://www.bedfordhillsfreelibrary.org',
  mount_pleasant:          'https://mountpleasant.librarycalendar.com',
  mount_pleasant_valhalla: 'https://mountpleasant.librarycalendar.com',
  chappaqua:               'https://www.chappaqualibrary.org',
  larchmont:               'https://larchmont.librarycalendar.com',
  bronxville:              'https://bronxvillepl.librarycalendar.com',
  hendrick_hudson:         'https://hendrickhudson.librarycalendar.com',
  ossining:                'https://ossining.librarycalendar.com',
  warner:                  'https://warnerlib.librarycalendar.com',
  yorktown:                'https://yorktown.librarycalendar.com',
  croton:                  'https://www.crotonfreelibrary.org',
  scarsdale:               'https://www.scarsdalelibrary.org',
  new_rochelle_main:       'https://newrochelle.librarycalendar.com',
  new_rochelle_huguenot:   'https://newrochelle.librarycalendar.com',
  yonkers_riverfront:      'https://www.ypl.org',
  yonkers_will:            'https://www.ypl.org',
  yonkers_crestwood:       'https://www.ypl.org',
};

function parseLcCalendar(html, libraryKey, options = {}) {
  // Shared parser for the Drupal library_calendar module (list/upcoming view).
  // Date lives in aria-label: '... on Friday, April 25, 2026 @ 10:00am'
  // options.branchFilter: if set, skip events whose branch text doesn't include this string
  const events   = [];
  const rawDates = []; // every card's date, unfiltered by branch — used by the
                        // caller to decide whether to keep paginating, since a
                        // branch filter can legitimately zero out a whole page
                        // while a later page still has events for our branch
                        // (e.g. a branch's events start on page 2, not page 0)
  if (!html) return { events, rawCount: 0, rawDates };

  const $      = cheerio.load(html);
  const cutoff = today();
  const cards  = $('article.event-card, article.lc-event');

  cards.each((_, el) => {
    const $el  = $(el);
    const link = $el.find('a[aria-label]').first();
    if (!link.length) return;

    const aria      = link.attr('aria-label') || '';
    const dateMatch = aria.match(/on ([A-Za-z]+,\s+[A-Za-z]+\s+\d{1,2},\s+\d{4})/);
    if (!dateMatch) return;

    const eventDate = parseDateStr(dateMatch[1]);
    if (!eventDate || eventDate < cutoff) return;
    rawDates.push(eventDate);

    // Branch filter: skip events not at the requested branch (e.g. Pleasantville only)
    if (options.branchFilter) {
      const branchText = $el.find('.lc-event__branch, .lc-list-event-location').text();
      if (!branchText.includes(options.branchFilter)) return;
    }

    // Extract the quoted event name from the aria-label when available
    const titleMatch = aria.match(/[“”](.+?)[“”]/);
    const title = titleMatch ? titleMatch[1] : link.text().trim();
    if (!title) return;

    let href = link.attr('href') || '';
    if (href.startsWith('/')) href = (LC_BASES[libraryKey] || '') + href;

    // Primary: dedicated time element. Fallback: full date+time string like
    // “Thursday, April 23, 2026 at 10:30am - 11:00am” — extract the part after “at”.
    let timeStr = $el.find('.lc-event-info-item--time').first().text().trim();
    if (!timeStr) {
      const dtText = $el.find('.lc-list-event-info-item--date, .lc-list-event-info-item--time')
        .first().text().trim();
      const atMatch = dtText.match(/\bat\s+(.+)$/i);
      if (atMatch) timeStr = atMatch[1].trim();
    }
    timeStr = timeStr.replace(/\s+/g, ' ');

    const description = $el.find('.lc-list-event-description, .lc-event__body').first().text();
    const category = widenIfAllAges(options.category || 'kids', description);

    // Multi-day range: "06/01/2026 @ 1:00pm – 06/03/2026 @ 5:30pm"
    // → show on every day in the range with a clean label
    const multiDay = timeStr.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*@\s*(.+?)\s*[–-]\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*@\s*(.+)$/
    );
    if (multiDay) {
      const [, sMo, sDay, sYr, sTime, eMo, eDay, eYr, eTime] = multiDay;
      const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const label = `${MONTHS[+sMo-1]} ${+sDay}, ${sTime.trim()} – ${MONTHS[+eMo-1]} ${+eDay}, ${eTime.trim()}`;
      const start = new Date(+sYr, +sMo - 1, +sDay);
      const end   = new Date(+eYr, +eMo - 1, +eDay);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const day = new Date(d);
        if (day >= cutoff) {
          events.push({ date: day, time: label, title, url: href, library: libraryKey, category });
        }
      }
      return;
    }

    events.push({ date: eventDate, time: timeStr, title, url: href, library: libraryKey, category });
  });

  return { events, rawCount: cards.length, rawDates };
}

// Fetch the list/upcoming view, paginating up to maxPages pages.
// Stops early when a page yields no events within the 3-month window.
// The /events/list view (used above) shows events "starting from right
// now," not "starting from today" — any event whose end time has already
// passed is silently absent from the response, not just filtered by us.
// Found via Pound Ridge (Dec 2026): a scrape at 1:30pm ET got only 3 of that
// day's 6 real events, missing every one that had already ended by then.
// Harmless for future days (nothing on them has "happened" yet), but it
// means today's early events depend on how early the scrape happens to run.
// The site's day-view feed (/events/feed/html?current_date=YYYY-MM-DD)
// returns a date's *complete* schedule regardless of current time, and
// accepts the same age_groups filter params — used here as a one-request
// supplement, only for today, merged into whatever the list view already
// found. Not used for every day on purpose: that would mean one extra
// request per day in the ~90-day window per library, multiplied across
// ~15 libraries on this shared platform — needless volume (and WAF risk)
// when only today can ever actually be incomplete this way.
async function fetchTodaysCompleteEvents(baseUrl, libraryKey, options) {
  const urlObj = new URL(baseUrl);
  const params = new URLSearchParams(urlObj.search);
  params.set('_wrapper_format', 'lc_calendar_feed');
  params.set('current_date', dateKey(today()));
  params.set('ongoing_events', 'hide');
  const feedUrl = `${urlObj.origin}/events/feed/html?${params.toString()}`;
  const html = await fetchHtml(feedUrl);
  if (!html) return [];
  return parseLcCalendar(html, libraryKey, options).events;
}

async function scrapeLcListView(baseUrl, libraryKey, options = {}, maxPages = 3) {
  const cutoffDate = new Date(today().getFullYear(), today().getMonth() + 3, 1);
  const allEvents  = [];

  for (let page = 0; page < maxPages; page++) {
    const sep = baseUrl.includes('?') ? '&' : '?';
    const url = `${baseUrl}${sep}page=${page}`;
    const html = await fetchHtml(url);
    if (!html) break;

    const { events: batch, rawCount, rawDates } = parseLcCalendar(html, libraryKey, options);
    allEvents.push(...batch);

    // Stop conditions are based on the page's raw (unfiltered) events, not the
    // branch-filtered batch — a branch filter can legitimately zero out a
    // whole page while a later page still has that branch's events (found via
    // Yonkers Crestwood alert: its events start on page 2 of a shared feed).
    if (rawCount === 0) break;
    if (rawDates.length > 0 && rawDates.every(d => d >= cutoffDate)) break;
    await sleep(400);
  }

  // Dedupe by URL, not the formatted time string — the list view and the
  // day-feed render the same event's time range with slightly different
  // punctuation ("-" vs "–"), but both link to the same canonical event
  // page, so the URL is the one stable identity shared across view modes.
  const todayKeyStr = dateKey(today());
  const seenToday = new Set(
    allEvents.filter(e => dateKey(e.date) === todayKeyStr).map(e => e.url)
  );
  const todaysComplete = await fetchTodaysCompleteEvents(baseUrl, libraryKey, options);
  for (const ev of todaysComplete) {
    if (dateKey(ev.date) !== todayKeyStr) continue; // safety: this feed should only ever return today's date
    if (seenToday.has(ev.url)) continue;
    seenToday.add(ev.url);
    allEvents.push(ev);
  }

  return allEvents;
}

async function scrapeKatonah() {
  const base = 'https://katonah.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[160]=160&age_groups[1]=1&age_groups[161]=161&age_groups[2]=2', 'katonah', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[4]=4', 'katonah', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapePoundRidge() {
  const base = 'https://poundridge.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[1]=1&age_groups[90]=90&age_groups[2]=2&age_groups[91]=91', 'pound_ridge', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[93]=93', 'pound_ridge', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeBedfordHills() {
  const base = 'https://www.bedfordhillsfreelibrary.org/events/upcoming';
  // tid-6=Adults & Seniors, tid-4=Teens — Teens was wrongly in the adult
  // list despite this comment already correctly identifying it (Dec 2026
  // system-wide audit). Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[3]=3&age_groups[97]=97&age_groups[105]=105&age_groups[4]=4', 'bedford_hills', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[6]=6', 'bedford_hills', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeMountPleasant() {
  const base = 'https://mountpleasant.librarycalendar.com/events/list';
  // tid-2=Children (Main), tid-4=Adults (Main); branchFilter keeps only Pleasantville
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[2]=2', 'mount_pleasant', { category: 'kids', branchFilter: 'Main Library' }, 8),
    scrapeLcListView(base + '?age_groups[4]=4', 'mount_pleasant', { category: 'adult', branchFilter: 'Main Library' }, 8),
  ]);
  return [...kids, ...adults];
}

async function scrapeChappaqua() {
  const base = 'https://www.chappaqualibrary.org/events/list';
  // tid-30=Kids, tid-32=Adults
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[30]=30', 'chappaqua', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[32]=32', 'chappaqua', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeLarchmont() {
  const base = 'https://larchmont.librarycalendar.com/events/list';
  // kids: tid-75,74,98,102,141,142; adults: tid-77
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[75]=75&age_groups[74]=74&age_groups[98]=98&age_groups[102]=102&age_groups[141]=141&age_groups[142]=142', 'larchmont', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[77]=77', 'larchmont', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}


// --- new librarycalendar.com sites

async function scrapeMountPleasantValhalla() {
  const base = 'https://mountpleasant.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[84]=84', 'mount_pleasant_valhalla', { category: 'kids', branchFilter: 'Branch Library' }, 8),
    scrapeLcListView(base + '?age_groups[157]=157', 'mount_pleasant_valhalla', { category: 'adult', branchFilter: 'Branch Library' }, 8),
  ]);
  return [...kids, ...adults];
}

async function scrapeBronxville() {
  const base = 'https://bronxvillepl.librarycalendar.com/events/list';
  // tid-152=Tweens/Teens, tid-196=Teens — both wrongly in the adult list
  // (Dec 2026 system-wide audit). Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[213]=213&age_groups[148]=148&age_groups[153]=153&age_groups[195]=195&age_groups[152]=152&age_groups[196]=196', 'bronxville', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[4]=4', 'bronxville', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeHendrickHudson() {
  const base = 'https://hendrickhudson.librarycalendar.com/events/list';
  // tid-3=Teens — wrongly in the adult list (Dec 2026 system-wide audit).
  // Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[1]=1&age_groups[2]=2&age_groups[3]=3', 'hendrick_hudson', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[4]=4', 'hendrick_hudson', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeOssining() {
  const base = 'https://ossining.librarycalendar.com/events/list';
  // tid-77=Teens — wrongly in the adult list (Dec 2026 system-wide audit).
  // Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[75]=75&age_groups[76]=76&age_groups[77]=77', 'ossining', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[78]=78', 'ossining', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeWarner() {
  const base = 'https://warnerlib.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[1]=1&age_groups[2]=2&age_groups[145]=145&age_groups[146]=146&age_groups[94]=94&age_groups[5]=5', 'warner', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[3]=3&age_groups[4]=4&age_groups[107]=107&age_groups[108]=108', 'warner', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeYorktown() {
  const base = 'https://yorktown.librarycalendar.com/events/list';
  // tid-3=Teens — wrongly in the adult list (Dec 2026 system-wide audit).
  // Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[2]=2&age_groups[3]=3', 'yorktown', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[4]=4', 'yorktown', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeCroton() {
  const base = 'https://www.crotonfreelibrary.org/events/upcoming';
  // age_groups[35] is "Teens" on Croton's own filter UI — was wrongly in the
  // adult list (confirmed Dec 2026 via "LEGO Club," labeled "age 8-18" on
  // its own event page, which only surfaced via this mislabeled ID since
  // the kids list has no teen bucket at all). Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[34]=34&age_groups[93]=93&age_groups[94]=94&age_groups[95]=95&age_groups[35]=35', 'croton', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[36]=36&age_groups[97]=97', 'croton', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

async function scrapeScarsdale() {
  const base = 'https://www.scarsdalelibrary.org/events/upcoming';
  // tid-22=Teens — wrongly in the adult list (Dec 2026 system-wide audit).
  // Teens count as kids site-wide.
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[556]=556&age_groups[22]=22', 'scarsdale', { category: 'kids' }),
    scrapeLcListView(base + '?age_groups[23]=23&age_groups[96]=96', 'scarsdale', { category: 'adult' }),
  ]);
  return [...kids, ...adults];
}

// age_groups[39] is "Teens" on New Rochelle's own filter UI — was wrongly in
// the adult list (same mistake found on Croton, Dec 2026). Teens count as
// kids site-wide. ID 41 "All Ages" correctly stays adult-side; the dedup
// merge in applyCache() still catches a genuine both-audience tag if one
// ever exists independent of this fix.
async function scrapeNewRochelleMain() {
  const base = 'https://newrochelle.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[37]=37&age_groups[38]=38&age_groups[177]=177&age_groups[39]=39', 'new_rochelle_main', { category: 'kids', branchFilter: 'Main Library' }, 8),
    scrapeLcListView(base + '?age_groups[40]=40&age_groups[41]=41', 'new_rochelle_main', { category: 'adult', branchFilter: 'Main Library' }, 8),
  ]);
  return [...kids, ...adults];
}

async function scrapeNewRochelleHuguenot() {
  const base = 'https://newrochelle.librarycalendar.com/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[37]=37&age_groups[38]=38&age_groups[177]=177&age_groups[39]=39', 'new_rochelle_huguenot', { category: 'kids', branchFilter: 'Huguenot' }, 8),
    scrapeLcListView(base + '?age_groups[40]=40&age_groups[41]=41', 'new_rochelle_huguenot', { category: 'adult', branchFilter: 'Huguenot' }, 8),
  ]);
  return [...kids, ...adults];
}

// tid-4=Teens on ypl.org — wrongly in the adult list for all three Yonkers
// branches (Dec 2026 system-wide audit). Teens count as kids site-wide.
async function scrapeYonkersRiverfront() {
  const base = 'https://www.ypl.org/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[178]=178&age_groups[179]=179&age_groups[4]=4', 'yonkers_riverfront', { category: 'kids', branchFilter: 'Riverfront' }, 8),
    scrapeLcListView(base + '?age_groups[5]=5&age_groups[183]=183&age_groups[6]=6', 'yonkers_riverfront', { category: 'adult', branchFilter: 'Riverfront' }, 8),
  ]);
  return [...kids, ...adults];
}

async function scrapeYonkersWill() {
  const base = 'https://www.ypl.org/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[178]=178&age_groups[179]=179&age_groups[4]=4', 'yonkers_will', { category: 'kids', branchFilter: 'Will Library' }, 8),
    scrapeLcListView(base + '?age_groups[5]=5&age_groups[183]=183&age_groups[6]=6', 'yonkers_will', { category: 'adult', branchFilter: 'Will Library' }, 8),
  ]);
  return [...kids, ...adults];
}

async function scrapeYonkersCrestwood() {
  const base = 'https://www.ypl.org/events/list';
  const [kids, adults] = await Promise.all([
    scrapeLcListView(base + '?age_groups[178]=178&age_groups[179]=179&age_groups[4]=4', 'yonkers_crestwood', { category: 'kids', branchFilter: 'Crestwood' }, 8),
    scrapeLcListView(base + '?age_groups[5]=5&age_groups[183]=183&age_groups[6]=6', 'yonkers_crestwood', { category: 'adult', branchFilter: 'Crestwood' }, 8),
  ]);
  return [...kids, ...adults];
}


// --- 2. Bedford Free Library (WordPress + Events Manager plugin)

async function fetchBedfordFreePage(urlPath, year, month, category) {
  const url  = `https://bedfordfreelibrary.org${urlPath}?mo=${month}&yr=${year}`;
  const html = await fetchHtml(url);
  const events = [];
  if (!html) return events;

  const $      = cheerio.load(html);
  const cutoff = today();

  $('div.event-list-post, li.em-event, article.em-event').each((_, el) => {
    const $el = $(el);

    const titleEl = $el.find('h2 > a, .em-event-name a, h3 > a').first();
    const dateEl  = $el.find('h4.la-date, .em-event-date, .em-date').first();
    const timeEl  = $el.find('h4.le-temps, .em-event-time, .em-time').first();

    if (!titleEl.length) return;

    const title   = titleEl.text().trim();
    const href    = titleEl.attr('href') || '';
    const rawDate = dateEl.text().trim();
    const timeStr = timeEl.text().trim().replace(/\s+/g, ' ');

    if (!rawDate || !title) return;

    const eventDate = parseDateStr(`${rawDate}, ${year}`);
    if (!eventDate || eventDate < cutoff) return;

    const evCategory = widenIfAllAges(category, $el.find('.event-content').first().text());
    events.push({ date: eventDate, time: timeStr, title, url: href, library: 'bedford_free', category: evCategory });
  });

  return events;
}

async function scrapeBedfordFree(year, month) {
  // Sequential, not Promise.all — their site's bot-protection blocks with a
  // 403 the instant it sees two truly-concurrent connections from the same
  // client, even though rapid *sequential* requests are completely fine
  // (confirmed via direct testing, Sept 2026 alert investigation).
  const kids = await fetchBedfordFreePage('/children/programs/', year, month, 'kids');
  await sleep(500);
  const adults = await fetchBedfordFreePage('/adults/programs/', year, month, 'adult');
  return [...kids, ...adults];
}


// --- 3. MH Software connectDaily (North Castle Armonk + North White Plains)

async function scrapeMhSoftware(calendarId, libraryKey, year, month, typeMap = { kids: ['9', '22'], adult: ['7', '18'] }) {
  const url =
    `https://ncpl.mhsoftware.com/ViewNonBannerMonth.html` +
    `?calendar_id=${calendarId}&year=${year}&month=${month}`;
  const html = await fetchHtml(url);
  const events = [];
  if (!html) return events;

  const $      = cheerio.load(html);
  const cutoff = today();

  $('td').each((_, td) => {
    const $td = $(td);

    // Skip spill-over cells from adjacent months (e.g. Oct 1 shown in the September
    // grid's last row) — counting them mislabels events with the wrong month.
    if ($td.hasClass('OffMonthCell')) return;

    // Find the day number. connectDaily puts it in .MHVCDayNumber or a prominent text node.
    let dayNum = null;

    const dayEl = $td.find('.MHVCDayNumber, [class*="DayNumber"], [class*="dayNum"]').first();
    if (dayEl.length) {
      const n = parseInt(dayEl.text().trim(), 10);
      if (n >= 1 && n <= 31) dayNum = n;
    }

    if (dayNum === null) {
      // Fall back: look for a direct child whose sole text is a number 1-31
      $td.children().each((_, child) => {
        if (dayNum !== null) return;
        const text = $(child).clone().children().remove().end().text().trim();
        if (/^\d{1,2}$/.test(text)) {
          const n = parseInt(text, 10);
          if (n >= 1 && n <= 31) dayNum = n;
        }
      });
    }

    if (dayNum === null) return;

    let eventDate;
    try {
      eventDate = new Date(year, month - 1, dayNum);
      if (eventDate.getDate() !== dayNum) return; // invalid date (e.g. Feb 30)
    } catch (_) { return; }

    if (eventDate < cutoff) return;

    // item_type_id mapped per-calendar via typeMap argument
    $td.find('a.MHVCItemLink').each((_, a) => {
      const $a     = $(a);
      const typeId = $a.attr('data-item_type_id') || '';
      // Unknown type IDs default to 'adult' rather than being dropped or
      // guessed as 'both' — this calendar adds new program categories
      // occasionally (e.g. author talks, outdoor events) that aren't in
      // typeMap yet, and silently excluding them hid real programs from the
      // site (found via North Castle audit). But an unrecognized type ID is
      // not evidence the program is for kids too — widenIfAllAges below still
      // catches genuinely all-ages programs via their own description.
      let category;
      if (typeMap.kids.includes(typeId))        category = 'kids';
      else if (typeMap.adult.includes(typeId))  category = 'adult';
      else                                       category = 'adult';

      const title   = $a.text().trim();
      const timeStr = ($a.attr('title') || '').trim();
      if (!title) return;
      if (/library (is |will be )?closed|board of trustees|staff meeting/i.test(title)) return;

      const href      = $a.attr('href') || '';
      const popMatch  = href.match(/popItem\((\d+),(\d+)\)/);
      const eventUrl  = popMatch
        ? `https://ncpl.mhsoftware.com/ViewItem.html?integral=0&cal_item_id=${popMatch[1]}&dtwhen=${popMatch[2]}`
        : '';
      const calItemId = popMatch ? popMatch[1] : null;

      // dtwhen is a Julian day number encoding the event's true date — trust it over
      // the grid cell position (JD 2440588 = Jan 1, 1970).
      let trueDate = eventDate;
      if (popMatch) {
        const jd = parseInt(popMatch[2], 10);
        if (jd > 2400000 && jd < 2500000) {
          const utc = new Date((jd - 2440588) * 86400000);
          trueDate  = new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
          if (trueDate < cutoff) return;
        }
      }

      events.push({ date: trueDate, time: timeStr, title, url: eventUrl, library: libraryKey, category, calItemId });
    });
  });

  // Each event's detail page states its true audience in plain English (this is
  // how the North Castle Chess Club was found mislabeled — typeMap said 'adult'
  // but its description says "all ages welcome"). Fetch each *unique* program's
  // detail page once (recurring events share a cal_item_id across occurrences)
  // and widen the category if its description contradicts the type-ID guess.
  const uniqueIds = [...new Set(events.map(e => e.calItemId).filter(Boolean))];
  const descriptions = new Map();
  for (const id of uniqueIds) {
    const detailUrl = events.find(e => e.calItemId === id)?.url;
    if (!detailUrl) continue;
    const detailHtml = await fetchHtml(detailUrl);
    if (detailHtml) {
      const $d = cheerio.load(detailHtml);
      let desc = '';
      $d('.MHVILabel').each((_, el) => {
        if ($d(el).text().trim() === 'Description') desc = $d(el).next('.MHVIData').text().trim();
      });
      descriptions.set(id, desc);
    }
    await sleep(200);
  }
  for (const e of events) {
    if (e.calItemId) e.category = widenIfAllAges(e.category, descriptions.get(e.calItemId));
    delete e.calItemId;
  }

  return events;
}

async function scrapeNorthCastle(year, month) {
  // item_type_id 18 (Library Chess Club) is explicitly "all ages welcome" on
  // the library's own site, not adult-only — omitted from typeMap here so it
  // falls through to widenIfAllAges (via the event's own description) instead
  // of being mislabeled 'adult'.
  return scrapeMhSoftware(2, 'north_castle', year, month, { kids: ['9', '22'], adult: ['7'] });
}

async function scrapeNorthWhitePlains(year, month) {
  // North White Plains branch uses different item_type_ids than Armonk
  // 13=Children, 15=Adult, 21/22/25=General programs (adult)
  return scrapeMhSoftware(5, 'north_white_plains', year, month, { kids: ['13'], adult: ['15', '21', '22', '25'] });
}


// --- 4. Mount Kisco (LibCal — their previous CalendarWiz account was deactivated)

async function scrapeMountKisco() {
  return scrapeLibCalAjax('mountkiscolibrary', 23004, 'mount_kisco');
}


// ---------------------------------------------------------------------------
// --- 5. LibCal / Springshare (JSON AJAX endpoint — no browser needed)
//
// Each LibCal site exposes a public AJAX list endpoint:
//   /ajax/calendar/list?c=CAL_ID&date=0000-00-00&perpage=100&page=N
// Returns JSON with total_results, results[], each with ymd, start, end,
// title, url, audiences[], categories.

async function scrapeLibCalAjax(subdomain, calId, libraryKey) {
  const cutoff  = today();
  const events  = [];
  const headers = { ...FETCH_HEADERS, 'X-Requested-With': 'XMLHttpRequest' };

  let page = 1;
  while (true) {
    const url = `https://${subdomain}.libcal.com/ajax/calendar/list?c=${calId}&date=0000-00-00&perpage=100&page=${page}`;
    let j;
    try {
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) break;
      j = await r.json();
    } catch (e) {
      console.log(`    [warn] LibCal ${libraryKey} page ${page}: ${e.message}`);
      break;
    }
    if (!j.results?.length) break;

    for (const e of j.results) {
      const ymd = String(e.ymd || '');
      if (ymd.length !== 8) continue;
      const eventDate = new Date(
        parseInt(ymd.slice(0, 4)),
        parseInt(ymd.slice(4, 6)) - 1,
        parseInt(ymd.slice(6, 8))
      );
      if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;

      const audNames = (e.audiences || []).map(a => a.name.toLowerCase());
      const catStr   = (e.categories || '').toLowerCase();
      // No age signal at all defaults to 'adult', not 'both' — 'both' is
      // reserved for an explicit dual-audience signal (or an "all ages"
      // description, caught below), not just an absence of information.
      let category = 'adult';
      if (audNames.length) {
        const hasKids  = audNames.some(a => /child|kid|family|baby|toddler|preschool|teen|tween|youth/.test(a));
        const hasAdult = audNames.some(a => /adult|senior/.test(a));
        if (hasKids && hasAdult) category = 'both';
        else if (hasKids)        category = 'kids';
        else if (hasAdult)       category = 'adult';
      } else if (catStr) {
        if (/child|kid|family|baby|toddler|preschool|school.age|teen|tween|youth/.test(catStr)) category = 'kids';
        else if (/adult|senior|book.club|film/.test(catStr))                                    category = 'adult';
      }
      category = widenIfAllAges(category, e.description, e.shortdesc);

      const timeStr = e.start && e.end ? `${e.start} – ${e.end}` : (e.start || '');
      const title   = (e.title || '').trim();
      if (!title) continue;

      events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: libraryKey, category });
    }

    const totalPages = Math.ceil((j.total_results || 0) / 100);
    if (page >= totalPages) break;
    page++;
    await sleep(300);
  }

  return events;
}

async function scrapeEastchester() { return scrapeLibCalAjax('eastchesterlibrary', 19731, 'eastchester'); }
async function scrapeGreenburgh()  { return scrapeLibCalAjax('greenburghlibrary',  7925,  'greenburgh'); }
async function scrapeIrvington()   { return scrapeLibCalAjax('irvingtonlibrary',   19269, 'irvington'); }
async function scrapeTuckahoe()    { return scrapeLibCalAjax('tuckahoelibrary',    7699,  'tuckahoe'); }
async function scrapeRye()         { return scrapeLibCalAjax('ryelibrary',         17843, 'rye'); }


// --- 6. Tribe Events / The Events Calendar (WordPress)

async function scrapeTribeEvents(baseUrl, libraryKey, kidsSlugs, adultSlugs) {
  const cutoff  = today();

  async function fetchTribePage(url, category, depth = 0) {
    if (depth >= 3) return [];
    const html = await fetchHtml(url);
    if (!html) return [];
    const $      = cheerio.load(html);
    const events = [];

    // Support both legacy and modern Tribe Events markup
    const sel = 'article.tribe-events-calendar-list__event, article[class*="tribe_events"], article[class*="tribe-event"]';
    $(sel).each((_, el) => {
      const $el     = $(el);
      const titleEl = $el.find('[class*=event-title] a, h2 a, h3 a, .tribe-event-url, .tribe-events-list-event-title a').first();
      const title   = titleEl.text().trim();
      const href    = titleEl.attr('href') || '';
      if (!title) return;

      // Prefer time[datetime] (modern markup), fall back to text parsing
      const timeEl   = $el.find('time[datetime]').first();
      const datetime = timeEl.attr('datetime') || '';
      let eventDate  = datetime ? new Date(datetime.slice(0, 10) + 'T00:00:00') : null;
      if (!eventDate || isNaN(eventDate.getTime())) {
        const dateText = $el.find('.tribe-events-schedule, .tribe-events-start-datetime, .tribe-event-date-start').first().text().trim();
        eventDate = parseDateStr(dateText);
      }
      if (!eventDate || isNaN(eventDate.getTime()) || eventDate < cutoff) return;

      let timeStr = $el.find('.tribe-events-schedule, .tribe-events-divider, .tribe-event-date-start').first().text().trim().replace(/\s+/g, ' ');
      // Strip date prefix: "April 28 @ 3:45 pm - 4:45 pm" → "3:45 pm - 4:45 pm"
      if (timeStr.includes('@')) timeStr = timeStr.split('@').slice(1).join('@').trim();

      events.push({ date: new Date(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate()), time: timeStr, title, url: href, library: libraryKey, category });
    });

    const nextUrl = $('a.tribe-events-nav-next, .tribe-events-c-nav__next').attr('href');
    if (nextUrl && events.length > 0) {
      const nextEvs = await fetchTribePage(nextUrl, category, depth + 1);
      events.push(...nextEvs);
    }
    return events;
  }

  const batches = await Promise.all([
    ...kidsSlugs.map(s => fetchTribePage(baseUrl + s, 'kids')),
    ...adultSlugs.map(s => fetchTribePage(baseUrl + s, 'adult')),
  ]);
  return batches.flat();
}

async function scrapeMamaroneck() {
  const cutoff   = today();
  const events   = [];
  const todayStr = new Date().toISOString().slice(0, 10);

  function fmt12(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}${ap}`;
  }

  for (const [catSlug, category] of [['children', 'kids'], ['adult', 'adult']]) {
    try {
      let page = 1;
      while (true) {
        const url = `https://www.mamaronecklibrary.org/wp-json/tribe/events/v1/events?categories=${catSlug}&per_page=50&start_date=${todayStr}&page=${page}`;
        const r   = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) });
        if (!r.ok) break;
        const j = await r.json();
        if (!j.events?.length) break;

        for (const e of j.events) {
          const eventDate = new Date(e.start_date.slice(0, 10) + 'T00:00:00');
          if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;
          const timeStr = e.start_date.slice(11, 16)
            ? fmt12(e.start_date.slice(11, 16)) + (e.end_date ? ' – ' + fmt12(e.end_date.slice(11, 16)) : '')
            : '';
          const title = e.title.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
          const evCategory = widenIfAllAges(category, e.description, e.excerpt);
          events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: 'mamaroneck', category: evCategory });
        }
        if (page >= (j.total_pages || 1)) break;
        page++;
        await sleep(300);
      }
    } catch (e) {
      console.log(`    [error] Mamaroneck (${catSlug}): ${e.message}`);
    }
  }
  return events;
}

async function scrapeLewisboro() {
  const cutoff   = today();
  const events   = [];
  const todayStr = new Date().toISOString().slice(0, 10);

  function fmt12(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}${ap}`;
  }

  for (const [catSlug, category] of [['child', 'kids'], ['adult', 'adult']]) {
    try {
      let page = 1;
      while (true) {
        const url = `https://lewisborolibrary.org/wp-json/tribe/events/v1/events?categories=${catSlug}&per_page=50&start_date=${todayStr}&page=${page}`;
        const r   = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) });
        if (!r.ok) break;
        const j = await r.json();
        if (!j.events?.length) break;

        for (const e of j.events) {
          const eventDate = new Date(e.start_date.slice(0, 10) + 'T00:00:00');
          if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;
          const timeStr = e.start_date.slice(11, 16)
            ? fmt12(e.start_date.slice(11, 16)) + (e.end_date ? ' – ' + fmt12(e.end_date.slice(11, 16)) : '')
            : '';
          const title = e.title.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
          const evCategory = widenIfAllAges(category, e.description, e.excerpt);
          events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: 'lewisboro', category: evCategory });
        }
        if (page >= (j.total_pages || 1)) break;
        page++;
        await sleep(300);
      }
    } catch (e) {
      console.log(`    [error] Lewisboro (${catSlug}): ${e.message}`);
    }
  }
  return events;
}

async function scrapeBriarcliff() {
  // Uses Tribe Events REST API (calendar page is JS-rendered, no static event articles)
  const cutoff   = today();
  const events   = [];
  const todayStr = new Date().toISOString().slice(0, 10);

  function fmt12(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}${ap}`;
  }

  try {
    let page = 1;
    while (true) {
      const url = `https://briarcliffmanorlibrary.org/wp-json/tribe/events/v1/events?per_page=50&start_date=${todayStr}&page=${page}`;
      const r   = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) break;
      const j = await r.json();
      if (!j.events?.length) break;

      for (const e of j.events) {
        const cats = (e.categories || []).map(c => c.name.toLowerCase());
        if (cats.some(c => c.includes('board'))) continue;
        let category = 'adult';
        if (cats.some(c => /child|famil|kid|teen|tween|youth/.test(c))) category = 'kids';
        else if (cats.some(c => /adult|senior/.test(c))) category = 'adult';
        category = widenIfAllAges(category, e.description, e.excerpt);

        const eventDate = new Date(e.start_date.slice(0, 10) + 'T00:00:00');
        if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;

        const timeStr = e.start_date.slice(11, 16)
          ? fmt12(e.start_date.slice(11, 16)) + (e.end_date ? ' – ' + fmt12(e.end_date.slice(11, 16)) : '')
          : '';
        const title = e.title.replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
        events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: 'briarcliff', category });
      }
      if (page >= (j.total_pages || 1)) break;
      page++;
      await sleep(300);
    }
  } catch (e) {
    console.log(`    [error] Briarcliff: ${e.message}`);
  }
  return events;
}

// Migrated from WordPress/Events Manager to LibCal at some point before
// Dec 2026 (found via a user report: the old /events/ page still loads but
// has been empty for days, while the site's own nav now links "All
// Programs" straight to a dobbsferrylibrary.libcal.com calendar — same
// migration pattern as Mount Kisco's CalendarWiz→LibCal move). c=-1 (all
// calendars) works directly, no need for a specific numeric calendar ID.
async function scrapeDobbsFerry() { return scrapeLibCalAjax('dobbsferrylibrary', -1, 'dobbs_ferry'); }


// --- 7. White Plains (Communico JSON API — plain fetch, no browser)

async function scrapeWhitePlains() {
  const cutoff  = today();
  const events  = [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const base    = 'https://calendar.whiteplainslibrary.org/eeventcaldata?event_type=0&req=';

  // Fetch all events with no age filter, then classify from agesArray ourselves.
  // The API's own "Children"/"Adults" tags miss ~1 in 5 events tagged only with
  // things like "Teens", "Families", "Kindergarten", "Grades 1-3", etc.
  const KIDS_TAGS  = /^(children|teens|families|kindergarten|grades? |elementary|middle school|high school|birth to|ages? \d)/i;
  const ADULT_TAGS = /^(adults?|parents)/i;

  const req = JSON.stringify({ private: false, date: todayStr, days: 90, locations: [], ages: [], types: [] });
  const url = base + encodeURIComponent(req);
  let evts;
  try {
    const r = await fetch(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return events;
    evts = await r.json();
  } catch (e) {
    console.log(`    [warn] White Plains: ${e.message}`);
    return events;
  }

  for (const e of evts) {
    const rawStart = e.raw_start_time || '';         // "2026-04-24 11:00:00"
    const datePart = rawStart.slice(0, 10);
    if (!datePart.match(/^\d{4}-\d{2}-\d{2}$/)) continue;
    const eventDate = new Date(datePart + 'T00:00:00');
    if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;

    const title = (e.title || '').trim();
    if (!title) continue;

    const tags = Array.isArray(e.agesArray) ? e.agesArray : [];
    const isKids  = tags.some(t => KIDS_TAGS.test(t));
    const isAdult = tags.some(t => ADULT_TAGS.test(t));
    let category = isKids && isAdult ? 'both' : isKids ? 'kids' : isAdult ? 'adult' : 'adult';
    category = widenIfAllAges(category, e.description, e.long_description);

    const isAllDay = /^12:00\s*AM$/i.test(e.start_time) && /^11:59\s*PM$/i.test(e.end_time);
    const timeStr = isAllDay ? 'All day' : (e.start_time && e.end_time ? `${e.start_time} – ${e.end_time}` : (e.start_time || ''));
    const href    = (e.url || '').replace(/([^:])\/\//g, '$1/');

    events.push({ date: eventDate, time: timeStr, title, url: href, library: 'white_plains', category });
  }
  return events;
}


// --- 8. Ardsley (Weebly — separate pages per audience)
// Site redesign (found via silent-library alert, then user review, Aug 2026)
// uses freeform prose with at least 4 distinct date/time patterns across the
// 4 pages, with no consistent structural markup:
//   (a) explicit spelled-date list, title in <u>: "Lego Lab" + trailing
//       "Tuesday, September 1 at 11 AM<br>Tuesday, October 6 at 4 PM..."
//   (b) single spelled date, title in <em>, often in an <h2>: "Saturday,
//       September 19th at 10:30 AM" then <em>Mid-Autumn Festival...</em>
//   (c) weekly-recurring series described in plain-text prose: "Bouncing
//       Babies" + "Mondays at 10:45 am" + "September 14-December 14" +
//       "(No class Oct. 12 or Nov. 23)" — one <div> can bundle multiple such
//       programs back to back (e.g. "Two's Company Storytime" and "Preschool
//       Storytime" sharing one block), so this generates one weekly
//       occurrence per week in range, minus exceptions, per program found.
//   (d) numeric date, abbreviated weekday, title in <em>: "Tues, 9/15, 11am"

const ARDSLEY_MONTHS = {
  jan:0, january:0, feb:1, february:1, mar:2, march:2, apr:3, april:3, may:4,
  jun:5, june:5, jul:6, july:6, aug:7, august:7, sep:8, sept:8, september:8,
  oct:9, october:9, nov:10, november:10, dec:11, december:11,
};
const ARDSLEY_MONTH_ALT = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
function ardsleyMonthNum(name) { return ARDSLEY_MONTHS[name.toLowerCase().replace(/\.$/, '')]; }
function ardsleyClean(s) { return s.replace(/​| /g, ' ').replace(/\s+/g, ' ').trim(); }

const ARDSLEY_DATE_TOKEN_RE = new RegExp(`\\b(${ARDSLEY_MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'gi');
const ARDSLEY_DATE_TOKEN_TEST_RE = new RegExp(`\\b(${ARDSLEY_MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i');
const ARDSLEY_NUM_DATE_RE = /\b(\d{1,2})\/(\d{1,2})\b/g;
const ARDSLEY_NUM_DATE_TEST_RE = /\b(\d{1,2})\/(\d{1,2})\b/;
const ARDSLEY_TIME_RE = /(\d{1,2})(?::(\d{2}))?\s*([ap]m)/i;
const ARDSLEY_WEEKDAY_RE = /\b(Select\s+)?(Mondays?|Tuesdays?|Wednesdays?|Thursdays?|Fridays?|Saturdays?|Sundays?)\b/i;
const ARDSLEY_FOR_AGES_RE = /\bfor ages?\b/i;
const ARDSLEY_RANGE_RE_GLOBAL = new RegExp(`\\b(${ARDSLEY_MONTH_ALT})\\.?\\s+(\\d{1,2})\\s*(?:[-–]|to)\\s*(?:(${ARDSLEY_MONTH_ALT})\\.?\\s+)?(\\d{1,2})\\b`, 'gi');

function ardsleyFmtTime(h, m, ap) { return `${h}${m ? ':'+m : ''}${ap.toLowerCase()}`; }

// Title from an arbitrary text span: cut at the first age/weekday/date/time
// marker, then keep only text after the last sentence boundary (drops a
// leftover previous-program description sentence when spans get merged).
function ardsleyTitleFromSpan(text) {
  text = ardsleyClean(text);
  const cuts = [];
  for (const re of [ARDSLEY_WEEKDAY_RE, ARDSLEY_DATE_TOKEN_TEST_RE, ARDSLEY_NUM_DATE_TEST_RE, ARDSLEY_TIME_RE, ARDSLEY_FOR_AGES_RE]) {
    const m = text.match(re);
    if (m) cuts.push(m.index);
  }
  let candidate = cuts.length ? text.slice(0, Math.min(...cuts)) : text;
  const lastPunct = Math.max(candidate.lastIndexOf('.'), candidate.lastIndexOf('!'), candidate.lastIndexOf('?'));
  if (lastPunct >= 0) candidate = candidate.slice(lastPunct + 1);
  candidate = candidate.trim();
  return candidate.length >= 4 && candidate.length < 80 ? candidate : '';
}

// Weekly-recurring series: finds every "weekday ... Month D-Month D" cluster
// in the block (a block can bundle several programs), generating one
// occurrence per week in range minus any "(No class ...)" exceptions.
function ardsleyParseWeeklyRecurring(text, cutoff, maxAhead) {
  const results = [];
  const rangeMatches = [...text.matchAll(ARDSLEY_RANGE_RE_GLOBAL)];
  if (!rangeMatches.length) return results;

  let cursor = 0;
  for (const rm of rangeMatches) {
    const startMonth = ardsleyMonthNum(rm[1]);
    const endMonth = rm[3] ? ardsleyMonthNum(rm[3]) : startMonth;
    if (startMonth == null || endMonth == null) continue;

    const precedingText = text.slice(cursor, rm.index);
    const wd = precedingText.match(ARDSLEY_WEEKDAY_RE);
    const t = precedingText.match(ARDSLEY_TIME_RE);
    const afterRange = text.slice(rm.index, rm.index + 150);
    // Prefer a proper parenthetical capture first — it tolerates periods inside
    // (e.g. "Oct. 12") that would otherwise truncate the match early. Only
    // fall back to stopping at a sentence period when there's no closing paren
    // at all (e.g. "Library closed October 7." with no parentheses).
    const exMatch = afterRange.match(/(?:no class|library closed|cancell?ed|no program)([^)]*)\)/i)
      || afterRange.match(/(?:no class|library closed|cancell?ed|no program)([^.]*)\./i);
    // Always advance the cursor even if this cluster doesn't qualify, so a
    // later cluster's preceding-text search doesn't re-scan past it.
    const nextCursor = exMatch ? rm.index + exMatch.index + exMatch[0].length : rm.index + rm[0].length;
    if (!wd || wd[1] || !t) { cursor = nextCursor; continue; }

    const startDay = parseInt(rm[2]);
    const endDay = parseInt(rm[4]);
    const yr = new Date().getFullYear();
    const start = new Date(yr, startMonth, startDay);
    const end = new Date(yr, endMonth, endDay);

    const exceptions = new Set();
    if (exMatch) {
      for (const dm of exMatch[1].matchAll(ARDSLEY_DATE_TOKEN_RE)) {
        const mn = ardsleyMonthNum(dm[1]);
        if (mn != null) exceptions.add(`${mn}-${parseInt(dm[2])}`);
      }
    }

    const events = [];
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 7)) {
      if (d < cutoff || d > maxAhead) continue;
      const key = `${d.getMonth()}-${d.getDate()}`;
      if (exceptions.has(key)) continue;
      events.push({ date: new Date(d), time: ardsleyFmtTime(t[1], t[2], t[3]) });
    }

    const titleSpan = precedingText.slice(0, wd.index);
    const title = ardsleyTitleFromSpan(titleSpan);
    if (events.length && title) results.push({ title, events });

    cursor = nextCursor;
  }
  return results;
}

// Explicit dates: a spelled-month list ("Lego Lab") or numeric M/D list
// ("Tues, 9/15, 11am"), all sharing one title for the whole block.
function ardsleyParseExplicitList(text, cutoff, maxAhead) {
  const events = [];
  const timeMatch = text.match(ARDSLEY_TIME_RE);
  const yr = new Date().getFullYear();

  const spelledMatches = [...text.matchAll(ARDSLEY_DATE_TOKEN_RE)];
  if (spelledMatches.length) {
    for (const m of spelledMatches) {
      const mn = ardsleyMonthNum(m[1]);
      if (mn == null) continue;
      let t = timeMatch;
      const after = text.slice(m.index, m.index + 30).match(ARDSLEY_TIME_RE);
      if (after) t = after;
      if (!t) continue;
      const d = new Date(yr, mn, parseInt(m[2]));
      if (d < cutoff || d > maxAhead) continue;
      events.push({ date: d, time: ardsleyFmtTime(t[1], t[2], t[3]) });
    }
    if (events.length) return events;
  }

  const numMatches = [...text.matchAll(ARDSLEY_NUM_DATE_RE)];
  if (numMatches.length && timeMatch) {
    for (const m of numMatches) {
      const d = new Date(yr, parseInt(m[1]) - 1, parseInt(m[2]));
      if (d < cutoff || d > maxAhead) continue;
      events.push({ date: d, time: ardsleyFmtTime(timeMatch[1], timeMatch[2], timeMatch[3]) });
    }
  }
  return events;
}

function ardsleyExtractTitleDom($, $el, text) {
  let title = ardsleyClean($el.find('u').first().text());
  if (title && title.length >= 4) return title;
  let found = '';
  $el.find('em').each((__, em) => {
    if (found) return;
    const t = ardsleyClean($(em).text());
    if (t && t.length >= 4 && !ARDSLEY_TIME_RE.test(t) && !ARDSLEY_NUM_DATE_TEST_RE.test(t)) found = t;
  });
  if (found) return found;
  const afterColon = text.match(/\d{1,2}(?::\d{2})?\s*[ap]m\s*:\s*([^.]+)/i);
  if (afterColon) return afterColon[1].trim();
  return ardsleyTitleFromSpan(text);
}

async function scrapeArdsley() {
  const cutoff = today();
  const maxAhead = new Date(cutoff.getTime() + 240 * 86400000);
  const pages = [
    ['https://www.ardsleypubliclibrary.org/adults.html',          'adult'],
    ['https://www.ardsleypubliclibrary.org/teen-scene.html',      'kids'],
    ['https://www.ardsleypubliclibrary.org/preschool-place.html', 'kids'],
    ['https://www.ardsleypubliclibrary.org/school-age-kids.html', 'kids'],
  ];
  const events = [];

  for (const [url, category] of pages) {
    const html = await fetchHtml(url);
    if (!html) continue;
    const $ = cheerio.load(html);
    $('nav, header, footer, script, style').remove();

    $('div.paragraph, p, h2.wsite-content-title').each((_, el) => {
      const $el = $(el);
      const $clone = $el.clone();
      $clone.find('br').replaceWith(' ');
      const text = ardsleyClean($clone.text());
      if (!text) return;

      // Category is fixed by which of Ardsley's 4 dedicated pages this came
      // from — the site already sorts events by audience, so no need to
      // second-guess it from description text the way ambiguous-source
      // libraries need (widenIfAllAges intentionally not used here).
      const recurring = ardsleyParseWeeklyRecurring(text, cutoff, maxAhead);
      if (recurring.length) {
        for (const r of recurring) {
          if (/^click here/i.test(r.title)) continue;
          for (const de of r.events) {
            events.push({ date: de.date, time: de.time, title: r.title, url, library: 'ardsley', category });
          }
        }
        return;
      }

      const dateEvents = ardsleyParseExplicitList(text, cutoff, maxAhead);
      if (!dateEvents.length) return;
      const title = ardsleyExtractTitleDom($, $el, text);
      if (!title || title.length < 4 || /^click here/i.test(title)) return;
      for (const de of dateEvents) {
        events.push({ date: de.date, time: de.time, title, url, library: 'ardsley', category });
      }
    });
    await sleep(300);
  }

  // Deduplicate
  const seen = new Set();
  return events.filter(e => {
    const k = `${e.title}|${dateKey(e.date)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}


// --- 9. Harrison Public Library (custom LibCal proxy API)
// Returns JSONP-wrapped JSON for a date range; branches filtered by category name

// Was hitting harrisonpl.org's own WordPress theme wrapper around LibCal's
// API, which went behind a Cloudflare Managed Challenge at some point before
// Dec 2026 — unlike Bedford's/Field's Sucuri blocks, this one held even
// against the got-scraping and Cloudflare Worker fallbacks in production
// (Cloudflare almost certainly scores GitHub Actions' known datacenter IPs
// harshly regardless of request fingerprint). But the URL path itself says
// "libcal" — Harrison runs on LibCal under the hood, same as Dobbs Ferry,
// and LibCal exposes its own harrisonpl.libcal.com subdomain directly,
// completely unprotected by Harrison's own site's Cloudflare layer. Hitting
// that instead sidesteps the block entirely rather than needing to solve it.
async function scrapeHarrisonBranch(branchCategory, libraryKey) {
  const cutoff  = today();
  const events  = [];
  const headers = { ...FETCH_HEADERS, 'X-Requested-With': 'XMLHttpRequest' };

  let page = 1;
  while (true) {
    const url = `https://harrisonpl.libcal.com/ajax/calendar/list?c=-1&date=0000-00-00&perpage=100&page=${page}`;
    let j;
    try {
      const text = await fetchHtml(url, 20_000, headers);
      if (!text) break;
      j = JSON.parse(text);
    } catch (e) {
      console.log(`    [warn] Harrison LibCal ${libraryKey} page ${page}: ${e.message}`);
      break;
    }
    if (!j.results?.length) break;

    for (const e of j.results) {
      const cats = (e.categories_arr || []).map(c => c.name.trim().toUpperCase());
      if (!cats.includes(branchCategory)) continue;

      const ymd = String(e.ymd || '');
      if (ymd.length !== 8) continue;
      const eventDate = new Date(
        parseInt(ymd.slice(0, 4)),
        parseInt(ymd.slice(4, 6)) - 1,
        parseInt(ymd.slice(6, 8))
      );
      if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;

      const audNames = (e.audiences || []).map(a => a.name.toLowerCase());
      let category = 'adult'; // no age signal at all defaults to adult, not both
      const hasKids  = audNames.some(a => /kid|child/.test(a));
      const hasAdult = audNames.some(a => /adult|young adult/.test(a));
      if (hasKids && hasAdult) category = 'both';
      else if (hasKids)        category = 'kids';
      else if (hasAdult)       category = 'adult';
      category = widenIfAllAges(category, e.description);

      const timeStr = e.start && e.end ? `${e.start} – ${e.end}` : (e.start || '');
      const title   = (e.title || '').trim();
      if (!title) continue;

      events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: libraryKey, category });
    }

    const totalPages = Math.ceil((j.total_results || 0) / 100);
    if (page >= totalPages) break;
    page++;
    await sleep(300);
  }

  return events;
}

async function scrapeHarrisonHalperin() { return scrapeHarrisonBranch('DOWNTOWN HARRISON', 'harrison_halperin'); }

// West Harrison branch is closed INDEFINITELY (confirmed directly by the
// user, Dec 2026). LibCal's "WEST HARRISON" category tag is stale while
// the branch sits unstaffed — every currently-tagged event is actually at
// Halperin, confirmed directly. Self-healing instead of a hardcoded block:
// check the branch's own page for its literal closure notice (the one
// genuinely reliable signal here, since it's actively maintained either
// way — closed or open) and return nothing while it's there. The moment
// it's gone, attempt the exact same branch-filtered scrape Halperin uses —
// once the branch is actually staffed again, the library should maintain
// the "WEST HARRISON" tag correctly again too, the same reason Halperin's
// tag is trustworthy now. Also emails a heads-up on that transition so a
// human double-checks rather than silently trusting it forever unverified.
async function scrapeHarrisonWest() {
  // REVERTED (Dec 2026) — this used to auto-attempt a re-scrape the moment
  // the closure notice looked gone, trusting a single fetch. That single
  // fetch can be wrong (confirmed: a later direct re-check of the exact
  // same page found the notice correctly still there — the live site had
  // briefly shown 38 bogus "West Harrison" events, actually Halperin's,
  // from one transient bad read). One glimpse is not enough evidence to
  // put unverified data on the live site. Now always returns nothing;
  // the closure check only ever sends a heads-up email, never acts on
  // its own. Do not re-add auto-scraping here without first requiring
  // several CONSECUTIVE confirmations (same pattern as the silent-library
  // alert threshold), not a single read.
  const html = await fetchHtml('https://www.harrisonpl.org/events/west-harrison');
  if (html && !/west harrison branch is[\s\S]{0,40}closed/i.test(html)) {
    // Log what was actually fetched this one time it happened (Dec 2026)
    // we had no evidence afterward — re-checking later just found the
    // notice correctly there again, which proves nothing about what the
    // ORIGINAL failed fetch actually contained. Capturing a snippet here
    // means next time, the run's own log has the real evidence instead of
    // relying on a later re-check that may not reproduce the same state.
    console.log('\n[alert] West Harrison closure notice not found on their page this run — may have reopened, or may just be a bad read. Not acting on it automatically.');
    console.log(`    html length: ${html.length}`);
    console.log(`    snippet: ${html.slice(0, 500).replace(/\s+/g, ' ')}`);
    await sendEmail(
      'Westchester Library Events: West Harrison closure notice not found this run',
      `Harrison's own West Harrison page (https://www.harrisonpl.org/events/west-harrison) didn't show the ` +
      `closure notice on this run's fetch. This could mean the branch reopened — or could just be a bad/partial ` +
      `read (confirmed to happen at least once: a direct re-check of the same page right after found the notice ` +
      `correctly still there). No scraping was attempted either way. If you've independently confirmed the branch ` +
      `is actually open again, ask for this to be manually re-verified and re-enabled — don't treat this email ` +
      `alone as confirmation.`,
      'West Harrison closure notice not found (no action taken)'
    );
  }
  return [];
}


// --- 10. Field Library (Peekskill) — Tribe Events REST API

async function scrapeFieldLibrary() {
  const cutoff   = today();
  const events   = [];
  const todayStr = new Date().toISOString().slice(0, 10);

  function fmt12(t) {
    if (!t) return '';
    const [h, m] = t.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}${ap}`;
  }

  try {
    let page = 1;
    while (true) {
      const url = `https://www.thefieldlibrary.org/wp-json/tribe/events/v1/events?per_page=50&start_date=${todayStr}&page=${page}`;
      const r   = await fetchWithSucuriBypass(url, { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) break;
      const j = await r.json();
      if (!j.events?.length) break;

      for (const e of j.events) {
        const cats = (e.categories || []).map(c => c.name.toLowerCase());
        let category = 'adult';
        if (cats.some(c => /child|famil|kid|teen|tween|youth/.test(c))) category = 'kids';
        else if (cats.some(c => /adult|senior/.test(c))) category = 'adult';
        category = widenIfAllAges(category, e.description, e.excerpt);

        const eventDate = new Date(e.start_date.slice(0, 10) + 'T00:00:00');
        if (isNaN(eventDate.getTime()) || eventDate < cutoff) continue;

        const timeStr = e.start_date.slice(11, 16)
          ? fmt12(e.start_date.slice(11, 16)) + (e.end_date ? ' – ' + fmt12(e.end_date.slice(11, 16)) : '')
          : '';
        const title = (e.title || '').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c));
        events.push({ date: eventDate, time: timeStr, title, url: e.url || '', library: 'field_library', category });
      }
      if (page >= (j.total_pages || 1)) break;
      page++;
      await sleep(300);
    }
  } catch (e) {
    console.log(`    [error] Field Library: ${e.message}`);
  }
  return events;
}


// --- 10. Pelham (Events Manager — no category tags, but categorized from title+description)

const ABBR_MONTH = { Jan:1, Feb:2, Mar:3, Apr:4, May:5, Jun:6, Jul:7, Aug:8, Sep:9, Oct:10, Nov:11, Dec:12 };

async function scrapePelham() {
  const cutoff  = today();
  const events  = [];
  const months  = getMonths(3);

  function parsePelhamDate(day, abbr, fetchYear, fetchMonth) {
    const monthNum = ABBR_MONTH[abbr];
    if (!monthNum || !day) return null;
    // We know which month page we're fetching — pick the year that puts this
    // date closest to it (handles Dec/Jan page borders without ever rolling a
    // just-passed date a full year into the future).
    const anchor = new Date(fetchYear, fetchMonth - 1, 15).getTime();
    let best = null;
    for (const y of [fetchYear - 1, fetchYear, fetchYear + 1]) {
      const d = new Date(y, monthNum - 1, parseInt(day));
      if (best === null || Math.abs(d.getTime() - anchor) < Math.abs(best.getTime() - anchor)) best = d;
    }
    return best >= cutoff ? best : null;
  }

  function slugToTitle(slug) {
    // Remove date patterns (YYYY-MM-DD) and trailing numeric suffix
    return slug
      .replace(/-?\d{4}-\d{2}-\d{2}/g, '')  // remove all date segments
      .replace(/-\d+$/, '')                   // remove trailing -N
      .replace(/-/g, ' ')
      .trim()
      .replace(/\b\w/g, l => l.toUpperCase());
  }

  const seen = new Set();
  for (const [year, month] of months) {
    const url = `https://www.pelhamlibrary.org/calendar/?mo=${month}&yr=${year}`;
    const html = await fetchHtml(url, 20_000, FIREFOX_HEADERS);
    if (!html) continue;
    const $ = cheerio.load(html);

    $('.em-event, li.em-event').each((_, el) => {
      const $el   = $(el);
      const day   = $el.find('.date .day').text().trim();
      const abbr  = $el.find('.date .month').text().trim();
      const eventDate = parsePelhamDate(day, abbr, year, month);
      if (!eventDate) return;

      const href  = $el.find('a[href*="/programs/"], a[href*="/event/"], a.em-item-read-more').last().attr('href') || '';
      const slug  = href.split('/').filter(Boolean).pop() || '';
      const title = slugToTitle(slug);
      if (!title || title.length < 3) return;

      const key = `${title}|${dateKey(eventDate)}`;
      if (seen.has(key)) return;
      seen.add(key);

      const timeRaw = $el.find('.em-event-time').text().replace(/<br\s*\/?>/gi, ' ').replace(/\s+/g, ' ').trim();

      const desc = $el.find('.em-item-desc').first().text();
      const blob = (title + ' ' + desc).toLowerCase();
      let category = 'adult';
      if (/child|kid|preschool|famil|baby|toddler|school.age|storytime|story.time|puppet|lego|pok[eé]|youth|teen|tween/.test(blob)) category = 'kids';
      category = widenIfAllAges(category, desc);

      events.push({ date: eventDate, time: timeRaw, title, url: href, library: 'pelham', category });
    });
    await sleep(400);
  }
  return events;
}


// --- 11. Hastings Public Library (SimpleCalendar WordPress plugin over Google Calendar)
// Uses admin-ajax.php POST to fetch each month's grid.

async function scrapeHastings() {
  const cutoff  = today();
  const events  = [];
  const months  = getMonths(3);
  const ajaxUrl = 'https://hastingslibrary.org/wp-admin/admin-ajax.php';
  const calId   = 3486;

  for (const [year, month] of months) {
    const body = `action=simcal_default_calendar_draw_grid&month=${month}&year=${year}&id=${calId}`;
    let html;
    try {
      const r = await fetch(ajaxUrl, {
        method: 'POST',
        headers: { ...FETCH_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      html = j.data || '';
    } catch (e) {
      console.log(`    [warn] Hastings ${year}/${month}: ${e.message}`);
      continue;
    }

    const $ = cheerio.load(html);
    $('li.simcal-event').each((_, el) => {
      const $el   = $(el);
      const title = $el.find('.simcal-event-title').first().text().trim();
      if (!title || title.length < 3) return;
      if (/library (is |will be )?closed/i.test(title)) return;

      const dateContent = $el.find('.simcal-event-start-date').first().attr('content') || '';
      const datePart    = dateContent.slice(0, 10);
      if (!datePart.match(/^\d{4}-\d{2}-\d{2}$/)) return;
      const eventDate = new Date(datePart + 'T00:00:00');
      if (isNaN(eventDate.getTime()) || eventDate < cutoff) return;

      const startTime = dateContent.slice(11, 16);
      const endContent = $el.find('.simcal-event-end-time').first().attr('content') || '';
      const endTime = endContent.slice(11, 16);
      const fmt12 = t => {
        if (!t || t === '00:00') return '';
        const [h, m] = t.split(':').map(Number);
        const ap = h >= 12 ? 'pm' : 'am';
        return `${h === 0 ? 12 : h > 12 ? h - 12 : h}:${String(m).padStart(2, '0')}${ap}`;
      };
      const timeStr = endTime ? `${fmt12(startTime)} – ${fmt12(endTime)}` : fmt12(startTime);

      const gcalLink = $el.find('a[href*="google.com/calendar/event"]').attr('href') || '';

      const desc = $el.find('.simcal-event-description').first().text();
      const blob = (title + ' ' + desc).toLowerCase();
      let category = 'adult';
      if (/child|kid|preschool|famil|baby|toddler|school.age|storytime|story.time|puppet|lego|pok[eé]|youth|teen|tween/.test(blob)) category = 'kids';
      category = widenIfAllAges(category, desc);

      events.push({ date: eventDate, time: timeStr, title, url: gcalLink, library: 'hastings', category });
    });
    await sleep(400);
  }

  // Deduplicate (recurring events appear on every occurrence)
  const seen = new Set();
  return events.filter(e => {
    const k = `${e.title}|${dateKey(e.date)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}


// --- 12. Ruth Keeler Memorial Library (Tockify API)

async function scrapeRuthKeeler() {
  const cutoff = today();
  const events = [];
  const now    = Date.now();

  // Only adult calendar found; children's calname not public. Events default to
  // 'adult' since that's what this calendar's own titles/content are (confirmed
  // by audit), but widenIfAllAges below catches the occasional program (e.g.
  // "Collaging") whose description explicitly says all ages are welcome.
  for (const calname of ['rkmladult']) {
    let j;
    try {
      const r = await fetch(
        `https://api.tockify.com/api/ngevent?calname=${calname}&max=200&startDate=${now}`,
        { headers: FETCH_HEADERS, signal: AbortSignal.timeout(20_000) }
      );
      if (!r.ok) continue;
      j = await r.json();
    } catch (e) {
      console.log(`    [warn] Ruth Keeler ${calname}: ${e.message}`);
      continue;
    }

    for (const e of (j.events || [])) {
      const startMs = e.when?.start?.millis;
      if (!startMs || startMs < now) continue;
      const eventDate = new Date(startMs);
      if (eventDate < cutoff) continue;
      const title = (e.content?.summary?.text || '').trim();
      if (!title) continue;
      const endMs    = e.when?.end?.millis;
      const fmt = ms => {
        const d = new Date(ms);
        let h = d.getHours(), m = d.getMinutes();
        const ap = h >= 12 ? 'pm' : 'am';
        h = h === 0 ? 12 : h > 12 ? h - 12 : h;
        return `${h}:${String(m).padStart(2,'0')}${ap}`;
      };
      const timeStr   = endMs ? `${fmt(startMs)} – ${fmt(endMs)}` : fmt(startMs);
      const eventUrl  = `https://tockify.com/rkmladult/detail/${e.eid.uid}/${e.eid.tid}`;
      const category  = widenIfAllAges('adult', e.content?.description?.text);
      events.push({ date: new Date(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate()), time: timeStr, title, url: eventUrl, library: 'ruth_keeler', category });
    }
    await sleep(300);
  }
  return events;
}

// --- Somers Library (Assabet Interactive calendar, embedded via iframe on
// the library's own WordPress site at /calendar-of-events/). Server-rendered
// HTML with explicit category-* classes per event (category-children,
// category-teen, category-adult, category-older-adults-seniors, etc.) —
// one of the cleanest, most reliable sources in this project, no bot
// protection encountered. Month pages are at /calendar/{year}-{month-name}/.
async function scrapeSomers() {
  const cutoff  = today();
  const events  = [];
  const now     = new Date();
  const months3 = [];
  for (let i = 0; i < 3; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months3.push({ year: d.getFullYear(), monthName: MONTH_NAMES[d.getMonth()].toLowerCase() });
  }

  for (const { year, monthName } of months3) {
    const url  = `https://somerslibrary.assabetinteractive.com/calendar/${year}-${monthName}/`;
    const html = await fetchHtml(url);
    if (!html) continue;
    const $ = cheerio.load(html);

    // e.g. "10:30—11:30 AM" — the site elides AM/PM on the start time when
    // both ends share the same period, leaving it to be inferred by a human
    // reader. Our shared sort/display logic requires every time to carry
    // its own AM/PM explicitly, so add it here before it leaves this
    // scraper (found via a Dec 2026 report: events were both mislabeled
    // and sorted out of order — e.g. a 10am event showing below an 11am
    // one — because parseStartMinutes() was matching the END time's AM/PM
    // as if it belonged to the start).
    const fixAmPm = raw => raw.replace(
      /^(\d{1,2}:\d{2})(?!\s*[ap]m)(\s*[-–—]\s*)(\d{1,2}:\d{2}\s*([ap]m))/i,
      (_, start, sep, endFull, ampm) => `${start} ${ampm.toUpperCase()}${sep}${endFull}`
    );

    $('.listing-event').each((_, el) => {
      const $el = $(el);
      const classes = $el.attr('class') || '';
      const cats    = [...classes.matchAll(/category-([a-z0-9-]+)/g)].map(m => m[1]);

      const dayText = $el.find('.event-day').first().clone().find('.sr-only').remove().end().text().trim();
      const eventDate = parseDateStr(`${dayText}, ${year}`);
      if (!eventDate || eventDate < cutoff) return;

      const hasKids  = cats.some(c => c === 'children' || c === 'teen');
      const hasAdult = cats.some(c => c === 'adult' || c === 'older-adults-seniors');
      let category = 'adult'; // no age signal at all defaults to adult, not both
      if (hasKids && hasAdult) category = 'both';
      else if (hasKids)        category = 'kids';
      else if (hasAdult)       category = 'adult';
      category = widenIfAllAges(category, $el.find('.event-description-excerpt').first().text());

      // Multi-slot groups (Tech Help Appointment, "Read to Jude the Therapy
      // Dog (4 events)", etc.) — on the real site, clicking the group
      // doesn't lead to one bookable page, it reveals these individually-
      // linked slots instead (confirmed directly, Dec 2026). Emit one real
      // event per slot, using each slot's own time/title/link, rather than
      // one grouped entry with the parent card's (non-functional) link.
      const childEvents = $el.find('.event-collapsible-child-events-event');
      if (childEvents.length) {
        childEvents.each((_, childEl) => {
          const $child = $(childEl);
          const childLink = $child.find('.event-collapsible-child-events-event-title a').first();
          const title = childLink.text().trim();
          if (!title) return;
          const href = childLink.attr('href') || '';
          const timeStr = fixAmPm(
            $child.find('.event-collapsible-child-events-event-time .event-time').first().text().trim().replace(/\s+/g, ' ')
          );
          events.push({ date: eventDate, time: timeStr, title, url: href, library: 'somers', category });
        });
        return;
      }

      const link  = $el.find('h3 a').first();
      const title = link.clone().find('.event-collapsible-expander').remove().end().text().trim();
      if (!title) return; // e.g. plain "branch-closed" entries with no h3 link
      const timeStr = fixAmPm($el.find('.event-time').first().text().trim().replace(/\s+/g, ' '));
      const href = link.attr('href') || '';

      events.push({ date: eventDate, time: timeStr, title, url: href, library: 'somers', category });
    });
    await sleep(400);
  }
  return events;
}

// --- Purchase Free Library (Squarespace calendar block). The ?format=json
// "upcoming" field looked promising but filters by "starting from right
// now," not "starting from today" — same trap already found on a totally
// different platform (Pound Ridge/librarycalendar.com): an event earlier
// today silently disappears from it for the rest of the day (confirmed
// Dec 2026: a same-day "Knitting Circle" the user saw live on the site
// was completely absent from "upcoming" by evening). The plain rendered
// page doesn't have this problem — it lists every event, past and future,
// unpaginated — so date filtering is done here ourselves instead of
// trusting Squarespace's own "upcoming" logic. No structured category/tag
// data on any event (confirmed by inspection), so category is inferred
// from title/description keywords like several other scrapers.
async function scrapePurchase() {
  const cutoff = today();
  const events = [];
  const seen   = new Set();

  const html = await fetchHtml('https://www.purchasefreelibrary.org/calendar');
  if (!html) return events;
  const $ = cheerio.load(html);

  $('.eventlist-event').each((_, el) => {
    const $el   = $(el);
    const link  = $el.find('.eventlist-title-link').first();
    const title = link.text().trim();
    if (!title) return;

    const dateAttr = $el.find('time.event-date').first().attr('datetime');
    if (!dateAttr) return;
    const [y, m, d] = dateAttr.split('-').map(Number);
    const eventDate = new Date(y, m - 1, d);
    if (eventDate < cutoff) return;

    const key = `${title}|${dateKey(eventDate)}`;
    if (seen.has(key)) return;
    seen.add(key);

    const startText = $el.find('.event-time-localized-start').first().text().trim();
    const endText   = $el.find('.event-time-localized-end').first().text().trim();
    const timeStr   = endText ? `${startText} – ${endText}` : startText;

    const href     = link.attr('href') || '';
    const eventUrl = href.startsWith('http') ? href : `https://www.purchasefreelibrary.org${href}`;

    const t = title.toLowerCase();
    let category = 'adult';
    if (/child|kid|toddler|baby|preschool|storytime|story\s*time|teen|tween|youth|family|families/.test(t)) category = 'kids';
    category = widenIfAllAges(category, $el.find('.eventlist-description').first().text());

    events.push({ date: eventDate, time: timeStr, title, url: eventUrl, library: 'purchase', category });
  });

  return events;
}

// --- 13. Port Chester-Rye Brook Library (Upto.com embedded calendar)
// The website embeds an Upto.com calendar (ID: S0OO). Each monthly page is
// server-rendered HTML at upto.com/embedded/plugin/S0OO/YYYY-MM-01.
// Events have data-duration="Day, Month DDth, H:MMam - H:MMpm" for date/time parsing.

const UPTO_MONTH_MAP = {
  January:1,February:2,March:3,April:4,May:5,June:6,
  July:7,August:8,September:9,October:10,November:11,December:12
};

async function scrapePortChester() {
  const cutoff = today();
  const events  = [];
  const months  = getMonths(3);

  function parseUptoDuration(dur, fetchYear, fetchMonth) {
    // "Mon, April 27th, 6:30pm - 7:30pm"  or  "Fri, May 1st, All Day"
    const m = dur.match(/,\s+([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,\s*(.*)/);
    if (!m) return null;
    const monthNum = UPTO_MONTH_MAP[m[1]];
    if (!monthNum) return null;
    const day = parseInt(m[2]);
    const rest = m[3].trim();

    // Pick the year that puts this date closest to the month view being fetched
    // (never rolls a just-passed date a year forward).
    const anchor = new Date(fetchYear, fetchMonth - 1, 15).getTime();
    let eventDate = null;
    for (const y of [fetchYear - 1, fetchYear, fetchYear + 1]) {
      const d = new Date(y, monthNum - 1, day);
      if (eventDate === null || Math.abs(d.getTime() - anchor) < Math.abs(eventDate.getTime() - anchor)) eventDate = d;
    }
    if (eventDate < cutoff) return null;

    // Parse time range from remainder: "6:30pm - 7:30pm" or "All Day"
    const timeMatch = rest.match(/^(\d{1,2}:\d{2}(?:am|pm))\s*-\s*(\d{1,2}:\d{2}(?:am|pm))/i);
    let timeStr = timeMatch ? `${timeMatch[1]} – ${timeMatch[2]}` : '';
    if (!timeStr && /all.?day/i.test(rest)) timeStr = 'All day';

    return { eventDate, timeStr };
  }

  for (const [year, month] of months) {
    const url  = `https://upto.com/embedded/plugin/S0OO/${year}-${String(month).padStart(2,'0')}-01`;
    const html = await fetchHtml(url);
    if (!html) continue;
    const $ = cheerio.load(html);

    $('li[data-duration]').each((_, li) => {
      const dur = $(li).attr('data-duration') || '';
      const parsed = parseUptoDuration(dur, year, month);
      if (!parsed) return;
      const { eventDate, timeStr } = parsed;

      // Use data-event-name for a clean title (avoids span.start-time stripping issues)
      const title = ($(li).attr('data-event-name') || '').trim();
      if (!title || title.length < 3) return;
      if (/library is closed|library closed/i.test(title)) return;

      const rawHref = $(li).find('a.source-1').first().attr('href') || '';
      const url2    = rawHref.startsWith('http') ? rawHref : 'https://upto.com' + rawHref;

      // Classify by title keywords — Upto.com has no audience field
      const t = title.toLowerCase();
      let category = 'adult';
      if (/children|child|\bkids?\b|babies|baby|toddler|preschool|storytime|story\s+time|\blego\b|puppet|\bfamily\b|families|\byouth\b|school.age|elementary|teen|tween/.test(t)) category = 'kids';
      else if (/adult|senior|book\s*club|yoga|knitting|crochet|mahjong|mah.jong|film screen|lecture|mocktail|cocktail|\bwine\b|financial|medicare|insurance|\bcollege\b|career|\bjob\b|resume|genealog|esl|english as a|line danc/.test(t)) category = 'adult';

      events.push({ date: eventDate, time: timeStr, title, url: url2, library: 'port_chester', category });
    });
    await sleep(400);
  }

  // Deduplicate (border events appear in adjacent monthly views)
  const seen = new Set();
  const unique = events.filter(e => {
    const k = `${e.title}|${dateKey(e.date)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // Titles have no audience info at all here, so keyword guessing is the only
  // signal above — but each event's own detail page states the true audience
  // in plain text. Fetch each *unique* event page once (recurring events share
  // a URL across occurrences) and widen the category if it says otherwise.
  const uniqueUrls = [...new Set(unique.map(e => e.url).filter(Boolean))];
  const descriptions = new Map();
  for (const url of uniqueUrls) {
    const html = await fetchHtml(url);
    if (html) {
      const $ = cheerio.load(html);
      descriptions.set(url, $('.upto-event-description-text').first().text());
    }
    await sleep(200);
  }
  for (const e of unique) {
    e.category = widenIfAllAges(e.category, descriptions.get(e.url));
  }

  return unique;
}


// --- 14. Mount Vernon Public Library (Events Manager — no category filtering available)
// Events are server-rendered. Date formats: "April 25, 2026" or "Jun. 1 2026 6:00pm"
// All events tagged 'both' since no audience separation exists in the HTML.

const MV_ABBR_MONTH = { Jan:1,Feb:2,Mar:3,Apr:4,May:5,Jun:6,Jul:7,Aug:8,Sep:9,Oct:10,Nov:11,Dec:12 };

function parseMountVernonDate(raw) {
  const text = raw.replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  // Standard format: "April 25, 2026"
  let d = parseDateStr(text);
  if (d) return d;
  // Abbreviated format: "Jun. 1 2026"
  const m1 = text.match(/^([A-Za-z]{3})\.?\s+(\d{1,2})\s+(\d{4})/);
  if (m1) {
    const mn = MV_ABBR_MONTH[m1[1]];
    if (mn) return new Date(parseInt(m1[3]), mn - 1, parseInt(m1[2]));
  }
  // New format: "21 May 26" (DD Mon YY)
  const m2 = text.match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2})$/);
  if (m2) {
    const mn = MV_ABBR_MONTH[m2[2]];
    if (mn) return new Date(2000 + parseInt(m2[3]), mn - 1, parseInt(m2[1]));
  }
  return null;
}

async function scrapeMountVernon() {
  const cutoff = today();
  const events = [];
  const seen   = new Set();

  // Step 1: scrape events page to get title+date+url+category from section headings
  const categoryMap = new Map(); // key: "title|YYYY-MM-DD" → category
  const html = await fetchHtml('https://mountvernonpubliclibrary.org/events/', 120_000);
  if (html && html.length > 100) {
    const $ = cheerio.load(html);
    $('li.widget').each((_, widget) => {
      const heading = $(widget).find('h3.widgettitle').text().trim().toLowerCase();
      let category = 'adult';
      if (/kids|children|teen|tween|youth/.test(heading)) category = 'kids';

      $(widget).find('.em-item.em-event').each((_, el) => {
        const $el     = $(el);
        const titleEl = $el.find('.em-item-name a, h3.em-item-title a').first();
        const title   = titleEl.text().trim();
        const dateRaw = $el.find('.em-event-date span:not(.em-icon)').first().text().replace(/\s+/g, ' ').trim();
        const eventDate = parseMountVernonDate(dateRaw.split(/\s*-\s+/)[0].trim());
        if (!title || !eventDate || isNaN(eventDate.getTime())) return;
        categoryMap.set(`${title}|${dateKey(eventDate)}`, category);
      });
    });
  }

  // Step 2: RSS feed for times (and fallback category via description)
  const xml = await fetchHtml('https://mountvernonpubliclibrary.org/?post_type=event&feed=ical', 120_000);
  if (!xml || xml.length < 100) return events;

  const $x = cheerio.load(xml, { xmlMode: true });
  $x('item').each((_, el) => {
    const title = $x(el).find('title').text().trim();
    const url   = $x(el).find('link').text().trim();
    const desc  = $x(el).find('description').text();
    if (!title || title.length < 3 || /library.+closed|closed.+library/i.test(title)) return;

    const dateMatch = desc.match(/([A-Za-z]+ \d{1,2}, \d{4})/);
    if (!dateMatch) return;
    const eventDate = parseDateStr(dateMatch[1]);
    if (!eventDate || isNaN(eventDate.getTime()) || eventDate < cutoff) return;

    const timeMatch = desc.match(/(\d{1,2}:\d{2}\s*[ap]m\s*-\s*\d{1,2}:\d{2}\s*[ap]m)/i);
    const timeStr   = timeMatch ? timeMatch[1].trim() : 'All day';

    const key = `${title}|${dateKey(eventDate)}`;
    if (seen.has(key)) return;
    seen.add(key);

    // Use section-heading category if available, otherwise fall back to keywords then 'adult'
    let category = categoryMap.get(key);
    if (!category) {
      if (/child|kid|baby|toddler|preschool|storytime|story.time|puppet|teen|tween|youth/i.test(title)) category = 'kids';
      else category = 'adult';
    }
    category = widenIfAllAges(category, desc);

    events.push({ date: eventDate, time: timeStr, title, url, library: 'mount_vernon', category });
  });

  return events;
}


// HTML generation
// ---------------------------------------------------------------------------

function generateHtml(allEvents, preselect = null, pageMeta = null) {
  const meta = {
    title:         'Westchester Library Events',
    description:   'Upcoming events at Westchester County public libraries, updated daily. Filter by one or more libraries and by age group — kids, adults, or all — to create your own custom list of events.',
    canonicalPath: '/',
    ownKey:       null,
    ...pageMeta,
  };
  // Deduplicate — if same event appears in both kids and adult fetch, mark as 'both'.
  // Key on URL, not title: two genuinely different real events (e.g. two
  // separate same-day appointment slots) can share identical title text
  // (confirmed via Somers' "Tech Help Appointment" slots, Dec 2026 — this
  // key used to silently collapse them into one, keeping whichever was
  // processed first). URL is what actually identifies a distinct real
  // event throughout this file; fall back to title only when a scraper
  // doesn't provide one at all.
  const eventMap = new Map();
  for (const e of allEvents) {
    const key = `${e.library}|${dateKey(e.date)}|${e.url || e.title}`;
    if (eventMap.has(key)) {
      const ex = eventMap.get(key);
      if (ex.category !== e.category) ex.category = 'both';
    } else {
      eventMap.set(key, { ...e });
    }
  }
  // Cap the display window: we only scrape ~3 months ahead, so anything beyond
  // that is either a scraper date bug or far-future recurring-series noise.
  const t0 = today();
  const displayCap = new Date(t0.getFullYear(), t0.getMonth() + 4, 1);
  // Most library platforms have no structured "cancelled" field — staff instead
  // rename the event title (e.g. "Cancelled - Adult Mahjong"). Catch that here so
  // it's filtered on every generated page regardless of which scraper found it.
  const CANCELLED_RE = /\b(cancell?ed|postponed)\b/i;
  const unique = [...eventMap.values()]
    .filter(e => e.date < displayCap)
    .filter(e => !CANCELLED_RE.test(e.title));

  // Normalise all time strings before sorting
  for (const e of unique) e.time = normalizeTimeStr(e.time);

  // Sort by date → start time (numeric) → title
  unique.sort((a, b) => {
    const dc = dateKey(a.date).localeCompare(dateKey(b.date));
    if (dc !== 0) return dc;
    return parseStartMinutes(a.time) - parseStartMinutes(b.time);
  });

  // Group by date
  const groups = new Map();
  for (const e of unique) {
    const k = dateKey(e.date);
    if (!groups.has(k)) groups.set(k, { date: e.date, events: [] });
    groups.get(k).events.push(e);
  }

  // Build day sections
  let daysHtml = '';
  for (const { date: d, events } of [...groups.values()].sort((a,b) => dateKey(a.date).localeCompare(dateKey(b.date)))) {
    let cards = '';
    for (const e of events) {
      const lib      = LIBRARIES[e.library];
      const timeHtml = e.time ? `<span class="ev-time">${e.time}</span>` : '';
      const titleHtml = e.url
        ? `<a class="ev-title" href="${e.url}" target="_blank" rel="noopener">${e.title}</a>`
        : `<span class="ev-title">${e.title}</span>`;
      cards += `<div class="event" data-lib="${e.library}" data-cat="${e.category || 'kids'}">${timeHtml}${titleHtml}<span class="badge" style="--c:${lib.color}">${lib.name}</span></div>\n`;
    }
    daysHtml += `<section class="day" data-date="${dateKey(d)}"><h2 class="day-hdr">${formatDate(d)}</h2>${cards}</section>\n`;
  }

  // Legend — alphabetical, clickable filter buttons
  const legend = Object.entries(LIBRARIES)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([key, l]) =>
      `<button class="badge filter-btn" data-lib="${key}" style="--c:${l.color}">${l.name}</button>`
    ).join('');

  const now   = new Date().toLocaleString('en-US', { weekday:'long', year:'numeric', month:'long', day:'numeric', hour:'numeric', minute:'2-digit', timeZone:'America/New_York' });
  const total = unique.length;
  const empty = '<p class="empty">No upcoming events found.</p>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<title>${meta.title}</title>
<meta name="description" content="${meta.description}">
<link rel="canonical" href="https://westchesterlibraryevents.com${meta.canonicalPath}">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #eef0f3;
  color: #1a1a1a;
  min-height: 100vh;
}
body::before {
  content: '';
  display: block;
  height: 4px;
  background: linear-gradient(90deg, #3a86ff, #f72585, #06d6a0, #ffbe0b, #8338ec);
}
header {
  background: #fafaf8;
  border-bottom: 1px solid #d8d8d8;
  padding: 18px 24px 14px;
}
h1 { font-size: 1.55rem; font-weight: 800; letter-spacing: -.02em; margin-bottom: 4px; color: #1d3461; }
.meta { font-size: .82rem; color: #666; margin-bottom: 12px; }
.lib-subtitle { font-size: .95rem; font-weight: 600; margin-bottom: 6px; }
.lib-subtitle.hidden { display: none; }
.legend { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.legend.closed { display: none !important; }
main {
  max-width: 740px;
  margin: 24px auto;
  padding: 0 16px 48px;
}
.day {
  background: #fff;
  border-radius: 12px;
  margin-bottom: 14px;
  overflow: hidden;
  box-shadow: 0 2px 8px rgba(0,0,0,.09);
}
.day-hdr {
  font-size: .93rem;
  font-weight: 700;
  padding: 10px 16px;
  background: #f4f4f2;
  border-bottom: 1px solid #ececec;
  border-left: 4px solid #3a86ff;
  color: #1d3461;
}
.event {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  border-bottom: 1px solid #f3f3f3;
  flex-wrap: wrap;
}
.event:last-child { border-bottom: none; }
.event:hover { background: #f9f9f9; }
.ev-time {
  font-size: .8rem;
  color: #555;
  white-space: nowrap;
  min-width: 140px;
  flex-shrink: 0;
}
.ev-title {
  flex: 1;
  font-size: .92rem;
  color: #1a1a1a;
  text-decoration: none;
}
a.ev-title:hover { text-decoration: underline; }
.badge {
  display: inline-block;
  font-size: .68rem;
  font-weight: 700;
  color: #fff;
  background: var(--c, #888);
  padding: 3px 9px;
  border-radius: 20px;
  white-space: nowrap;
  flex-shrink: 0;
}
.empty {
  text-align: center;
  color: #888;
  padding: 48px 16px;
  font-size: 1rem;
}
@media (max-width: 520px) {
  .ev-time { min-width: 0; width: 100%; }
}
.filter-btn {
  cursor: pointer;
  border: none;
  transition: background .15s, color .15s;
}
.filter-btn.off {
  background: #aaa !important;
  color: #fff !important;
}
.filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.filter-label {
  font-size: .82rem;
  font-weight: 700;
  color: #333;
  white-space: nowrap;
}
.cat-filter {
  display: flex;
  gap: 6px;
}
.cat-btn {
  font-size: .82rem;
  font-weight: 600;
  border: 2px solid #ccc;
  border-radius: 20px;
  padding: 4px 14px;
  background: none;
  cursor: pointer;
  color: #555;
  transition: background .15s, color .15s, border-color .15s;
}
.cat-btn.active { background: #1a1a1a; border-color: #1a1a1a; color: #fff; }
.filter-controls {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}
.ctrl-btn {
  font-size: .75rem;
  font-weight: 600;
  background: none;
  border: 1px solid #aaa;
  border-radius: 20px;
  padding: 3px 10px;
  cursor: pointer;
  color: #333;
}
.ctrl-btn:hover { background: #f0f0f0; }
.lib-toggle-btn {
  font-size: .75rem;
  background: none;
  border: 1px solid #aaa;
  border-radius: 20px;
  padding: 3px 12px;
  cursor: pointer;
  color: #333;
  font-weight: 600;
}
.lib-toggle-btn:hover { background: #f0f0f0; }
.jump-input {
  font-size: .82rem;
  font-weight: 600;
  color: #333;
  border: 1px solid #aaa;
  border-radius: 20px;
  padding: 3px 10px;
  background: none;
  cursor: pointer;
  outline: none;
  width: 150px;
  box-sizing: border-box;
}
.jump-input:focus { border-color: #3a86ff; }
.event.hidden { display: none; }
.day.hidden { display: none; }
.day.date-filtered { display: none; }
@media (max-width: 640px) {
  header { padding: 12px 16px 10px; }
  h1 { font-size: 1.2rem; }
  .meta { font-size: .75rem; margin-bottom: 6px; }
  .cat-btn { padding: 5px 14px; min-height: 36px; }
  .ctrl-btn { padding: 4px 10px; min-height: 32px; }
  .lib-toggle-btn { padding: 4px 12px; min-height: 32px; }
  main { margin: 10px auto; padding: 0 10px 32px; }
  .day { margin-bottom: 10px; border-radius: 8px; }
  .day-hdr { padding: 8px 12px; font-size: .88rem; }
  .event { padding: 8px 12px; gap: 6px; }
  .ev-time { min-width: 0; width: 100%; }
  .badge { font-size: .65rem; }
  .legend { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-top: 6px; }
  .filter-btn { font-size: .68rem; padding: 3px 8px; min-height: 0; border-radius: 6px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .jump-input { font-size: 16px; } /* prevent iOS auto-zoom on focus */
}
</style>
${GA_MEASUREMENT_ID !== 'G-XXXXXXXXXX' ? `<script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${GA_MEASUREMENT_ID}');
</script>` : ''}
</head>
<body>
<header>
  <h1>Westchester Library Events</h1>
  ${meta.ownKey ? `<p class="lib-subtitle" id="lib-subtitle" style="color:${LIBRARIES[meta.ownKey].color}">Showing: ${LIBRARIES[meta.ownKey].name}</p>` : ''}
  <p class="meta">
    Updated: ${now} &nbsp;·&nbsp; ${total} upcoming event${total !== 1 ? 's' : ''} &nbsp;·&nbsp; Contact: <a href="mailto:admin@westchesterlibraryevents.com" style="color:inherit">admin@westchesterlibraryevents.com</a> &nbsp;·&nbsp; <a href="/privacy.html" style="color:inherit">Privacy Policy</a>
  </p>
  <div class="filter-row">
    <span class="filter-label">Events:</span>
    <div class="cat-filter">
      <button class="cat-btn active" data-cat="all">All</button>
      <button class="cat-btn" data-cat="kids">Kids</button>
      <button class="cat-btn" data-cat="adult">Adults</button>
    </div>
  </div>
  <div class="filter-row">
    <span class="filter-label">Libraries:</span>
    <div class="filter-controls">
      <button class="ctrl-btn" id="btn-all">Select All</button>
      <button class="ctrl-btn" id="btn-none">Deselect All</button>
      <button class="lib-toggle-btn" id="btn-toggle-libs">Hide</button>
    </div>
  </div>
  <div class="filter-row">
    <span class="filter-label">Date (optional):</span>
    <input type="date" id="date-jump" class="jump-input" aria-label="Jump to date">
    <button id="date-clear" class="ctrl-btn" style="display:none">✕ All dates</button>
  </div>
  <div class="filter-row">
    <span class="filter-label">Search (optional):</span>
    <input type="search" id="event-search" class="jump-input" aria-label="Search events by keyword">
  </div>
  <div class="legend" id="lib-legend">${legend}</div>
</header>
<main>
  ${unique.length ? daysHtml : empty}
</main>
${GENERATE_LIBRARY_PAGES ? `<footer style="max-width:900px;margin:0 auto;padding:20px 16px 36px;text-align:center;">
  <p style="font-size:.62rem;color:#c9c9c9;line-height:2;">
    ${Object.entries(LIBRARIES)
      .sort(([, a], [, b]) => a.name.localeCompare(b.name))
      .filter(([key]) => key !== meta.ownKey)
      .map(([key, l]) => `<a href="/${librarySlug(key)}.html" style="color:#c9c9c9;text-decoration:none;">${l.name}</a>`)
      .join(' · ')}
  </p>
</footer>` : ''}
<script>
const filterBtns = document.querySelectorAll('.filter-btn');
let catMode = 'all';
const originalPreselect = ${preselect ? JSON.stringify(preselect) : 'null'};

// Label "Today"/"Tomorrow" at page-load time, not generation time — this is
// a static site regenerated on an unreliable schedule (GitHub Actions cron
// runs land hours late and vary day to day), so a label baked in server-side
// would stay stuck on whatever day the last run happened. Computing it fresh
// here means it's always correct for whoever's actually viewing the page.
// Also prunes any day-section dated before today — even on a perfectly
// successful run, the page generated at ~2:37am stays unchanged until the
// NEXT run at ~2:37am, so there's an unavoidable multi-hour window every
// night (midnight to ~2:37am) where the real calendar day has already
// advanced but the static page hasn't regenerated yet. Removed outright
// (not just hidden) so it can't reappear if a category filter's own
// show/hide logic (updateDays(), below) later re-evaluates this section
// for an unrelated reason.
function labelTodayTomorrow() {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const now = new Date();
  const todayKey = fmt.format(now);
  const tomorrowKey = fmt.format(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  document.querySelectorAll('.day').forEach(day => {
    const d = day.dataset.date;
    if (d < todayKey) { day.remove(); return; }
    const hdr = day.querySelector('.day-hdr');
    if (!hdr) return;
    const prefix = d === todayKey ? 'Today — ' : d === tomorrowKey ? 'Tomorrow — ' : '';
    hdr.textContent = prefix + hdr.textContent.replace(/^(Today|Tomorrow) — /, '');
  });
}
labelTodayTomorrow();

function updateDays() {
  document.querySelectorAll('.day').forEach(day => {
    const anyVisible = [...day.querySelectorAll('.event')].some(e => !e.classList.contains('hidden'));
    day.classList.toggle('hidden', !anyVisible);
  });
}

function updateSubtitleVisibility() {
  const subtitle = document.getElementById('lib-subtitle');
  if (!subtitle || !originalPreselect) return;
  const active   = [...filterBtns].filter(b => !b.classList.contains('off')).map(b => b.dataset.lib).sort();
  const original = [...originalPreselect].sort();
  const matches  = active.length === original.length && active.every((v, i) => v === original[i]);
  subtitle.classList.toggle('hidden', !matches);
}

let searchTerm = '';

// Plain-JS edit distance — how many single-character changes turn one word
// into another. No library needed for this; the whole function is ~15 lines.
function levenshtein(a, b) {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      curr[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], curr[j - 1]);
    }
    prev = curr;
  }
  return prev[b.length];
}

// Tolerates genuine misspellings (a dropped/extra/wrong letter), not just
// partial typing — "chss" should still find "Chess Club". Checked word by
// word against the title: every word in the search term needs a match
// somewhere in the title, either as a substring (handles partial typing,
// the common case, cheaply) or within a small edit-distance (handles real
// typos; the allowed distance scales with word length so short words don't
// match too loosely).
function fuzzyMatch(title, term) {
  if (!term) return true;
  if (title.includes(term)) return true;
  // Same event, different libraries spell it differently — "Mah Jongg" vs
  // "Mahjong" vs "MahJongg" — so also compare with spaces stripped from
  // both sides before giving up, catching a one-word search against a
  // title that happens to write it as two words (or vice versa).
  if (title.replace(/\s+/g, '').includes(term.replace(/\s+/g, ''))) return true;
  const titleWords  = title.split(/\s+/).filter(Boolean);
  const searchWords = term.split(/\s+/).filter(Boolean);
  return searchWords.every(sw => titleWords.some(tw => {
    if (tw.includes(sw)) return true;
    const maxDist = sw.length <= 5 ? 1 : 2;
    return levenshtein(sw, tw) <= maxDist;
  }));
}

function applyFilters() {
  document.querySelectorAll('.event').forEach(ev => {
    const libOff = document.querySelector('.filter-btn[data-lib="' + ev.dataset.lib + '"]')?.classList.contains('off');
    const cat    = ev.dataset.cat;
    const catOk  = catMode === 'all' || cat === catMode || cat === 'both';
    const title  = ev.querySelector('.ev-title')?.textContent.toLowerCase() || '';
    const searchOk = fuzzyMatch(title, searchTerm);
    ev.classList.toggle('hidden', libOff || !catOk || !searchOk);
  });
  updateDays();
  updateSubtitleVisibility();
}

document.getElementById('event-search').addEventListener('input', function() {
  searchTerm = this.value.trim().toLowerCase();
  applyFilters();
});

filterBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    btn.classList.toggle('off');
    applyFilters();
    if (typeof gtag !== 'undefined') gtag('event', 'library_filter', {
      library: btn.dataset.lib,
      action: btn.classList.contains('off') ? 'deselect' : 'select'
    });
  });
});

document.getElementById('btn-all').addEventListener('click', () => {
  filterBtns.forEach(b => b.classList.remove('off'));
  applyFilters();
});

document.getElementById('btn-none').addEventListener('click', () => {
  filterBtns.forEach(b => b.classList.add('off'));
  applyFilters();
});

// Toggle library list (mobile: starts open, user can collapse; desktop: always visible)
const libLegend    = document.getElementById('lib-legend');
const libToggleBtn = document.getElementById('btn-toggle-libs');
libToggleBtn.addEventListener('click', () => {
  const isClosed = libLegend.classList.toggle('closed');
  libToggleBtn.textContent = isClosed ? 'Show' : 'Hide';
});

document.querySelectorAll('.cat-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    catMode = btn.dataset.cat;
    applyFilters();
    if (typeof gtag !== 'undefined') gtag('event', 'audience_filter', { audience: btn.dataset.cat });
  });
});
const dateClearBtn = document.getElementById('date-clear');

function clearDateFilter() {
  document.getElementById('date-jump').value = '';
  document.querySelectorAll('.day[data-date]').forEach(d => d.classList.remove('date-filtered'));
  dateClearBtn.style.display = 'none';
  updateDays();
}

let dateJumpFocusTime = 0;
document.getElementById('date-jump').addEventListener('focus', () => { dateJumpFocusTime = Date.now(); });

document.getElementById('date-jump').addEventListener('change', function() {
  // iOS fires change immediately on first tap with today's date — ignore it
  if (Date.now() - dateJumpFocusTime < 500) return;
  const picked = this.value;
  if (!picked) { clearDateFilter(); return; }
  this.blur();
  const allDays = [...document.querySelectorAll('.day[data-date]')].sort(
    (a, b) => a.dataset.date.localeCompare(b.dataset.date)
  );
  // Find the first visible day on or after the picked date
  const target = allDays.find(d => d.dataset.date >= picked && !d.classList.contains('hidden'));
  allDays.forEach(d => d.classList.toggle('date-filtered', d !== target));
  dateClearBtn.style.display = target ? 'inline-block' : 'none';
  window.scrollTo({ top: 0 });
});

dateClearBtn.addEventListener('click', clearDateFilter);

// Hide any day sections that are now in the past (guards against stale HTML)
(function() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  document.querySelectorAll('.day[data-date]').forEach(sec => {
    if (sec.dataset.date < today) sec.classList.add('hidden');
  });
  updateDays();
})();
${preselect ? `
(function() {
  const keep = new Set(${JSON.stringify(preselect)});
  document.querySelectorAll('.filter-btn').forEach(btn => {
    if (!keep.has(btn.dataset.lib)) btn.classList.add('off');
  });
  applyFilters();
})();` : ''}
</script>
</body>
</html>`;
}


// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function generateSitemap() {
  const base = 'https://westchesterlibraryevents.com';
  const urls = [{ loc: `${base}/`, priority: '1.0' }];

  if (GENERATE_LIBRARY_PAGES) {
    for (const key of Object.keys(LIBRARIES)) {
      urls.push({ loc: `${base}/${librarySlug(key)}.html`, priority: '0.8' });
    }
  }

  const entries = urls.map(u =>
    `  <url>\n    <loc>${u.loc}</loc>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
  ).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}

function generatePrivacyHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<title>Privacy Policy — Westchester Library Events</title>
<style>
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #eef0f3; color: #1a1a1a; min-height: 100vh; }
body::before { content: ''; display: block; height: 4px; background: linear-gradient(90deg, #3a86ff, #f72585, #06d6a0, #ffbe0b, #8338ec); }
header { background: #fafaf8; border-bottom: 1px solid #d8d8d8; padding: 18px 24px 14px; }
h1 { font-size: 1.55rem; font-weight: 800; letter-spacing: -.02em; margin-bottom: 4px; color: #1d3461; }
.back { font-size: .82rem; color: #666; text-decoration: none; }
.back:hover { text-decoration: underline; }
main { max-width: 740px; margin: 24px auto; padding: 0 16px 48px; }
.card { background: #fff; border-radius: 12px; padding: 24px 28px; box-shadow: 0 2px 8px rgba(0,0,0,.09); }
h2 { font-size: 1.1rem; font-weight: 700; color: #1d3461; margin: 20px 0 8px; }
h2:first-child { margin-top: 0; }
p { font-size: .92rem; line-height: 1.65; color: #333; margin-bottom: 8px; }
a { color: #3a86ff; }
</style>
</head>
<body>
<header>
  <h1>Westchester Library Events</h1>
  <a class="back" href="/">← Back to calendar</a>
</header>
<main>
  <div class="card">
    <h2>Privacy Policy</h2>
    <p>This site is a free community resource listing public events at Westchester County libraries. We do not collect, store, or sell any personal information.</p>

    <h2>Google Analytics</h2>
    <p>We use Google Analytics to understand how visitors use this site. Google Analytics collects anonymous data such as pages visited, time spent on the site, general geographic region (country/state level), device type, and how you arrived at the site. Your IP address is anonymized and no personally identifiable information is collected.</p>
    <p>You can opt out of Google Analytics tracking by installing the <a href="https://tools.google.com/dlpage/gaoptout" target="_blank">Google Analytics Opt-out Browser Add-on</a>.</p>

    <h2>Cookies</h2>
    <p>Google Analytics uses cookies to distinguish visitors. We do not use any other cookies on this site.</p>

    <h2>Third-Party Links</h2>
    <p>Event links on this site point to individual library websites. We are not responsible for the privacy practices of those sites.</p>

    <h2>Contact</h2>
    <p>Questions about this policy? Email <a href="mailto:admin@westchesterlibraryevents.com">admin@westchesterlibraryevents.com</a>.</p>
  </div>
</main>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Silent-library alert email (Brevo SMTP)
// ---------------------------------------------------------------------------

async function sendEmail(subject, text, logLabel) {
  const user = process.env.BREVO_SMTP_USER;
  const pass = process.env.BREVO_SMTP_PASS;
  if (!user || !pass || !ALERT_EMAIL_TO) {
    console.log(`\n[alert] ${logLabel}, but BREVO_SMTP_USER/BREVO_SMTP_PASS/ALERT_EMAIL_TO not fully set — skipping email.`);
    return;
  }

  let nodemailer;
  try {
    nodemailer = require('nodemailer');
  } catch (_) {
    console.log('\n[alert] nodemailer not installed — skipping email.');
    return;
  }

  try {
    const transport = nodemailer.createTransport({
      host: 'smtp-relay.brevo.com',
      port: 587,
      auth: { user, pass },
    });
    await transport.sendMail({ from: ALERT_EMAIL_FROM, to: ALERT_EMAIL_TO, subject, text });
    console.log(`\n[alert] Sent email: ${logLabel}`);
  } catch (e) {
    console.log(`\n[alert] Failed to send email: ${e.message}`);
  }
}

async function sendAlertEmail(silentLibraries) {
  if (!silentLibraries.length) return;

  const lines = silentLibraries.map(l => `- ${l.name}: 0 fresh events for ${l.silentDays} day(s) in a row`);
  const text =
    `The following libraries have returned 0 fresh events for ${ALERT_SILENT_THRESHOLD}+ consecutive runs ` +
    `and are currently being shown from cached (possibly stale) data:\n\n${lines.join('\n')}\n\n` +
    `This usually means the library's website changed its layout, moved platforms, or is temporarily down. ` +
    `Check https://westchesterlibraryevents.com and the library's own site to confirm.`;

  await sendEmail(
    `Westchester Library Events: ${silentLibraries.length} library(ies) silent`,
    text,
    `silent-library email for: ${silentLibraries.map(l => l.name).join(', ')}`
  );
}


async function main() {
  const months    = getMonths(3);
  const allEvents = [];
  const cutoffToday = today();

  // Load event cache (persists across runs so sites that are temporarily down still show events)
  const CACHE_PATH = path.join(__dirname, 'events_cache.json');
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8')); } catch (_) {}

  // Load scraper health (tracks consecutive 0-fresh-event runs per library, for alerting)
  const HEALTH_PATH = path.join(__dirname, 'scraper_health.json');
  let health = {};
  try { health = JSON.parse(fs.readFileSync(HEALTH_PATH, 'utf8')); } catch (_) {}
  const todayKey = dateKey(cutoffToday);
  const silentLibraries = [];

  // Libraries that split their scrape into separate "kids" and "adult"
  // calls (most of them, via Promise.all) can double-count a single event
  // that's tagged with age-group IDs spanning both filters — it gets fetched
  // once per call, each tagging it with a different category. Found via
  // Croton (Dec 2026): "LEGO Club" tagged with both kids- and adult-range
  // age-group IDs, returned by both the kids and adult requests. Rather
  // than arbitrarily keeping one copy and silently hiding the event from
  // the category it lost, merge true duplicates (same library, same event
  // URL, same date) into the existing 'both' category, which the site's
  // own filter logic already treats as matching either audience.
  function dedupeAcrossCategories(evs) {
    const seen = new Map(); // key -> event object (kept in evs, mutated in place)
    const result = [];
    for (const ev of evs) {
      if (!ev.url) { result.push(ev); continue; }
      const key = `${ev.url}|${dateKey(ev.date)}`;
      const existing = seen.get(key);
      if (!existing) {
        seen.set(key, ev);
        result.push(ev);
      } else if (existing.category !== ev.category) {
        existing.category = 'both';
      }
      // same url+date+category: a true exact duplicate, just dropped.
    }
    return result;
  }

  function applyCache(name, evs) {
    evs = dedupeAcrossCategories(evs);
    const h = health[name] || { silentDays: 0, lastAlertDay: null };
    if (evs.length > 0) {
      cache[name] = evs.map(e => ({ ...e, date: e.date.toISOString() }));
      h.silentDays = 0;
      health[name] = h;
      return evs;
    }
    h.silentDays += 1;
    health[name] = h;
    if (h.silentDays >= ALERT_SILENT_THRESHOLD) {
      const daysSinceAlert = h.lastAlertDay
        ? Math.round((cutoffToday - new Date(h.lastAlertDay)) / 86400000)
        : Infinity;
      if (daysSinceAlert >= ALERT_REPEAT_DAYS) {
        silentLibraries.push({ name, silentDays: h.silentDays });
        h.lastAlertDay = todayKey;
      }
    }
    const cached = (cache[name] || [])
      .map(e => ({ ...e, date: new Date(e.date) }))
      .filter(e => e.date >= cutoffToday);
    if (cached.length > 0) console.log(`  → 0 fresh, using ${cached.length} cached events`);
    return cached;
  }

  // librarycalendar.com / Drupal sites — internal pagination, called once
  const lcScrapers = [
    ['Katonah Village Library',              scrapeKatonah],
    ['Pound Ridge Library',                  scrapePoundRidge],
    ['Bedford Hills Free Library',           scrapeBedfordHills],
    ['Mount Pleasant Library (Pleasantville)', scrapeMountPleasant],
    ['Mount Pleasant Library (Valhalla)',    scrapeMountPleasantValhalla],
    ['Chappaqua Library',                    scrapeChappaqua],
    ['Larchmont Public Library',             scrapeLarchmont],
    ['Bronxville Public Library',            scrapeBronxville],
    ['Hendrick Hudson Free Library',         scrapeHendrickHudson],
    ['Ossining Public Library',              scrapeOssining],
    ['Warner Library (Tarrytown)',           scrapeWarner],
    ['John C. Hart Library (Yorktown)',      scrapeYorktown],
    ['Croton Free Library',                  scrapeCroton],
    ['Scarsdale Public Library',             scrapeScarsdale],
    ['New Rochelle Library (Main)',          scrapeNewRochelleMain],
    ['New Rochelle Library (Huguenot)',      scrapeNewRochelleHuguenot],
    ['Yonkers Library (Riverfront)',         scrapeYonkersRiverfront],
    ['Yonkers Library (Will)',               scrapeYonkersWill],
    ['Yonkers Library (Crestwood)',          scrapeYonkersCrestwood],
    ['Mount Kisco Public Library',           scrapeMountKisco],
  ];
  for (const [name, scraper] of lcScrapers) {
    console.log(`Fetching ${name}...`);
    const evs = applyCache(name, await scraper());
    allEvents.push(...evs);
    console.log(`  → ${evs.length} events`);
  }

  // Sites that loop through months
  const monthScrapers = [
    ['Bedford Free Library',             scrapeBedfordFree],
    ['North Castle Library (Armonk)',    scrapeNorthCastle],
    ['North Castle Library (North White Plains)', scrapeNorthWhitePlains],
  ];
  for (const [name, scraper] of monthScrapers) {
    console.log(`Fetching ${name}...`);
    let raw = [];
    for (const [year, month] of months) {
      raw.push(...await scraper(year, month));
      await sleep(400);
    }
    const evs = applyCache(name, raw);
    allEvents.push(...evs);
    console.log(`  → ${evs.length} events`);
  }

  for (const [name, scraper] of [
    ['Mamaroneck Public Library',       scrapeMamaroneck],
    ['Lewisboro Library (South Salem)', scrapeLewisboro],
    ['Briarcliff Manor Library',        scrapeBriarcliff],
    ['Dobbs Ferry Public Library',      scrapeDobbsFerry],
    ['Ardsley Public Library',          scrapeArdsley],
    ['Eastchester Public Library',      scrapeEastchester],
    ['Greenburgh Public Library',       scrapeGreenburgh],
    ['Irvington Public Library',        scrapeIrvington],
    ['Tuckahoe Public Library',         scrapeTuckahoe],
    ['Rye Free Reading Room',           scrapeRye],
    ['White Plains Public Library',     scrapeWhitePlains],
    ['The Field Library (Peekskill)',   scrapeFieldLibrary],
    ['Ruth Keeler Memorial Library',    scrapeRuthKeeler],
    ['Harrison Library (Halperin)',     scrapeHarrisonHalperin],
    ['Harrison Library (West Harrison)',scrapeHarrisonWest],
    ['Hastings Public Library',         scrapeHastings],
    ['Town of Pelham Public Library',   scrapePelham],
    ['Port Chester-Rye Brook Library',  scrapePortChester],
    ['Mount Vernon Public Library',     scrapeMountVernon],
    ['Purchase Free Library',           scrapePurchase],
    ['Somers Library',                  scrapeSomers],
  ]) {
    console.log(`Fetching ${name}...`);
    const evs = applyCache(name, await scraper());
    allEvents.push(...evs);
    console.log(`  → ${evs.length} events`);
  }

  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache), 'utf8');
  fs.writeFileSync(HEALTH_PATH, JSON.stringify(health), 'utf8');
  await sendAlertEmail(silentLibraries);

  console.log(`\nTotal events: ${allEvents.length}`);

  const outputPath = path.join(__dirname, 'index.html');
  fs.writeFileSync(outputPath, generateHtml(allEvents), 'utf8');
  console.log(`Calendar saved → ${outputPath}`);

  const lisaPath = path.join(__dirname, 'lisa.html');
  fs.writeFileSync(lisaPath, generateHtml(allEvents, ['bedford_free', 'bedford_hills', 'katonah', 'pound_ridge', 'mount_kisco', 'chappaqua', 'mount_pleasant']), 'utf8');
  console.log(`Lisa page saved → ${lisaPath}`);

  const privacyPath = path.join(__dirname, 'privacy.html');
  fs.writeFileSync(privacyPath, generatePrivacyHtml(), 'utf8');
  console.log(`Privacy page saved → ${privacyPath}`);

  if (GENERATE_LIBRARY_PAGES) {
    for (const [key, lib] of Object.entries(LIBRARIES)) {
      const slug = librarySlug(key);
      const pageMeta = {
        title:         `${lib.name} Events | Westchester Library Events`,
        description:   `See upcoming events at ${lib.name}, updated daily. Also browse events at 35+ other Westchester County libraries in one place.`,
        canonicalPath: `/${slug}.html`,
        ownKey:        key,
      };
      const libPath = path.join(__dirname, `${slug}.html`);
      fs.writeFileSync(libPath, generateHtml(allEvents, [key], pageMeta), 'utf8');
    }
    console.log(`Generated ${Object.keys(LIBRARIES).length} per-library SEO pages`);
  }

  const sitemapPath = path.join(__dirname, 'sitemap.xml');
  fs.writeFileSync(sitemapPath, generateSitemap(), 'utf8');
  console.log(`Sitemap saved → ${sitemapPath}`);

  try {
    execSync(`open "${outputPath}"`);
  } catch (_) {}
}

main().catch(console.error);
