// Save every FTCScout REST answer that AutoScout reads as a static JSON file.
// Usage: node mirror/crawl.mjs <FTCScout REST base, e.g. http://127.0.0.1:4000/rest/v1> <output dir> <season>
//
// File for a REST path: the path, then each query parameter in sorted order as "/name-value", then ".json".
//   teams/12928                          -> teams/12928.json
//   teams/12928/quick-stats?season=2026  -> teams/12928/quick-stats/season-2026.json
// py/webbridge.py (mirrorPath) uses the same rule to read them back. Team search is answered in the
// browser from teams/index.json.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const [base, outDir, seasonArg] = process.argv.slice(2);
if (!base || !outDir || !seasonArg) {
  console.error("usage: node crawl.mjs <rest base> <output dir> <season>");
  process.exit(2);
}
const season = Number(seasonArg);
const CONCURRENCY = 12;

export function mirrorPath(restPath) {
  const [p, query = ""] = restPath.split("?");
  const params = [...new URLSearchParams(query).entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return p.replace(/^\/+|\/+$/g, "") + params.map(([k, v]) => `/${k}-${v}`).join("") + ".json";
}

let requests = 0;
let written = 0;
let bytes = 0;

async function get(restPath, { allow404 = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    requests++;
    let res;
    try {
      res = await fetch(`${base}/${restPath}`);
    } catch (e) {
      if (attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue; }
      throw new Error(`${restPath}: ${e}`);
    }
    const text = await res.text();
    if (res.status === 404 && allow404) return null;
    if (res.status >= 500 && attempt < 3) { await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); continue; }
    if (!res.ok) throw new Error(`${restPath}: HTTP ${res.status} ${text.slice(0, 200)}`);
    return text;
  }
}

async function save(rel, text) {
  const file = path.join(outDir, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  written++;
  bytes += Buffer.byteLength(text);
}

async function mirror(restPath, opts) {
  const text = await get(restPath, opts);
  if (text !== null) await save(mirrorPath(restPath), text);
  return text;
}

async function pool(items, fn) {
  let i = 0;
  const workers = Array.from({ length: CONCURRENCY }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

const t0 = Date.now();

// Every event of the season.
const events = JSON.parse(await get(`events/search/${season}`));
if (!Array.isArray(events) || events.length === 0) {
  console.error(`No events for season ${season}: refusing to publish an empty mirror.`);
  process.exit(1);
}
await save(mirrorPath(`events/search/${season}`), JSON.stringify(events));   // event search runs in the browser

// Every team FTCScout knows (index for search, plus one file each: same JSON as /teams/<n>).
const teams = JSON.parse(await get("teams/search"));
await save("teams/index.json", JSON.stringify(teams));
for (const t of teams) await save(`teams/${t.number}.json`, JSON.stringify(t));

// Per event: details, teams with stats, matches with scores, awards.
const active = new Set();
let withMatches = 0;
await pool(events, async (e) => {
  const code = e.code;
  await mirror(`events/${season}/${code}`);
  const teps = JSON.parse(await mirror(`events/${season}/${code}/teams`));
  for (const t of teps) active.add(t.teamNumber);
  const matches = JSON.parse(await mirror(`events/${season}/${code}/matches`));
  if (matches.length) withMatches++;
  await mirror(`events/${season}/${code}/awards`);
});

// Per team at any event this season: its events with stats, season quick stats, awards, matches.
await pool([...active], async (n) => {
  await mirror(`teams/${n}/events/${season}`);
  await mirror(`teams/${n}/quick-stats?season=${season}`, { allow404: true });
  await mirror(`teams/${n}/awards?season=${season}`);
  await mirror(`teams/${n}/matches?season=${season}`);
});

const meta = {
  generatedAt: new Date().toISOString(),
  season,
  source: "FIRST FTC Events API, processed by FTCScout's open-source server code",
  events: events.length,
  eventsWithMatches: withMatches,
  teams: teams.length,
  teamsAtEvents: active.size,
};
await save("_meta.json", JSON.stringify(meta, null, 1));

const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`crawl: ${requests} requests, ${written} files, ${(bytes / 1e6).toFixed(1)} MB in ${secs} s`);
console.log(JSON.stringify(meta));
