// Site statistics for apps.sdmail.net: counts views and downloads, and serves the private dashboard.
// Ordinary pages never pass through here (see run_worker_first in wrangler.jsonc).
import dashboardPage from './dashboard.html';
import loginPage from './login.html';

const DAY = 86400;
const VISIT_GAP = 1800;        // a visit ends after 30 minutes without activity
const REPEAT_DOWNLOAD = 600;   // the same person fetching the same file again within 10 minutes counts once
const SESSION = 30 * DAY;
const COOKIE = '__Host-stats';
const HOME_OFFSET = 10 * 3600; // Brisbane, used to decide when a new day starts for visitor hashes

const PAGE_APPS = { 'Hardware-Herald': 'Hardware Herald', 'Zero-Hour': 'Zero Hour', NotesMDx: 'Notes MDx' };
const FILE_APPS = { HardwareHerald: 'Hardware Herald' };
const STORE_APPS = {
  id6820058656: 'Agendex', id6818877138: 'Zero Hour', id6847804992: 'PDFQuickSearch',
};
const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|scan|facebookexternal|curl|wget|python|java\/|go-http|node|axios|okhttp|libwww|httpclient|^$/i;

const now = () => Math.floor(Date.now() / 1000);
const text = (value, max = 120) => String(value ?? '').slice(0, max);

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/hit') return hit(request, env);
    if (pathname === '/api/login') return login(request, env);
    if (pathname === '/api/logout') return logout(request);
    if (pathname === '/api/stats') return (await signedIn(request, env)) ? stats(request, env) : json({ error: 'Signed out' }, 401);
    if (pathname === '/dashboard' || pathname === '/dashboard/') {
      if (await signedIn(request, env)) return page(dashboardPage);
      return page(loginPage.replace('__STATE__', passwordReady(env) ? 'ready' : 'setup'));
    }
    const response = await env.ASSETS.fetch(request);
    if (pathname.endsWith('.dmg') && response.status === 200) {
      // Counting runs after the file starts sending, and a failure never affects the download.
      ctx.waitUntil(download(request, env, pathname).catch((error) => console.error('download not counted', error)));
    }
    return response;
  },
};

/* ---------- counting ---------- */

async function hit(request, env) {
  const done = new Response(null, { status: 204 });
  if (request.method !== 'POST' || !sameOrigin(request)) return done;
  try {
    const body = await request.text();
    if (body.length > 4000) return done;
    const data = JSON.parse(body);
    if (!/^[0-9a-f-]{36}$/.test(data.id)) return done;
    if (data.type === 'time') {
      const secs = Math.min(3600, Math.max(0, Math.round(Number(data.secs)) || 0));
      await env.DB.prepare('UPDATE events SET secs = MAX(secs, ?) WHERE id = ? AND ts > ?').bind(secs, data.id, now() - DAY).run();
      return done;
    }
    const path = cleanPath(data.path);
    if (!path || await signedIn(request, env)) return done; // the owner's own visits are not counted
    if (data.type === 'view') {
      await record(request, env, { id: data.id, type: 'view', app: pageApp(path), path, touch: data.touch, source: sourceOf(data.ref, data.utm) });
    } else if (data.type === 'click') {
      const url = new URL(data.url);
      const store = { 'apps.apple.com': 'App Store', 'testflight.apple.com': 'TestFlight' }[url.hostname];
      const key = url.pathname.split('/').pop();
      if (!store || key === 'id899247664') return done; // the link to the TestFlight app itself
      await record(request, env, { id: data.id, type: 'click', app: STORE_APPS[key] || pageApp(path), path, touch: data.touch, target: store });
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) console.error('visit not counted', error);
  }
  return done;
}

async function download(request, env, pathname) {
  if (request.method !== 'GET') return;
  const range = request.headers.get('Range');
  if (range && !/^bytes=0-/.test(range)) return; // a resumed download
  if (/prefetch|prerender/.test(request.headers.get('Sec-Purpose') || '')) return;
  if (await signedIn(request, env)) return;
  const file = decodeURIComponent(pathname.split('/').pop());
  const name = file.replace(/\.dmg$/, '');
  const referer = request.headers.get('Referer');
  const internal = referer && host(referer) === new URL(request.url).hostname;
  await record(request, env, {
    id: crypto.randomUUID(), type: 'download', app: FILE_APPS[name] || name, target: file,
    path: (internal && cleanPath(new URL(referer).pathname)) || 'Direct link',
    source: internal ? null : sourceOf(referer),
  });
}

