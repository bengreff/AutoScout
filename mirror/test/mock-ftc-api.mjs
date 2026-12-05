// Test only: serve saved FTC Events API responses so the mirror can run without an API key.
// Usage: node mock-ftc-api.mjs <fixtures dir> [port]
// Fixture layout: <dir>/<season>/<EVENT>/<name>.json plus _meta.json, whose "endpoints" map each <name>
// to the API path it was recorded from (the layout of github.com/nesetkab/ftc-pitstop tests/fixtures/ftc).
import { createServer } from "node:http";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const [dir, portArg] = process.argv.slice(2);
const port = Number(portArg || 8099);

const routes = new Map();               // "2026/schedule/X/qual/hybrid" -> parsed JSON
const allEvents = {};                   // season -> {code: event}
const allTeams = {};                    // season -> {number: team}

function norm(p) {
  const [a, q = ""] = p.split("?");
  const params = [...new URLSearchParams(q).entries()].filter(([k, v]) => !(k === "page" && v === "1")).sort();
  return a + (params.length ? "?" + new URLSearchParams(params).toString() : "");
}

for (const season of readdirSync(dir).sort()) {
  const sdir = path.join(dir, season);
  allEvents[season] = {};
  allTeams[season] = {};
  for (const ev of readdirSync(sdir).sort()) {           // "X-final" sorts after "X" and wins
    const meta = path.join(sdir, ev, "_meta.json");
    if (!existsSync(meta)) continue;
    const { endpoints } = JSON.parse(readFileSync(meta, "utf8"));
    for (const [name, info] of Object.entries(endpoints)) {
      const file = path.join(sdir, ev, `${name}.json`);
      if (!existsSync(file) || info.status !== 200) continue;
      const body = JSON.parse(readFileSync(file, "utf8"));
      routes.set(norm(`${season}/${info.path}`), body);
      if (name === "event") for (const e of body.events || []) allEvents[season][e.code] = e;
      if (name === "teams") for (const t of body.teams || []) allTeams[season][t.teamNumber] = t;
    }
  }
}

let hits = 0, misses = 0;
createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/^\/v2\.0\//, "") + url.search;
  const key = norm(p);
  let body = routes.get(key);
  const m = key.match(/^(\d{4})\/(events|teams)(\?.*)?$/);
  if (!body && m && !(m[3] || "").includes("eventCode")) {
    const page = Number(url.searchParams.get("page") || 1);
    if (m[2] === "events") body = { events: Object.values(allEvents[m[1]] || {}), eventCount: Object.keys(allEvents[m[1]] || {}).length };
    else body = { teams: page === 1 ? Object.values(allTeams[m[1]] || {}) : [], teamCountTotal: Object.keys(allTeams[m[1]] || {}).length, teamCountPage: 0, pageCurrent: page, pageTotal: 1 };
  }
  if (!body) { misses++; console.log(`MISS ${p}`); res.writeHead(404); res.end(); return; }
  hits++;
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}).listen(port, () => console.log(`mock FTC Events API on :${port}, ${routes.size} routes`));

process.on("SIGTERM", () => { console.log(`mock: ${hits} hits, ${misses} misses`); process.exit(0); });
