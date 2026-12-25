// Counts downloads of the Mac apps this site hosts, then serves the file as normal.
//
// Runs only for the paths in assets.run_worker_first in wrangler.jsonc; every other
// page and image is served without it. To count a new download, add its path both
// there and to DOWNLOADS below.
//
// Each row holds the time (UTC), app, country and the page the link was on. IP
// addresses and browser details are never stored. If that changes, update the
// "This website" section of the privacy pages too.
//
// To see totals, run this in the Cloudflare dashboard's D1 console:
//   SELECT app, substr(downloaded_at, 1, 7) AS month, COUNT(*) AS downloads
//   FROM downloads GROUP BY app, month ORDER BY month DESC, app;

const DOWNLOADS = {
  "/threadkeeper/Threadkeeper.dmg": "Threadkeeper",
  "/hardware-herald/HardwareHerald.dmg": "Hardware Herald",
};

const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|curl|wget|python|headless/i;

export default {
  async fetch(request, env, ctx) {
    const response = await env.ASSETS.fetch(request);
    const app = DOWNLOADS[new URL(request.url).pathname];
    if (app && isDownload(request, response)) {
      // Runs after the file is sent, and a failure here never affects the download.
      ctx.waitUntil(
        record(env.DB, app, request).catch((error) =>
          console.error("Download not logged:", error),
        ),
      );
    }
    return response;
  },
};

function isDownload(request, response) {
  // Leaves out HEAD checks, "not modified" replies, resumed downloads and known bots.
  const range = request.headers.get("Range");
  return (
    request.method === "GET" &&
    response.status === 200 &&
    (!range || range.startsWith("bytes=0-")) &&
    !BOTS.test(request.headers.get("User-Agent") ?? "")
  );
}

function record(db, app, request) {
  return db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS downloads (id INTEGER PRIMARY KEY, downloaded_at TEXT NOT NULL, app TEXT NOT NULL, country TEXT, referrer TEXT)",
    ),
    db
      .prepare("INSERT INTO downloads (downloaded_at, app, country, referrer) VALUES (?, ?, ?, ?)")
      .bind(new Date().toISOString(), app, request.cf?.country ?? null, referrer(request)),
  ]);
}

// The linking page without its query string, which can carry personal details.
function referrer(request) {
  try {
    const url = new URL(request.headers.get("Referer"));
    return url.host + url.pathname;
  } catch {
    return null;
  }
}