async function record(request, env, event) {
  const ts = now();
  const agent = request.headers.get('User-Agent') || '';
  const visitor = await visitorHash(request, env, agent);
  const [last, repeat] = (await env.DB.batch([
    env.DB.prepare('SELECT visit, ts, source, device, os, browser FROM events WHERE visitor = ? ORDER BY ts DESC LIMIT 1').bind(visitor),
    env.DB.prepare("SELECT 1 FROM events WHERE visitor = ? AND ts > ? AND type = 'download' AND target = ? LIMIT 1").bind(visitor, ts - REPEAT_DOWNLOAD, event.target || ''),
  ])).map((result) => result.results[0]);
  if (event.type === 'download' && repeat) return;
  const current = last && ts - last.ts < VISIT_GAP;
  const client = event.type !== 'view' && last ? last : parseAgent(agent, event.touch);
  // Later pages, downloads and clicks keep the source that started the visit.
  const source = event.source || (current ? last.source : 'Direct');
  await env.DB.prepare(`INSERT OR IGNORE INTO events (id, ts, type, app, path, target, visitor, visit, source, country, device, os, browser, bot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
    event.id, ts, event.type, event.app, event.path, event.target || '', visitor, current ? last.visit : crypto.randomUUID(),
    source, request.cf?.country || '??', client.device, client.os, client.browser, BOT.test(agent) ? 1 : 0).run();
}

let saltCache = {};
async function visitorHash(request, env, agent) {
  const day = new Date((now() + HOME_OFFSET) * 1000).toISOString().slice(0, 10);
  if (saltCache.day !== day) {
    await env.DB.batch([
      env.DB.prepare('INSERT OR IGNORE INTO salts VALUES (?, ?)').bind(day, hex(crypto.getRandomValues(new Uint8Array(32)))),
      env.DB.prepare('DELETE FROM salts WHERE day < ?').bind(day), // yesterday's hashes can no longer be recreated
    ]);
    saltCache = { day, salt: await env.DB.prepare('SELECT salt FROM salts WHERE day = ?').bind(day).first('salt') };
  }
  const address = request.headers.get('CF-Connecting-IP') || '';
  return (await hmac(saltCache.salt, `${address}|${agent}`)).slice(0, 24);
}

function cleanPath(path) {
  const clean = text(path, 200).replace(/\/index(\.html)?$/, '/').replace(/\.html$/, '');
  return /^\/[\w\-./]*$/.test(clean) ? clean : '';
}

function pageApp(path) {
  if (path === '/') return 'Home page';
  const key = path.match(/^\/(.+?)-(?:Features|Privacy|Support)-Page$|^\/(PDAEmu)-/);
  const name = key && (key[1] || key[2]);
  return name ? PAGE_APPS[name] || name : 'Other';
}

const host = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
function sourceOf(referrer, utm) {
  if (utm) return text(utm, 60);
  const name = host(referrer).replace(/^www\./, '');
  if (!name || name === 'apps.sdmail.net' || name === 'localhost') return null;
  if (/^google\.|\.google\.(com|co)/.test(name)) return 'Google';
  return { 'bing.com': 'Bing', 'duckduckgo.com': 'DuckDuckGo', 't.co': 'X', 'l.facebook.com': 'Facebook', 'm.facebook.com': 'Facebook',
    'facebook.com': 'Facebook', 'old.reddit.com': 'Reddit', 'reddit.com': 'Reddit', 'news.ycombinator.com': 'Hacker News', 'github.com': 'GitHub' }[name] || text(name, 60);
}

function parseAgent(agent, touch = 0) {
  const pad = /iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1); // iPadOS says it is a Mac
  const os = pad ? 'iPadOS' : /iPhone|iPod/.test(agent) ? 'iOS' : /Macintosh|Mac OS X/.test(agent) ? 'macOS' : /Android/.test(agent) ? 'Android'
    : /Windows/.test(agent) ? 'Windows' : /CrOS/.test(agent) ? 'ChromeOS' : /Linux/.test(agent) ? 'Linux' : 'Other';
  const device = pad || (os === 'Android' && !/Mobile/.test(agent)) ? 'Tablet' : os === 'iOS' || os === 'Android' ? 'Phone' : os === 'Other' ? 'Other' : 'Computer';
  const browser = /Edg/.test(agent) ? 'Edge' : /OPR|Opera/.test(agent) ? 'Opera' : /SamsungBrowser/.test(agent) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(agent) ? 'Firefox' : /Chrome|CriOS/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'Other';
  return { device, os, browser };
}

/* ---------- statistics ---------- */

const FILTERS = ['app', 'path', 'source', 'country', 'device', 'os', 'browser'];
const BUCKETS = {
  hour: "strftime('%Y-%m-%dT%H:00', ts + ?1, 'unixepoch')",
  day: "strftime('%Y-%m-%d', ts + ?1, 'unixepoch')",
  week: "date(ts + ?1, 'unixepoch', 'weekday 0', '-6 days')",
  month: "strftime('%Y-%m-01', ts + ?1, 'unixepoch')",
};

async function stats(request, env) {
  const query = new URL(request.url).searchParams;
  const whole = (name, fallback) => (Number.isSafeInteger(Number(query.get(name) || NaN)) ? Number(query.get(name)) : fallback);
  const offset = Math.max(-50400, Math.min(50400, whole('tz', HOME_OFFSET)));
  const to = Math.min(whole('to', now()), now() + 60);
  let from = whole('from', 0);
  const all = from <= 0;
  if (all) from = (await env.DB.prepare('SELECT MIN(ts) AS first FROM events').first('first')) || to - DAY;
  from = Math.min(from, to - 1);
  const days = (to - from) / DAY;
  let interval = query.get('interval');
  if (!Object.hasOwn(BUCKETS, interval)) interval = days <= 2 ? 'hour' : days <= 92 ? 'day' : days <= 400 ? 'week' : 'month';
  if (interval === 'hour' && days > 31) interval = 'day';

  const shift = Math.ceil(days) * DAY; // so "today so far" compares with the same hours yesterday
  // ?1 is the time zone offset, ?2 and ?3 the period, then one value per active filter.
  const active = FILTERS.filter((name) => query.get(name));
  const where = ['ts >= ?2 AND ts < ?3', ...active.map((name, i) => `${name} = ?${i + 4}`), ...(query.get('bots') === '1' ? [] : ['bot = 0'])].join(' AND ');
  const values = active.map((name) => text(query.get(name), 200));
  const run = (sql, a = from, b = to) => env.DB.prepare(sql).bind(offset, a, b, ...values);

  const summary = (bucket) => `WITH f AS (SELECT *, ${bucket} AS bucket, ?1 AS tz FROM events WHERE ${where}),
    n AS (SELECT visit, COUNT(*) AS actions FROM events WHERE visit IN (SELECT visit FROM f) GROUP BY visit)
    SELECT bucket, SUM(type = 'view') AS views, COUNT(DISTINCT visitor) AS visitors, COUNT(DISTINCT f.visit) AS visits,
      SUM(type = 'download') AS downloads, AVG(CASE WHEN type = 'view' AND secs > 0 THEN secs END) AS time,
      100.0 * COUNT(DISTINCT CASE WHEN actions = 1 AND type = 'view' THEN f.visit END) / NULLIF(COUNT(DISTINCT CASE WHEN type = 'view' THEN f.visit END), 0) AS bounce
    FROM f JOIN n ON n.visit = f.visit GROUP BY bucket`;
  const breakdown = (column) => `SELECT ${column} AS name, COUNT(DISTINCT visitor) AS visitors, SUM(type = 'view') AS views, SUM(type = 'download') AS downloads, ?1 AS tz
    FROM events WHERE ${where} GROUP BY 1 ORDER BY 2 DESC, 3 DESC LIMIT 50`;

  const results = await env.DB.batch([
    run(summary("'all'")),
    run(summary("'all'"), from - shift, to - shift),
    run(summary(BUCKETS[interval])),
    run(summary(BUCKETS[interval]), from - shift, to - shift),
    run(`SELECT ${BUCKETS[interval]} AS bucket, app, COUNT(*) AS n FROM events WHERE ${where} AND type = 'download' GROUP BY 1, 2`),
    run(`SELECT app, SUM(type = 'download') AS downloads, COUNT(DISTINCT CASE WHEN type = 'download' THEN visitor END) AS people,
      COUNT(DISTINCT CASE WHEN type = 'view' THEN visitor END) AS visitors, MAX(CASE WHEN type = 'download' THEN ts END) AS last, ?1 AS tz
      FROM events WHERE ${where} GROUP BY app`),
    run(`SELECT app, COUNT(*) AS n, ?1 AS tz FROM events WHERE ${where} AND type = 'download' GROUP BY app`, from - shift, to - shift),
    run(`SELECT app, target, COUNT(*) AS n, ?1 AS tz FROM events WHERE ${where} AND type = 'click' GROUP BY 1, 2 ORDER BY 3 DESC`),
    run(`SELECT ts, app, country, source, path, os, ?1 AS tz FROM events WHERE ${where} AND type = 'download' ORDER BY ts DESC LIMIT 8`),
    ...FILTERS.slice(1).map((name) => run(breakdown(name))),
    env.DB.prepare('SELECT DISTINCT app FROM events ORDER BY app'),
  ]);
  const rows = results.map((result) => result.results);
  return json({
    from, to, interval, compare: !all, totals: rows[0][0] || null, previous: all ? null : rows[1][0] || null,
    buckets: listBuckets(from, to, interval, offset), series: rows[2],
    previousBuckets: all ? [] : listBuckets(from - shift, to - shift, interval, offset), previousSeries: all ? [] : rows[3],
    downloadSeries: rows[4], apps: rows[5], previousDownloads: all ? [] : rows[6], clicks: rows[7], recent: rows[8],
    breakdowns: Object.fromEntries(FILTERS.slice(1).map((name, i) => [name, rows[9 + i]])),
    appNames: rows.at(-1).map((row) => row.app),
  });
}

function listBuckets(from, to, interval, offset) {
  const date = new Date((from + offset) * 1000);
  if (interval === 'hour') date.setUTCMinutes(0, 0, 0); else date.setUTCHours(0, 0, 0, 0);
  if (interval === 'week') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  if (interval === 'month') date.setUTCDate(1);
  const list = [];
  while (date.getTime() < (to + offset) * 1000 && list.length < 2000) {
    const iso = date.toISOString();
    list.push(interval === 'hour' ? iso.slice(0, 16) : iso.slice(0, 10));
    if (interval === 'hour') date.setUTCHours(date.getUTCHours() + 1);
    else if (interval === 'month') date.setUTCMonth(date.getUTCMonth() + 1);
    else date.setUTCDate(date.getUTCDate() + (interval === 'week' ? 7 : 1));
  }
  return list;
}

/* ---------- sign-in ---------- */

// The password is the DASHBOARD_PASSWORD secret in Cloudflare; until it is set nobody can sign in.
const passwordReady = (env) => (env.DASHBOARD_PASSWORD || '').length >= 12;

async function signedIn(request, env) {
  if (!passwordReady(env)) return false;
  const token = (request.headers.get('Cookie') || '').split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  const [expires, signature] = (token || '').split('.');
  if (!signature || !(Number(expires) > now())) return false;
  return same(signature, await hmac(env.DASHBOARD_PASSWORD, `session|${expires}`));
}

async function login(request, env) {
  if (request.method !== 'POST' || !sameOrigin(request)) return json({ error: 'Not allowed' }, 403);
  if (!passwordReady(env)) return json({ error: 'The password hasn’t been set in Cloudflare yet.' }, 503);
  const who = await hmac(env.DASHBOARD_PASSWORD, `login|${request.headers.get('CF-Connecting-IP') || ''}`);
  const [, , attempts] = await env.DB.batch([
    env.DB.prepare('DELETE FROM login_attempts WHERE ts < ?').bind(now() - 900),
    env.DB.prepare('INSERT INTO login_attempts VALUES (?, ?)').bind(who, now()),
    env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE who = ?').bind(who),
  ]);
  if (attempts.results[0].n > 5) return json({ error: 'Too many tries. Wait 15 minutes, then try again.' }, 429);
  const { password } = await request.json().catch(() => ({}));
  const key = env.DASHBOARD_PASSWORD;
  if (!same(await hmac(key, text(password, 500)), await hmac(key, key))) return json({ error: 'That password isn’t right.' }, 401);
  await env.DB.prepare('DELETE FROM login_attempts WHERE who = ?').bind(who).run();
  const expires = now() + SESSION;
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(`${expires}.${await hmac(key, `session|${expires}`)}`, SESSION) });
}

function logout(request) {
  if (request.method !== 'POST' || !sameOrigin(request)) return json({ error: 'Not allowed' }, 403);
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
}

const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`;
const sameOrigin = (request) => request.headers.get('Origin') === new URL(request.url).origin;

/* ---------- helpers ---------- */

const hex = (bytes) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
async function hmac(key, message) {
  const encode = (value) => new TextEncoder().encode(value);
  const imported = await crypto.subtle.importKey('raw', encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', imported, encode(message)));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

const PRIVATE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { ...PRIVATE, ...headers } });
function page(html) {
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  return new Response(html.replaceAll('__NONCE__', nonce), { headers: { ...PRIVATE, 'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'` } });
}
