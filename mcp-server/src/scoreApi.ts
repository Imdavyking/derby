/**
 * Minimal live-score lookup. Uses TheSportsDB's free, keyless v1 endpoint —
 * good enough for a hackathon demo; swap in a paid provider (e.g.
 * football-data.org, already stubbed via config.footballDataApiKey) for
 * production-grade coverage and lower latency.
 */

export interface ScoreResult {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
  status: string;
  /** true once the match has a final, official result. */
  isFinal: boolean;
}

const FINAL_STATUSES = new Set(["match finished", "ft", "finished", "ended"]);

export async function lookupEventById(fixtureId: string): Promise<ScoreResult> {
  const url = `https://www.thesportsdb.com/api/v1/json/3/lookupevent.php?id=${encodeURIComponent(
    fixtureId,
  )}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`TheSportsDB lookup failed: ${res.status}`);
  }
  const data = (await res.json()) as { events: any[] | null };
  const event = data.events?.[0];
  if (!event) {
    throw new Error(`No fixture found for id ${fixtureId}`);
  }

  const status = String(event.strStatus ?? event.strProgress ?? "scheduled").toLowerCase();
  return {
    fixtureId,
    homeTeam: event.strHomeTeam,
    awayTeam: event.strAwayTeam,
    homeScore: event.intHomeScore !== null ? Number(event.intHomeScore) : null,
    awayScore: event.intAwayScore !== null ? Number(event.intAwayScore) : null,
    status,
    isFinal: FINAL_STATUSES.has(status),
  };
}

/** Derive a Side ("home" | "draw" | "away") once a fixture is final. */
export function winnerFromScore(score: ScoreResult): "home" | "draw" | "away" | null {
  if (!score.isFinal || score.homeScore === null || score.awayScore === null) {
    return null;
  }
  if (score.homeScore > score.awayScore) return "home";
  if (score.awayScore > score.homeScore) return "away";
  return "draw";
}
