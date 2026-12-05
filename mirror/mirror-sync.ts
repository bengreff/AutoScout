// One sync pass of FTCScout's own loaders (copied into packages/server/src by setup-ftcscout.sh).
// FTCScout's server runs these on a timer (src/ftc-api/watch.ts); the mirror runs them once per
// GitHub Actions run and exits. MIRROR_MODE=full also refreshes the team list, re-reads every event
// of the last month and registers teams at future events, like FTCScout's daily jobs.
import "dotenv/config";
import { CURRENT_SEASON } from "@ftc-scout/common";
import { DATA_SOURCE } from "./db/data-source";
import { initDynamicEntities } from "./db/entities/dyn/init";
import { DataHasBeenLoaded } from "./db/entities/DataHasBeenLoaded";
import { loadAllTeams } from "./db/loaders/load-all-teams";
import { loadAllEvents } from "./db/loaders/load-all-events";
import { loadAllMatches } from "./db/loaders/load-all-matches";
import { loadAllAwards } from "./db/loaders/load-all-awards";
import { loadFutureEvents } from "./db/loaders/load-future-events";
import { LoadType } from "./ftc-api/watch";

async function main() {
    await DATA_SOURCE.initialize();
    initDynamicEntities();

    const season = CURRENT_SEASON;
    const mode = process.env.MIRROR_MODE || "partial"; // partial | full | backfill
    const full = mode === "full" || mode === "backfill";

    if (mode === "backfill") {
        // Forget what was loaded, so FTCScout's loaders read every event of the season (slow).
        await DataHasBeenLoaded.update({ season }, { matches: false, awards: false });
    } else {
        // On an empty database FTCScout's loaders read the whole season before anything can be
        // published. Mark matches/awards as loaded so this run reads only what its mode asks for
        // (partial: events happening today); a "backfill" run fills in the rest of the season.
        if (!(await DataHasBeenLoaded.matchesHaveBeenLoaded(season)))
            await DataHasBeenLoaded.create({ season, matches: true }).save();
        if (!(await DataHasBeenLoaded.awardsHaveBeenLoaded(season)))
            await DataHasBeenLoaded.create({ season, awards: true }).save();
    }
    const t0 = Date.now();
    const step = async (name: string, fn: () => Promise<unknown>) => {
        const t = Date.now();
        await fn();
        console.info(`[mirror] ${name} done in ${((Date.now() - t) / 1000).toFixed(1)} s`);
    };

    if (full || !(await DataHasBeenLoaded.teamsHaveBeenLoaded(season))) {
        await step("teams", () => loadAllTeams(season));
    }
    await step("events", () => loadAllEvents(season));
    await step("matches", () => loadAllMatches(season, full ? LoadType.Full : LoadType.Partial));
    await step("awards", () => loadAllAwards(season, full ? LoadType.Full : LoadType.Partial));
    if (full) await step("future events", () => loadFutureEvents(season));

    console.info(`[mirror] sync (${mode}) finished in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    await DATA_SOURCE.destroy();
}

main().then(
    () => process.exit(0),
    (e) => {
        console.error(e);
        process.exit(1);
    }
);
