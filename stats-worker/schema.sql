-- Every page view, Mac download and App Store/TestFlight click is one row.
-- No IP addresses are stored: "visitor" is a hash whose salt is thrown away daily.
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  ts INTEGER NOT NULL,             -- seconds, UTC
  type TEXT NOT NULL,              -- view | download | click
  app TEXT NOT NULL,
  path TEXT NOT NULL,              -- page viewed, or page the download/click came from
  target TEXT NOT NULL DEFAULT '', -- file downloaded, or store clicked
  visitor TEXT NOT NULL,
  visit TEXT NOT NULL,
  source TEXT NOT NULL,
  country TEXT NOT NULL,
  device TEXT NOT NULL,
  os TEXT NOT NULL,
  browser TEXT NOT NULL,
  secs INTEGER NOT NULL DEFAULT 0, -- time the page was on screen
  bot INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_ts ON events (ts);
CREATE INDEX IF NOT EXISTS events_visit ON events (visit);
CREATE INDEX IF NOT EXISTS events_visitor ON events (visitor, ts);
CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS login_attempts (who TEXT NOT NULL, ts INTEGER NOT NULL);
