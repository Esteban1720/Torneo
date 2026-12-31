const tournamentListCacheKey = "torneoplay-tournament-list-cache-v1";
const tournamentDetailsCacheKey = "torneoplay-tournament-details-cache-v1";
const maxCachedTournamentDetails = 8;

function serializedDate(value) {
  return typeof value?.toDate === "function" ? value.toDate().toISOString() : value || "";
}

function summarizeTournament(tournament) {
  return {
    id: tournament.id,
    name: tournament.name,
    format: tournament.format || "",
    date: tournament.date || "",
    createdAt: serializedDate(tournament.createdAt),
  };
}

function readCache(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch (error) {
    console.warn(`No se pudo leer la caché local de torneos (${key}).`, error);
    return fallback;
  }
}

function writeCache(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`No se pudo actualizar la caché local de torneos (${key}).`, error);
  }
}

export function getCachedTournamentList() {
  const cached = readCache(tournamentListCacheKey, []);
  if (!Array.isArray(cached)) return [];
  return cached.filter((tournament) => (
    tournament
    && typeof tournament.id === "string"
    && typeof tournament.name === "string"
  ));
}

export function cacheTournamentList(tournaments) {
  const summaries = tournaments
    .filter((tournament) => tournament && typeof tournament.id === "string" && typeof tournament.name === "string")
    .map(summarizeTournament)
    .slice(0, 100);
  writeCache(tournamentListCacheKey, summaries);
}

export function getCachedTournament(tournamentId) {
  const cached = readCache(tournamentDetailsCacheKey, {});
  const tournament = cached?.[tournamentId]?.tournament;
  if (!tournament || !Array.isArray(tournament.teams) || !Array.isArray(tournament.matches)) return null;
  return tournament;
}

export function cacheTournament(tournament) {
  if (!tournament || typeof tournament.id !== "string") return;
  if (Array.isArray(tournament.teams) && Array.isArray(tournament.matches)) {
    const stored = readCache(tournamentDetailsCacheKey, {});
    const cached = stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
    cached[tournament.id] = {
      savedAt: Date.now(),
      tournament: {
        ...tournament,
        createdAt: serializedDate(tournament.createdAt),
      },
    };
    const retained = Object.entries(cached)
      .filter((entry) => entry[1] && typeof entry[1].savedAt === "number")
      .sort((left, right) => right[1].savedAt - left[1].savedAt)
      .slice(0, maxCachedTournamentDetails);
    writeCache(tournamentDetailsCacheKey, Object.fromEntries(retained));
  }

  const list = getCachedTournamentList();
  const summary = summarizeTournament(tournament);
  const updatedList = [summary, ...list.filter((entry) => entry.id !== tournament.id)];
  updatedList.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  cacheTournamentList(updatedList);
}
