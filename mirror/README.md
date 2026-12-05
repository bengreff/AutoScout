# FTC Events data for AutoScout (the mirror)

This copy of AutoScout does not call api.ftcscout.org. A GitHub Action reads FIRST's
[FTC Events API](https://ftc-events.firstinspires.org/services/API), runs
[FTCScout](https://github.com/ftc-scout/ftc-scout)'s own open-source server code on it, and publishes
every FTCScout answer AutoScout uses as a static file under `data/v1/` on this GitHub Pages site.
Because FTCScout's code does the processing (match scores, OPR, ranks, ranking points, tiebreakers),
the numbers are the same as FTCScout's.

## How it runs

`.github/workflows/mirror.yml`, on GitHub's runners:

1. Checks the FTC Events API key (repository secret `FTC_API_KEY`).
2. Restores the previous run's database (Actions cache) into a Postgres service container.
3. Builds FTCScout's server at a pinned commit (`setup-ftcscout.sh`; cached between runs).
4. `mirror-sync.ts`: one pass of FTCScout's loaders. Every 10 minutes: events happening today.
   Daily at 08:37 UTC, or `mode=full`: the team list, every event of the last month, future rosters.
   The very first run loads the whole season and can take about an hour.
5. Saves the database for the next run (older copies are deleted).
6. Starts FTCScout's REST server and `crawl.mjs` saves its answers to `_site/data/v1/`.
7. Publishes the site plus data to GitHub Pages.

The browser side is `py/webbridge.py` (`_mirror_get`): the engine still asks for FTCScout URLs, and
they are read from `data/v1/` instead. Team search runs in the browser on `data/v1/teams/index.json`.
The page footer shows when the data was last updated (`data/v1/_meta.json`).

File for a REST path: the path, then each query parameter in sorted order as `/name-value`, then `.json`.
`teams/12928/quick-stats?season=2026` is `data/v1/teams/12928/quick-stats/season-2026.json`.

## Setting the key

Request a key at https://ftc-events.firstinspires.org/services/API (FIRST emails a username and an
authorization key). Then, in your own terminal:

    bash mirror/set-key.sh

It checks the key with FTC Events and saves it as the secret without printing it. Start the first
sync with `gh workflow run mirror.yml -f mode=full` (or Actions > FTC Events data + publish > Run workflow).

## Limits

- Data is 10 to 20 minutes behind FTC Events (the 10-minute schedule, which GitHub sometimes delays,
  plus about 5 minutes per run).
- Current season (2026, BIOBUZZ) only. Earlier seasons show no data.
- The Admin page's rookie drop-off chart still asks FTCScout directly (it needs every season since 2019).

## Testing without a key

`test/run-local.sh <dir>` runs the whole pipeline in Docker against `test/mock-ftc-api.mjs`, which
serves saved FTC Events API responses laid out like github.com/nesetkab/ftc-pitstop `tests/fixtures/ftc`
(put them in `<dir>/fixtures/2026/`). Those fixtures are not part of this repository.
