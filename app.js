import { cacheTournament, getCachedTournament } from "./tournament-cache.js";

const firebaseServicePromise = import("./firebase-service.js");
const STORAGE_KEY = "cancha-tournament-v1";
const MAX_MATCH_COUNT = 500;
const state = {
  teams: [],
  tournament: null,
  pendingTournamentId: null,
  pendingTournamentOwnerUid: null,
  canEdit: true,
  backendReady: false,
  toastTimer: null,
};

const elements = {
  setup: document.querySelector("#setup-view"),
  dashboard: document.querySelector("#dashboard-view"),
  teamForm: document.querySelector("#team-form"),
  teamName: document.querySelector("#team-name"),
  teamLogo: document.querySelector("#team-logo"),
  uploadLabel: document.querySelector("#upload-label"),
  teamList: document.querySelector("#team-list"),
  teamCount: document.querySelector("#team-count"),
  emptyRoster: document.querySelector("#empty-roster"),
  rosterGuidance: document.querySelector("#roster-guidance"),
  rosterDot: document.querySelector(".roster-dot"),
  createButton: document.querySelector("#create-button"),
  toast: document.querySelector("#toast"),
  groupsSetting: document.querySelector("#groups-setting"),
  leagueFinalSetting: document.querySelector("#league-final-setting"),
  leagueFinalToggle: document.querySelector("#league-final-toggle"),
  groupPreview: document.querySelector("#group-preview"),
  matchCountSetting: document.querySelector("#match-count-setting"),
  matchCountLabel: document.querySelector("#match-count-label"),
  matchCountInput: document.querySelector("#match-count"),
  matchCountHint: document.querySelector("#match-count-hint"),
  tournamentDate: document.querySelector("#tournament-date"),
  datePickerButton: document.querySelector("#date-picker-button"),
  matchList: document.querySelector("#match-list"),
  standings: document.querySelector("#standings-content"),
  shareStandings: document.querySelector("#share-standings"),
  editTournament: document.querySelector("#edit-tournament"),
  tournamentLoading: document.querySelector("#tournament-loading"),
};

function createId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function getCurrentDateValue() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => elements.toast.classList.remove("show"), 2800);
}

function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      teams: state.teams,
      tournament: state.tournament,
      pendingTournamentId: state.pendingTournamentId,
      pendingTournamentOwnerUid: state.pendingTournamentOwnerUid,
    }));
  } catch (error) {
    showToast("No se pudo guardar en el navegador. Puede que no haya espacio de almacenamiento disponible.");
  }
}

async function saveState() {
  saveLocalState();
  if (!state.backendReady || !state.tournament || !state.canEdit) return;
  const { saveTournament } = await firebaseServicePromise;
  const saved = await saveTournament(state.tournament);
  state.tournament = { ...state.tournament, ...saved };
  state.pendingTournamentId = null;
  state.pendingTournamentOwnerUid = null;
  cacheTournament(state.tournament);
  saveLocalState();
}

function persistState() {
  saveState().catch((error) => showToast(`No se pudo guardar en Firestore: ${error.message}`));
}

function loadState() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (!stored || !Array.isArray(stored.teams)) return;
    state.teams = stored.teams.filter((team) => team && typeof team.name === "string" && typeof team.id === "string");
    if (stored.tournament && Array.isArray(stored.tournament.matches)) state.tournament = stored.tournament;
    state.teams = state.tournament?.teams || state.teams;
    state.pendingTournamentId = stored.pendingTournamentId || null;
    state.pendingTournamentOwnerUid = stored.pendingTournamentOwnerUid || null;
  } catch (error) {
    localStorage.removeItem(STORAGE_KEY);
    showToast("No se pudo cargar el torneo guardado. Puedes crear uno nuevo.");
  }
}

function renderTeams() {
  elements.teamList.replaceChildren();
  elements.teamCount.textContent = `${state.teams.length} ${state.teams.length === 1 ? "EQUIPO" : "EQUIPOS"}`;
  elements.emptyRoster.classList.toggle("hidden", state.teams.length > 0);
  elements.createButton.disabled = state.teams.length < 2 || !state.backendReady || !state.canEdit;
  elements.rosterGuidance.textContent = state.teams.length < 2 ? "Necesitas al menos 2 equipos" : `${state.teams.length} equipos listos para jugar`;
  elements.rosterDot.classList.toggle("ready", state.teams.length >= 2);
  updateGroupPreview();
  updateMatchCountSetting();

  state.teams.forEach((team, index) => {
    const item = document.createElement("li");
    item.className = "team-item";
    const logo = document.createElement("span");
    logo.className = "team-logo";
    if (team.logo) {
      const image = document.createElement("img");
      image.src = team.logo;
      image.alt = `Escudo de ${team.name}`;
      logo.append(image);
    } else {
      logo.textContent = team.name.trim().charAt(0).toUpperCase();
    }
    const name = document.createElement("span");
    name.className = "team-item-name";
    name.textContent = team.name;
    const number = document.createElement("span");
    number.className = "team-item-number";
    number.textContent = String(index + 1).padStart(2, "0");
    const remove = document.createElement("button");
    remove.className = "remove-team";
    remove.type = "button";
    remove.setAttribute("aria-label", `Eliminar ${team.name}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      if (state.tournament?.id) {
        state.pendingTournamentId = state.tournament.id;
        state.pendingTournamentOwnerUid = state.tournament.ownerUid;
      }
      state.teams = state.teams.filter((entry) => entry.id !== team.id);
      if (state.tournament) state.tournament = null;
      renderTeams();
      persistState();
    });
    item.append(logo, name, number, remove);
    elements.teamList.append(item);
  });
}

function updateGroupPreview() {
  const teamCount = state.teams.length;
  if (teamCount === 0) {
    elements.groupPreview.textContent = "Agrega equipos para previsualizar el calendario.";
  } else if (teamCount < 3) {
    elements.groupPreview.textContent = "Agrega al menos 3 equipos para jugar fase de grupos.";
  } else {
    const dates = teamCount % 2 === 0 ? teamCount - 1 : teamCount;
    const gamesPerDate = Math.floor(teamCount / 2);
    const restLabel = teamCount % 2 === 0 ? "" : " En cada fecha, un equipo descansa.";
    elements.groupPreview.textContent = `Un grupo de ${teamCount}: ${dates} fechas, ${gamesPerDate} ${gamesPerDate === 1 ? "partido" : "partidos"} por fecha.${restLabel}`;
  }
}

function selectedFormat() {
  return document.querySelector('input[name="format"]:checked').value;
}

function getDefaultMatchCount(format, teamCount) {
  if (format === "league") return teamCount * (teamCount - 1);
  return 0;
}

function getUniqueMatchCount(format, teamCount) {
  return (teamCount * (teamCount - 1)) / 2;
}

function updateMatchCountSetting() {
  const format = selectedFormat();
  const isAdjustable = format === "league";
  elements.matchCountSetting.classList.toggle("hidden", !isAdjustable);
  if (!isAdjustable) return;

  const defaultCount = getDefaultMatchCount(format, state.teams.length);
  const minimum = 1;
  const step = 1;
  const rawMaximum = Math.max(MAX_MATCH_COUNT, defaultCount);
  const maximum = minimum + Math.floor((rawMaximum - minimum) / step) * step;
  elements.matchCountLabel.textContent = "PARTIDOS DE LIGA";
  elements.matchCountInput.min = String(minimum);
  elements.matchCountInput.max = String(maximum);
  elements.matchCountInput.step = String(step);
  if (!elements.matchCountInput.dataset.userEdited) {
    elements.matchCountInput.value = String(Math.max(minimum, defaultCount));
  }

  if (state.teams.length < 2) {
    elements.matchCountHint.textContent = "Agrega equipos para calcular la cantidad recomendada.";
    return;
  }

  const count = Number(elements.matchCountInput.value);
  if (!Number.isSafeInteger(count) || count < minimum || count > maximum || (count - minimum) % step !== 0) {
    elements.matchCountHint.textContent = `Ingresa un número entero entre ${minimum} y ${maximum}.`;
    return;
  }

  const replayNote = count > getUniqueMatchCount(format, state.teams.length)
    ? " Se repetirán cruces para completar la cantidad."
    : "";
  const partialScheduleNote = count < defaultCount
    ? " La vuelta puede quedar incompleta."
    : "";
  elements.matchCountHint.textContent = `Se programarán ${count} partidos.${replayNote}${partialScheduleNote} Máximo: ${maximum}.`;
}

function makeRoundRobin(teams, roundPrefix, includeByes = false) {
  const participants = [...teams];
  if (participants.length % 2 !== 0) participants.push(null);
  const rounds = [];
  const roundCount = participants.length - 1;
  const half = participants.length / 2;
  let rotating = [...participants];

  for (let roundIndex = 0; roundIndex < roundCount; roundIndex += 1) {
    const games = [];
    for (let gameIndex = 0; gameIndex < half; gameIndex += 1) {
      const home = rotating[gameIndex];
      const away = rotating[rotating.length - 1 - gameIndex];
      if (home && away) {
        games.push({ id: createId(), homeId: home.id, awayId: away.id, homeScore: "", awayScore: "", round: `${roundPrefix} ${roundIndex + 1}` });
      } else if (includeByes && (home || away)) {
        const restingTeam = home || away;
        games.push({ id: createId(), homeId: restingTeam.id, awayId: null, homeScore: "", awayScore: "", bye: true, round: `${roundPrefix} ${roundIndex + 1}` });
      }
    }
    rounds.push(games);
    rotating = [rotating[0], rotating[rotating.length - 1], ...rotating.slice(1, -1)];
  }
  return rounds;
}

function createLeagueMatches(teams, totalMatches) {
  const rounds = makeRoundRobin(teams, "JORNADA");
  const matches = [];
  let cycle = 0;
  while (matches.length < totalMatches) {
    rounds.forEach((round, roundIndex) => {
      if (matches.length >= totalMatches) return;
      const roundName = cycle === 0
        ? `JORNADA ${roundIndex + 1}`
        : cycle === 1
          ? `JORNADA VUELTA ${roundIndex + 1}`
          : `JORNADA EXTRA ${cycle - 1} · ${roundIndex + 1}`;
      round.forEach((match) => {
        if (matches.length >= totalMatches) return;
        const reverse = cycle % 2 === 1;
        matches.push({
          id: createId(),
          homeId: reverse ? match.awayId : match.homeId,
          awayId: reverse ? match.homeId : match.awayId,
          homeScore: "",
          awayScore: "",
          round: roundName,
        });
      });
    });
    cycle += 1;
  }
  return matches;
}

function createGroupMatches(teams) {
  return makeRoundRobin(teams, "FECHA", true).flat().map((match) => ({ ...match, phase: "groups" }));
}

function createKnockoutMatches(teams, roundPrefix) {
  const shuffled = [...teams];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }
  const bracketSize = 2 ** Math.ceil(Math.log2(shuffled.length));
  const byeCount = bracketSize - shuffled.length;
  const byeTeams = shuffled.slice(0, byeCount);
  const remainingTeams = shuffled.slice(byeCount);
  const matches = [];
  byeTeams.forEach((team) => {
    matches.push({ id: createId(), homeId: team.id, awayId: null, homeScore: "", awayScore: "", winnerId: team.id, bye: true, round: roundPrefix });
  });
  for (let index = 0; index < remainingTeams.length; index += 2) {
    const home = remainingTeams[index];
    const away = remainingTeams[index + 1];
    matches.push({ id: createId(), homeId: home.id, awayId: away.id, homeScore: "", awayScore: "", round: roundPrefix });
  }
  for (let index = matches.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [matches[index], matches[swapIndex]] = [matches[swapIndex], matches[index]];
  }
  return matches;
}

function knockoutRoundName(teamCount) {
  if (teamCount === 2) return "FINAL";
  if (teamCount <= 4) return "SEMIFINAL";
  if (teamCount <= 8) return "CUARTOS";
  if (teamCount <= 16) return "OCTAVOS";
  return "ELIMINATORIA";
}

function advanceKnockoutRound() {
  const tournament = state.tournament;
  if (tournament.phase !== "knockout") return;
  const knockoutMatches = tournament.matches.filter((match) => match.phase === "knockout");
  if (!knockoutMatches.length) return;
  const currentRound = knockoutMatches[knockoutMatches.length - 1].round;
  const roundMatches = knockoutMatches.filter((match) => match.round === currentRound);
  if (roundMatches.some((match) => !match.winnerId)) return;
  const winners = roundMatches.map((match) => getTeam(match.winnerId)).filter(Boolean);
  if (winners.length === 1) {
    tournament.phase = "complete";
    tournament.winnerId = winners[0].id;
    return;
  }
  const nextRound = createKnockoutMatches(winners, knockoutRoundName(winners.length));
  nextRound.forEach((match) => { match.phase = "knockout"; });
  tournament.matches.push(...nextRound);
}

function advanceFromGroups() {
  const tournament = state.tournament;
  if (tournament.phase !== "groups") return;
  const groupMatches = tournament.matches.filter((match) => match.phase === "groups" && !match.bye);
  if (!groupMatches.length || groupMatches.some((match) => match.homeScore === "" || match.awayScore === "")) return;
  const rankedGroups = tournament.groups.map((group) => standingsFor(group.teamIds, groupMatches));
  if (rankedGroups.some((standings) => standings.length < 1)) {
    showToast("No hay suficientes equipos para iniciar la fase final.");
    return;
  }
  const runnersUp = rankedGroups.map((standings) => standings[1]?.team).filter(Boolean);
  const qualifiers = [];
  rankedGroups.forEach((standings, index) => {
    qualifiers.push(standings[0].team);
    const nextRunner = rankedGroups[(index + 1) % rankedGroups.length][1]?.team;
    if (nextRunner) qualifiers.push(nextRunner);
  });
  runnersUp.forEach((runner) => {
    if (!qualifiers.some((team) => team.id === runner.id)) qualifiers.push(runner);
  });
  const firstRound = createKnockoutMatches(qualifiers, knockoutRoundName(qualifiers.length));
  firstRound.forEach((match) => { match.phase = "knockout"; });
  tournament.matches.push(...firstRound);
  tournament.phase = "knockout";
  advanceKnockoutRound();
}

function advanceFromLeague() {
  const tournament = state.tournament;
  if (tournament.format !== "league" || tournament.phase !== "league" || !tournament.leagueFinalEnabled) return;
  const leagueMatches = tournament.matches.filter((match) => match.phase !== "knockout" && !match.bye);
  if (!leagueMatches.length || leagueMatches.some((match) => match.homeScore === "" || match.awayScore === "")) return;

  const standings = standingsFor(tournament.teams.map((team) => team.id), leagueMatches);
  if (standings.length < 2) {
    showToast("No hay suficientes equipos para disputar la final de liga.");
    return;
  }
  tournament.matches.push({
    id: createId(),
    homeId: standings[0].team.id,
    awayId: standings[1].team.id,
    homeScore: "",
    awayScore: "",
    round: "FINAL",
    phase: "knockout",
  });
  tournament.phase = "knockout";
}

async function buildTournament() {
  const format = selectedFormat();
  if (state.teams.length < 2) return;
  if (format === "groups" && state.teams.length < 3) {
    showToast("La fase de grupos necesita al menos 3 equipos.");
    return;
  }
  const usesMatchCount = format === "league";
  const matchCount = usesMatchCount ? Number(elements.matchCountInput.value) : 0;
  const minimumMatchCount = Number(elements.matchCountInput.min);
  const maximumMatchCount = Number(elements.matchCountInput.max);
  const matchCountStep = Number(elements.matchCountInput.step);
  const invalidMatchCount = usesMatchCount && (!Number.isSafeInteger(matchCount)
    || matchCount < minimumMatchCount
    || matchCount > maximumMatchCount
    || (matchCount - minimumMatchCount) % matchCountStep !== 0);
  if (invalidMatchCount) {
    showToast(`El total de partidos debe estar entre ${minimumMatchCount} y ${maximumMatchCount}.`);
    elements.matchCountInput.focus();
    return;
  }
  const title = document.querySelector("#tournament-name").value.trim();
  if (!title) {
    showToast("Escribe un nombre para tu torneo.");
    document.querySelector("#tournament-name").focus();
    return;
  }
  const date = elements.tournamentDate.value || getCurrentDateValue();
  const previousTournament = state.tournament;
  const tournament = {
    id: previousTournament?.id || state.pendingTournamentId || undefined,
    ownerUid: previousTournament?.ownerUid || state.pendingTournamentOwnerUid || undefined,
    createdAt: previousTournament?.createdAt,
    name: title,
    date,
    format,
    matchCount: format === "league" ? matchCount : null,
    leagueFinalEnabled: format === "league" && elements.leagueFinalToggle.checked,
    teams: [...state.teams],
    groups: [],
    matches: [],
    phase: format === "groups" ? "groups" : format === "knockout" ? "knockout" : "league",
  };
  if (format === "groups") {
    const shuffled = [...state.teams].sort(() => Math.random() - 0.5);
    tournament.groups.push({ name: "GRUPO A", teamIds: shuffled.map((team) => team.id) });
    tournament.matches = createGroupMatches(shuffled);
  } else if (format === "league") {
    tournament.matches = createLeagueMatches(state.teams, matchCount);
  } else {
    tournament.matches = createKnockoutMatches(state.teams, knockoutRoundName(state.teams.length)).map((match) => ({ ...match, phase: "knockout" }));
  }
  state.tournament = tournament;
  if (format === "knockout") advanceKnockoutRound();
  elements.createButton.disabled = true;
  try {
    await saveState();
  } catch (error) {
    showToast(`No se pudo guardar el torneo en Firestore: ${error.message}`);
    renderTeams();
    return;
  }
  renderDashboard();
  elements.setup.classList.add("hidden");
  elements.dashboard.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function getTeam(teamId) {
  return state.tournament.teams.find((team) => team.id === teamId);
}

function addTeamLabel(parent, team, compact = false) {
  const row = document.createElement("div");
  row.className = compact ? "standings-team" : "match-team";
  const logo = document.createElement("span");
  logo.className = compact ? "mini-logo" : "mini-logo";
  if (team.logo) {
    const image = document.createElement("img");
    image.src = team.logo;
    image.alt = "";
    logo.append(image);
  } else {
    logo.textContent = team.name.charAt(0).toUpperCase();
  }
  const name = document.createElement("span");
  name.className = "match-team-name";
  name.textContent = team.name;
  row.append(logo, name);
  parent.append(row);
}

function renderMatches() {
  elements.matchList.replaceChildren();
  const tournament = state.tournament;
  const matches = tournament.matches;
  const knockoutRounds = matches.filter((match) => match.phase === "knockout");
  const activeKnockoutRound = knockoutRounds.length ? knockoutRounds[knockoutRounds.length - 1].round : "";
  const scheduledMatches = matches.filter((match) => !match.bye).length;
  const rests = matches.filter((match) => match.phase === "groups" && match.bye).length;
  document.querySelector("#match-count").textContent = `${scheduledMatches} ${scheduledMatches === 1 ? "PARTIDO" : "PARTIDOS"}${rests ? ` · ${rests} DESCANSOS` : ""}`;
  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "empty-matches";
    empty.textContent = "No hay partidos programados en esta ronda.";
    elements.matchList.append(empty);
    return;
  }
  matches.forEach((match) => {
    const home = getTeam(match.homeId);
    const away = getTeam(match.awayId);
    if (!home) return;
    const card = document.createElement("article");
    card.className = `match-card${match.bye && match.phase === "groups" ? " match-card-rest" : ""}`;
    const round = document.createElement("span");
    round.className = "match-round";
    round.textContent = match.round;
    const shareButton = document.createElement("button");
    shareButton.className = "match-share-button";
    shareButton.type = "button";
    shareButton.textContent = "↗";
    shareButton.title = match.bye && match.phase === "groups" ? "Compartir este descanso" : "Compartir este partido";
    shareButton.setAttribute("aria-label", away
      ? `Compartir partido ${home.name} contra ${away.name}`
      : match.phase === "groups"
        ? `Compartir descanso de ${home.name}`
        : `Compartir clasificación de ${home.name}`);
    shareButton.addEventListener("click", () => shareMatch(match, shareButton));
    const teams = document.createElement("div");
    teams.className = "match-teams";
    addTeamLabel(teams, home);
    if (away) addTeamLabel(teams, away);
    else {
      const byeLabel = document.createElement("span");
      byeLabel.className = "match-team-name";
      byeLabel.textContent = match.phase === "groups" ? "DESCANSA ESTA FECHA" : "AVANZA AUTOMÁTICAMENTE";
      teams.append(byeLabel);
    }
    const inputs = document.createElement("div");
    inputs.className = "score-inputs";
    if (match.bye) {
      const status = document.createElement("span");
      status.className = "match-status played";
      status.textContent = match.phase === "groups" ? "DESCANSO" : "CLASIFICADO";
      inputs.append(status);
      card.append(round, teams, inputs, shareButton);
      elements.matchList.append(card);
      return;
    }
    const homeScore = document.createElement("input");
    const awayScore = document.createElement("input");
    [homeScore, awayScore].forEach((input) => {
      input.type = "number";
      input.min = "0";
      input.max = "99";
      input.step = "1";
      input.inputMode = "numeric";
      input.className = "score-input";
      input.setAttribute("aria-label", "Goles");
      input.disabled = (match.phase === "groups" && tournament.phase !== "groups")
        || (tournament.format === "league" && tournament.phase !== "league" && match.phase !== "knockout")
        || (match.phase === "knockout" && (tournament.phase !== "knockout" || match.round !== activeKnockoutRound))
        || !state.canEdit;
    });
    homeScore.value = match.homeScore;
    awayScore.value = match.awayScore;
    const saveScore = () => {
      if ((homeScore.value === "") !== (awayScore.value === "")) {
        const enteredInput = homeScore.value === "" ? awayScore : homeScore;
        const enteredScore = Number(enteredInput.value);
        if (!Number.isSafeInteger(enteredScore) || enteredScore < 0 || enteredScore > 99) {
          showToast("Cada marcador debe ser un número entero entre 0 y 99.");
          enteredInput.value = enteredInput === homeScore ? String(match.homeScore) : String(match.awayScore);
        }
        return;
      }
      const emptyScore = homeScore.value === "" && awayScore.value === "";
      const parsedHomeScore = Number(homeScore.value);
      const parsedAwayScore = Number(awayScore.value);
      if (!emptyScore && (!Number.isSafeInteger(parsedHomeScore) || parsedHomeScore < 0 || parsedHomeScore > 99
        || !Number.isSafeInteger(parsedAwayScore) || parsedAwayScore < 0 || parsedAwayScore > 99)) {
        showToast("Cada marcador debe ser un número entero entre 0 y 99.");
        homeScore.value = String(match.homeScore);
        awayScore.value = String(match.awayScore);
        return;
      }
      const nextHomeScore = emptyScore ? "" : parsedHomeScore;
      const nextAwayScore = emptyScore ? "" : parsedAwayScore;
      if (match.phase === "knockout" && nextHomeScore !== "" && nextHomeScore === nextAwayScore) {
        showToast("En eliminatoria no puede haber empate. Registra el resultado tras los penales.");
        homeScore.value = String(match.homeScore);
        awayScore.value = String(match.awayScore);
        return;
      }
      match.homeScore = nextHomeScore;
      match.awayScore = nextAwayScore;
      if (nextHomeScore === "") {
        delete match.winnerId;
      } else {
        match.winnerId = nextHomeScore > nextAwayScore ? match.homeId : match.awayId;
      }
      if (match.phase === "groups" && state.tournament.phase === "groups") advanceFromGroups();
      if (state.tournament.format === "league" && state.tournament.phase === "league") advanceFromLeague();
      if (match.phase === "knockout") advanceKnockoutRound();
      persistState();
      renderDashboardContent();
    };
    homeScore.addEventListener("change", saveScore);
    awayScore.addEventListener("change", saveScore);
    const separator = document.createElement("span");
    separator.className = "score-separator";
    separator.textContent = "—";
    const status = document.createElement("span");
    status.className = `match-status${match.homeScore !== "" && match.awayScore !== "" ? " played" : ""}`;
    status.textContent = match.homeScore !== "" && match.awayScore !== "" ? "FINAL" : "PENDIENTE";
    inputs.append(homeScore, separator, awayScore, status);
    card.append(round, teams, inputs, shareButton);
    elements.matchList.append(card);
  });
}

function standingsFor(teamIds, matches) {
  const table = teamIds.map((id) => ({ team: getTeam(id), played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, points: 0 }));
  const byId = new Map(table.map((entry) => [entry.team.id, entry]));
  matches.filter((match) => match.homeScore !== "" && match.awayScore !== "").forEach((match) => {
    const home = byId.get(match.homeId);
    const away = byId.get(match.awayId);
    if (!home || !away) return;
    const homeScore = homeScoreValue(match.homeScore);
    const awayScore = homeScoreValue(match.awayScore);
    home.played += 1; away.played += 1;
    home.goalsFor += homeScore; home.goalsAgainst += awayScore;
    away.goalsFor += awayScore; away.goalsAgainst += homeScore;
    if (homeScore > awayScore) { home.won += 1; away.lost += 1; home.points += 3; }
    else if (homeScore < awayScore) { away.won += 1; home.lost += 1; away.points += 3; }
    else { home.drawn += 1; away.drawn += 1; home.points += 1; away.points += 1; }
  });
  table.sort((a, b) => b.points - a.points || a.team.name.localeCompare(b.team.name));

  let start = 0;
  while (start < table.length) {
    let end = start + 1;
    while (end < table.length && table[start].points === table[end].points) end += 1;
    const tiedTeams = table.slice(start, end);
    if (tiedTeams.length > 1) {
      const tiedIds = new Set(tiedTeams.map((entry) => entry.team.id));
      const headToHead = new Map(tiedTeams.map((entry) => [entry.team.id, { goalsFor: 0, goalsAgainst: 0, points: 0 }]));
      matches.filter((match) => match.homeScore !== "" && match.awayScore !== "").forEach((match) => {
        const home = headToHead.get(match.homeId);
        const away = headToHead.get(match.awayId);
        if (!home || !away || !tiedIds.has(match.homeId) || !tiedIds.has(match.awayId)) return;
        const homeScore = homeScoreValue(match.homeScore);
        const awayScore = homeScoreValue(match.awayScore);
        home.goalsFor += homeScore;
        home.goalsAgainst += awayScore;
        away.goalsFor += awayScore;
        away.goalsAgainst += homeScore;
        if (homeScore > awayScore) home.points += 3;
        else if (homeScore < awayScore) away.points += 3;
        else { home.points += 1; away.points += 1; }
      });
      tiedTeams.sort((a, b) => {
        const headToHeadA = headToHead.get(a.team.id);
        const headToHeadB = headToHead.get(b.team.id);
        return headToHeadB.points - headToHeadA.points
          || (headToHeadB.goalsFor - headToHeadB.goalsAgainst) - (headToHeadA.goalsFor - headToHeadA.goalsAgainst)
          || headToHeadB.goalsFor - headToHeadA.goalsFor
          || (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst)
          || b.goalsFor - a.goalsFor
          || a.team.name.localeCompare(b.team.name);
      });
      table.splice(start, tiedTeams.length, ...tiedTeams);
    }
    start = end;
  }
  return table;
}

function getStandingsTables(tournament) {
  if (tournament.format === "groups") {
    const groupMatches = tournament.matches.filter((match) => match.phase === "groups" && !match.bye);
    return tournament.groups.map((group) => ({
      name: group.name,
      table: standingsFor(group.teamIds, groupMatches),
    }));
  }
  if (tournament.format === "league") {
    return [{
      name: "CLASIFICACIÓN",
      table: standingsFor(
        tournament.teams.map((team) => team.id),
        tournament.matches.filter((match) => match.phase !== "knockout"),
      ),
    }];
  }
  return [];
}

function homeScoreValue(score) {
  return Number.isFinite(Number(score)) && Number(score) >= 0 ? Number(score) : 0;
}

function makeStandingsTable(table, qualifiedCount = 0) {
  const wrapper = document.createElement("div");
  const htmlTable = document.createElement("table");
  htmlTable.className = "standings-table";
  const head = document.createElement("thead");
  head.innerHTML = "<tr><th>#</th><th>EQUIPO</th><th>PJ</th><th>DG</th><th>GF</th><th>PTS</th></tr>";
  const body = document.createElement("tbody");
  table.forEach((entry, index) => {
    const row = document.createElement("tr");
    if (index < qualifiedCount) row.className = "qualified";
    const rank = document.createElement("td");
    rank.className = "rank";
    rank.textContent = String(index + 1).padStart(2, "0");
    const teamCell = document.createElement("td");
    addTeamLabel(teamCell, entry.team, true);
    const played = document.createElement("td");
    played.textContent = String(entry.played);
    const difference = document.createElement("td");
    difference.textContent = String(entry.goalsFor - entry.goalsAgainst);
    const goalsFor = document.createElement("td");
    goalsFor.textContent = String(entry.goalsFor);
    const points = document.createElement("td");
    points.className = "points";
    points.textContent = String(entry.points);
    row.append(rank, teamCell, played, difference, goalsFor, points);
    body.append(row);
  });
  htmlTable.append(head, body);
  wrapper.append(htmlTable);
  return wrapper;
}

function renderStandings() {
  elements.standings.replaceChildren();
  const tournament = state.tournament;
  const standingsTables = getStandingsTables(tournament);
  elements.shareStandings.classList.toggle("hidden", standingsTables.length === 0);
  if (tournament.format === "groups") {
    document.querySelector("#standings-heading").textContent = "FASE DE GRUPOS";
    standingsTables.forEach(({ name, table }) => {
      const block = document.createElement("section");
      block.className = "group-block";
      const title = document.createElement("h4");
      title.className = "group-title";
      title.textContent = name;
      block.append(title, makeStandingsTable(table, 2));
      elements.standings.append(block);
    });
    const bracket = renderBracket(tournament);
    if (bracket) elements.standings.append(bracket);
  } else if (tournament.format === "knockout") {
    document.querySelector("#standings-heading").textContent = "CUADRO FINAL";
    const bracket = renderBracket(tournament);
    if (bracket) elements.standings.append(bracket);
  } else {
    document.querySelector("#standings-heading").textContent = "CLASIFICACIÓN";
    elements.standings.append(makeStandingsTable(standingsTables[0].table));
    const bracket = renderBracket(tournament);
    if (bracket) elements.standings.append(bracket);
  }
  const winner = tournament.winnerId && getTeam(tournament.winnerId);
  if (winner) {
    const champion = document.createElement("div");
    champion.className = "champion-banner";
    const label = document.createElement("span");
    label.textContent = `🏆 CAMPEÓN: ${winner.name}`;
    const shareButton = document.createElement("button");
    shareButton.className = "standings-share-button";
    shareButton.type = "button";
    shareButton.textContent = "COMPARTIR ↗";
    shareButton.setAttribute("aria-label", `Compartir al equipo campeón ${winner.name}`);
    shareButton.addEventListener("click", () => shareChampion(tournament, winner, shareButton));
    champion.append(label, shareButton);
    elements.standings.append(champion);
  }
}

function renderBracket(tournament) {
  const rounds = [...new Set(tournament.matches.filter((match) => match.phase === "knockout").map((match) => match.round))];
  if (!rounds.length) return null;
  const bracket = document.createElement("div");
  rounds.forEach((roundName) => {
    const block = document.createElement("section");
    block.className = "group-block";
    const title = document.createElement("h4");
    title.className = "group-title";
    title.textContent = roundName;
    block.append(title);
    tournament.matches.filter((match) => match.phase === "knockout" && match.round === roundName).forEach((match) => {
      const result = document.createElement("p");
      result.className = "bracket-result";
      const home = getTeam(match.homeId);
      const away = getTeam(match.awayId);
      const homeScore = match.bye ? "BYE" : match.homeScore === "" ? "—" : match.homeScore;
      const awayScore = match.bye ? "" : match.awayScore === "" ? "—" : match.awayScore;
      result.textContent = `${home ? home.name : "Equipo"}  ${homeScore}${away ? ` – ${awayScore}  ${away.name}` : ""}`;
      block.append(result);
    });
    bracket.append(block);
  });
  return bracket;
}

function renderDashboardContent() {
  renderMatches();
  renderStandings();
  const tournament = state.tournament;
  const scheduledMatches = tournament.matches.filter((match) => !match.bye);
  const played = scheduledMatches.filter((match) => match.homeScore !== "" && match.awayScore !== "").length;
  const formatStatus = tournament.phase === "complete"
    ? "FINALIZADO"
    : tournament.format === "groups"
      ? tournament.phase === "knockout" ? "FASE FINAL" : "GRUPOS"
      : tournament.format === "league"
        ? tournament.phase === "knockout" ? "FINAL DE LIGA" : "LIGA"
        : "ELIMINATORIA";
  const stats = [
    ["EQUIPOS", tournament.teams.length],
    ["PARTIDOS JUGADOS", `${played} / ${scheduledMatches.length}`],
    ["FORMATO", formatStatus],
  ];
  const container = document.querySelector("#dashboard-stats");
  container.replaceChildren();
  stats.forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "stat-card";
    const title = document.createElement("span");
    title.className = "stat-label";
    title.textContent = label;
    const number = document.createElement("span");
    number.className = "stat-value";
    number.textContent = String(value);
    card.append(title, number);
    container.append(card);
  });
}

function renderDashboard() {
  const tournament = state.tournament;
  if (!tournament) return;
  elements.editTournament.classList.toggle("hidden", !state.canEdit);
  document.querySelector("#dashboard-title").textContent = tournament.name;
  const formatName = tournament.format === "groups"
    ? tournament.phase === "knockout" ? "Fase de grupos · fase final" : "Fase de grupos"
    : tournament.format === "league"
      ? tournament.phase === "knockout" ? "Liga · final" : "Liga · todos contra todos, ida y vuelta"
      : "Eliminatoria directa";
  document.querySelector("#dashboard-subtitle").textContent = [tournament.date, formatName].filter(Boolean).join(" · ");
  document.querySelector("#matches-heading").textContent = tournament.format === "league" ? "JORNADAS" : "PARTIDOS";
  renderDashboardContent();
}

function formatStartDate(date) {
  if (!date) return "";
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

function getTournamentFormatLabel(tournament) {
  if (tournament.format === "groups") return "FASE DE GRUPOS + ELIMINATORIA";
  if (tournament.format === "league") return "LIGA · TODOS CONTRA TODOS";
  return "ELIMINATORIA DIRECTA";
}

function getSafeFileName(name) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "torneo";
}

const posterLogoCache = new Map();

function loadPosterLogos(teams) {
  return Promise.all(teams.map((team) => {
    if (!team.logo) return Promise.resolve([team.id, null]);
    let imagePromise = posterLogoCache.get(team.logo);
    if (!imagePromise) {
      imagePromise = new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => {
          posterLogoCache.delete(team.logo);
          resolve(null);
        };
        image.src = team.logo;
      });
      posterLogoCache.set(team.logo, imagePromise);
    }
    return imagePromise.then((image) => [team.id, image]);
  })).then((entries) => new Map(entries));
}

function fitCanvasText(context, text, maxWidth, initialSize, minSize = 14) {
  let size = initialSize;
  context.font = `700 ${size}px "Barlow Condensed", sans-serif`;
  while (context.measureText(text).width > maxWidth && size > minSize) {
    size -= 2;
    context.font = `700 ${size}px "Barlow Condensed", sans-serif`;
  }
  return context.font;
}

function drawPosterLogo(context, team, image, x, y, size = 64) {
  if (image && image.complete && image.naturalWidth > 0) {
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.save();
    context.beginPath();
    context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
    context.clip();
    context.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
    context.restore();
  } else {
    context.fillStyle = "#c6ff00";
    context.font = `700 ${Math.round(size * 0.47)}px "Barlow Condensed", sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(team.name.trim().charAt(0).toUpperCase(), x + size / 2, y + size / 2);
  }
}

function renderFixturePosterPage(tournament, matches, pageNumber, pageCount, logoImages, totalMatches = tournament.matches.filter((match) => !match.bye).length) {
  const width = 1080;
  const rowHeight = 82;
  const topHeight = 292;
  const footerHeight = 94;
  const height = topHeight + Math.max(matches.length, 1) * rowHeight + footerHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No se pudo crear la imagen del calendario.");

  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#081015");
  background.addColorStop(0.55, "#111d20");
  background.addColorStop(1, "#0b1216");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  const glow = context.createRadialGradient(850, 90, 8, 850, 90, 560);
  glow.addColorStop(0, "#c6ff0026");
  glow.addColorStop(1, "#c6ff0000");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  context.fillStyle = "#c6ff00";
  context.fillRect(0, 0, width, 10);
  context.strokeStyle = "#c6ff001b";
  context.lineWidth = 1;
  for (let x = -height; x < width; x += 95) {
    context.beginPath();
    context.moveTo(x, 10);
    context.lineTo(x + height * 0.6, height);
    context.stroke();
  }

  context.strokeStyle = "#c6ff00";
  context.lineWidth = 2;
  context.strokeRect(58, 52, 48, 48);
  context.fillStyle = "#c6ff00";
  context.font = 'italic 700 34px "Barlow Condensed", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("C", 82, 77);
  context.textAlign = "left";
  context.fillStyle = "#f3f6f3";
  context.font = '700 20px "DM Sans", sans-serif';
  context.fillText("TORNEOPLAY", 120, 71);
  context.fillStyle = "#a0b0ad";
  context.font = '700 13px "DM Sans", sans-serif';
  context.fillText("MATCHDAY · TEMPORADA 26", 120, 94);

  context.textAlign = "right";
  context.fillStyle = "#c6ff00";
  context.font = '700 15px "DM Sans", sans-serif';
  context.fillText(`${String(pageNumber).padStart(2, "0")} / ${String(pageCount).padStart(2, "0")}`, width - 62, 78);

  context.textAlign = "left";
  context.fillStyle = "#f3f6f3";
  context.font = fitCanvasText(context, tournament.name.toUpperCase(), width - 124, 58, 30);
  context.fillText(tournament.name.toUpperCase(), 62, 174);
  context.fillStyle = "#a9b8b7";
  context.font = '700 16px "DM Sans", sans-serif';
  const details = [formatStartDate(tournament.date), getTournamentFormatLabel(tournament)].filter(Boolean);
  context.fillText(details.join("  ·  ") || getTournamentFormatLabel(tournament), 64, 210);

  context.fillStyle = "#c6ff00";
  context.fillRect(62, 250, 28, 3);
  context.fillStyle = "#f3f6f3";
  context.font = '700 20px "Barlow Condensed", sans-serif';
  context.fillText("SORTEO Y ENFRENTAMIENTOS", 101, 253);
  context.fillStyle = "#92a3a2";
  context.font = '500 14px "DM Sans", sans-serif';
  context.fillText(`${tournament.teams.length} EQUIPOS  /  ${totalMatches} ${totalMatches === 1 ? "PARTIDO" : "PARTIDOS"}`, width - 62, 253);
  context.textAlign = "right";

  if (matches.length === 0) {
    context.textAlign = "center";
    context.fillStyle = "#a9b8b7";
    context.font = '500 18px "DM Sans", sans-serif';
    context.fillText("Aún no hay enfrentamientos programados.", width / 2, topHeight + 45);
  }

  matches.forEach((match, index) => {
    const home = getTeam(match.homeId);
    const away = getTeam(match.awayId);
    if (!home) return;
    const y = topHeight + index * rowHeight;
    context.fillStyle = index % 2 === 0 ? "#122025dd" : "#0d171bdd";
    context.fillRect(54, y, width - 108, 70);
    context.fillStyle = "#c6ff00";
    context.fillRect(54, y, 3, 70);

    context.textAlign = "left";
    context.fillStyle = "#a9b8b7";
    context.font = fitCanvasText(context, match.round.toUpperCase(), 135, 14, 10);
    context.fillText(match.round.toUpperCase(), 76, y + 39);

    drawPosterLogo(context, home, logoImages.get(home.id), 212, y + 3);
    context.fillStyle = "#f3f6f3";
    context.font = fitCanvasText(context, home.name, 220, 20, 12);
    context.fillText(home.name, 282, y + 39);

    context.textAlign = "center";
    context.fillStyle = "#c6ff00";
    context.font = '700 23px "Barlow Condensed", sans-serif';
    const score = match.bye
      ? match.phase === "groups" ? "DESCANSO" : "BYE"
      : match.homeScore !== "" && match.awayScore !== ""
        ? `${match.homeScore}  -  ${match.awayScore}`
        : "VS";
    context.fillText(score, 610, y + 40);

    if (away) {
      drawPosterLogo(context, away, logoImages.get(away.id), 720, y + 3);
      context.textAlign = "left";
      context.fillStyle = "#f3f6f3";
      context.font = fitCanvasText(context, away.name, 245, 20, 12);
      context.fillText(away.name, 790, y + 39);
    } else {
      context.textAlign = "left";
      context.fillStyle = "#a9b8b7";
      context.font = '600 15px "DM Sans", sans-serif';
      context.fillText(match.phase === "groups" ? "DESCANSA ESTA FECHA" : "AVANZA AUTOMÁTICAMENTE", 780, y + 39);
    }
  });

  const footerTop = height - footerHeight + 8;
  context.strokeStyle = "#ffffff20";
  context.beginPath();
  context.moveTo(58, footerTop);
  context.lineTo(width - 58, footerTop);
  context.stroke();
  context.textAlign = "left";
  context.fillStyle = "#a9b8b7";
  context.font = '500 14px "DM Sans", sans-serif';
  context.fillText("COMPITE · COMPARTE · HAZ HISTORIA", 62, footerTop + 40);
  context.textAlign = "right";
  context.fillStyle = "#c6ff00";
  context.font = '700 14px "DM Sans", sans-serif';
  context.fillText("TORNEOPLAY", width - 62, footerTop + 40);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("El navegador no pudo exportar la imagen."));
    }, "image/png");
  });
}

async function createFixtureImages(tournament) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const matchesPerPage = 10;
  const pageCount = Math.max(1, Math.ceil(tournament.matches.length / matchesPerPage));
  const logoImages = await loadPosterLogos(tournament.teams);
  const images = [];
  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const pageMatches = tournament.matches.slice(pageIndex * matchesPerPage, (pageIndex + 1) * matchesPerPage);
    const blob = await renderFixturePosterPage(tournament, pageMatches, pageIndex + 1, pageCount, logoImages);
    images.push(blob);
  }
  return images;
}

async function createMatchImage(tournament, match) {
  const teams = tournament.teams.filter((team) => team.id === match.homeId || team.id === match.awayId);
  const logoImages = await loadPosterLogos(teams);
  return renderFixturePosterPage(tournament, [match], 1, 1, logoImages, match.bye ? 0 : 1);
}

async function createStandingsImage(tournament, tables) {
  const width = 1080;
  const topHeight = 250;
  const rowHeight = 72;
  const tableHeights = tables.map(({ table }) => 104 + table.length * rowHeight);
  const height = topHeight + tableHeights.reduce((total, tableHeight) => total + tableHeight, 0) + 100;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No se pudo crear la imagen de la clasificación.");

  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#081015");
  background.addColorStop(0.55, "#111d20");
  background.addColorStop(1, "#0b1216");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#c6ff00";
  context.fillRect(0, 0, width, 10);
  context.strokeStyle = "#c6ff001b";
  context.lineWidth = 1;
  for (let x = -height; x < width; x += 95) {
    context.beginPath();
    context.moveTo(x, 10);
    context.lineTo(x + height * 0.6, height);
    context.stroke();
  }

  context.strokeStyle = "#c6ff00";
  context.lineWidth = 2;
  context.strokeRect(58, 52, 48, 48);
  context.fillStyle = "#c6ff00";
  context.font = 'italic 700 34px "Barlow Condensed", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("C", 82, 77);
  context.textAlign = "left";
  context.fillStyle = "#f3f6f3";
  context.font = '700 20px "DM Sans", sans-serif';
  context.fillText("TORNEOPLAY", 120, 71);
  context.fillStyle = "#a0b0ad";
  context.font = '700 13px "DM Sans", sans-serif';
  context.fillText("TABLA DE CLASIFICACIÓN", 120, 94);

  context.fillStyle = "#f3f6f3";
  context.font = fitCanvasText(context, tournament.name.toUpperCase(), width - 124, 54, 28);
  context.fillText(tournament.name.toUpperCase(), 62, 157);
  context.fillStyle = "#a9b8b7";
  context.font = '700 16px "DM Sans", sans-serif';
  context.fillText(getTournamentFormatLabel(tournament), 64, 194);

  const logoImages = await loadPosterLogos(tournament.teams);
  let tableTop = topHeight;
  tables.forEach(({ name, table }, tableIndex) => {
    context.fillStyle = "#c6ff00";
    context.fillRect(62, tableTop + 12, 28, 3);
    context.fillStyle = "#f3f6f3";
    context.font = '700 22px "Barlow Condensed", sans-serif';
    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillText(name.toUpperCase(), 101, tableTop + 20);

    const headerY = tableTop + 54;
    context.fillStyle = "#c6ff0018";
    context.fillRect(54, headerY, width - 108, 40);
    context.fillStyle = "#a9b8b7";
    context.font = '700 14px "DM Sans", sans-serif';
    context.textAlign = "left";
    context.fillText("EQUIPO", 210, headerY + 25);
    context.textAlign = "right";
    context.fillText("PJ", 755, headerY + 25);
    context.fillText("DG", 850, headerY + 25);
    context.fillText("GF", 930, headerY + 25);
    context.fillStyle = "#c6ff00";
    context.fillText("PTS", 1015, headerY + 25);

    table.forEach((entry, index) => {
      const rowY = headerY + 40 + index * rowHeight;
      context.fillStyle = index % 2 === 0 ? "#122025dd" : "#0d171bdd";
      context.fillRect(54, rowY, width - 108, rowHeight);
      context.fillStyle = "#c6ff00";
      context.fillRect(54, rowY, 3, rowHeight);
      context.fillStyle = index < 2 && tournament.format === "groups" ? "#c6ff00" : "#a9b8b7";
      context.font = '700 18px "DM Sans", sans-serif';
      context.textAlign = "left";
      context.textBaseline = "middle";
      context.fillText(String(index + 1).padStart(2, "0"), 80, rowY + rowHeight / 2);
      drawPosterLogo(context, entry.team, logoImages.get(entry.team.id), 130, rowY + 4);
      context.fillStyle = "#f3f6f3";
      context.font = fitCanvasText(context, entry.team.name, 480, 22, 14);
      context.textAlign = "left";
      context.fillText(entry.team.name, 210, rowY + rowHeight / 2);
      context.textAlign = "right";
      context.fillStyle = "#c3c8bd";
      context.font = '600 18px "DM Sans", sans-serif';
      context.fillText(String(entry.played), 755, rowY + rowHeight / 2);
      context.fillText(String(entry.goalsFor - entry.goalsAgainst), 850, rowY + rowHeight / 2);
      context.fillText(String(entry.goalsFor), 930, rowY + rowHeight / 2);
      context.fillStyle = "#c6ff00";
      context.font = '700 20px "DM Sans", sans-serif';
      context.fillText(String(entry.points), 1015, rowY + rowHeight / 2);
    });
    tableTop += tableHeights[tableIndex];
  });

  context.strokeStyle = "#ffffff20";
  context.beginPath();
  context.moveTo(58, height - 68);
  context.lineTo(width - 58, height - 68);
  context.stroke();
  context.fillStyle = "#a9b8b7";
  context.font = '500 14px "DM Sans", sans-serif';
  context.textAlign = "left";
  context.fillText("COMPITE · COMPARTE · HAZ HISTORIA", 62, height - 38);
  context.fillStyle = "#c6ff00";
  context.font = '700 14px "DM Sans", sans-serif';
  context.textAlign = "right";
  context.fillText("TORNEOPLAY", width - 62, height - 38);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("El navegador no pudo exportar la imagen."));
    }, "image/png");
  });
}

async function createChampionImage(tournament, winner) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const width = 1080;
  const height = 720;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No se pudo crear la imagen del campeón.");

  const background = context.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#081015");
  background.addColorStop(0.55, "#111d20");
  background.addColorStop(1, "#0b1216");
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#c6ff00";
  context.fillRect(0, 0, width, 10);
  context.strokeStyle = "#c6ff001b";
  context.lineWidth = 1;
  for (let x = -height; x < width; x += 95) {
    context.beginPath();
    context.moveTo(x, 10);
    context.lineTo(x + height * 0.6, height);
    context.stroke();
  }

  context.strokeStyle = "#c6ff00";
  context.lineWidth = 2;
  context.strokeRect(58, 52, 48, 48);
  context.fillStyle = "#c6ff00";
  context.font = 'italic 700 34px "Barlow Condensed", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("C", 82, 77);
  context.textAlign = "left";
  context.fillStyle = "#f3f6f3";
  context.font = '700 20px "DM Sans", sans-serif';
  context.fillText("TORNEOPLAY", 120, 71);
  context.fillStyle = "#a0b0ad";
  context.font = '700 13px "DM Sans", sans-serif';
  context.fillText("TORNEO FINALIZADO", 120, 94);

  context.textAlign = "center";
  context.fillStyle = "#a9b8b7";
  context.font = '700 16px "DM Sans", sans-serif';
  context.fillText(tournament.name.toUpperCase(), width / 2, 170);
  context.fillStyle = "#c6ff00";
  context.font = '700 48px "Barlow Condensed", sans-serif';
  context.fillText("CAMPEÓN", width / 2, 245);

  const logoImages = await loadPosterLogos([winner]);
  drawPosterLogo(context, winner, logoImages.get(winner.id), width / 2 - 90, 300, 180);
  context.fillStyle = "#f3f6f3";
  context.font = fitCanvasText(context, winner.name.toUpperCase(), width - 150, 58, 28);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(winner.name.toUpperCase(), width / 2, 540);

  context.strokeStyle = "#ffffff20";
  context.beginPath();
  context.moveTo(58, 630);
  context.lineTo(width - 58, 630);
  context.stroke();
  context.fillStyle = "#a9b8b7";
  context.font = '500 14px "DM Sans", sans-serif';
  context.textAlign = "left";
  context.fillText("COMPITE · COMPARTE · HAZ HISTORIA", 62, 672);
  context.fillStyle = "#c6ff00";
  context.font = '700 14px "DM Sans", sans-serif';
  context.textAlign = "right";
  context.fillText("TORNEOPLAY", width - 62, 672);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("El navegador no pudo exportar la imagen."));
    }, "image/png");
  });
}

function downloadImage(image, fileName) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(image);
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

function downloadFixtureImages(images, tournament) {
  const baseName = getSafeFileName(tournament.name);
  images.forEach((image, index) => {
    const fileName = images.length === 1
      ? `${baseName}-enfrentamientos.png`
      : `${baseName}-enfrentamientos-${String(index + 1).padStart(2, "0")}.png`;
    downloadImage(image, fileName);
  });
}

async function exportFixtureImages() {
  const tournament = state.tournament;
  if (!tournament) return;
  const button = document.querySelector("#export-fixtures");
  button.disabled = true;
  try {
    const images = await createFixtureImages(tournament);
    downloadFixtureImages(images, tournament);
    showToast(images.length === 1 ? "Imagen del torneo descargada." : `Se descargaron ${images.length} páginas del sorteo.`);
  } catch (error) {
    showToast(`No se pudo exportar la imagen: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function shareFixtures() {
  const tournament = state.tournament;
  if (!tournament) return;
  const button = document.querySelector("#share-fixtures");
  button.disabled = true;
  try {
    const images = await createFixtureImages(tournament);
    const baseName = getSafeFileName(tournament.name);
    const files = images.map((image, index) => new File([image], images.length === 1
      ? `${baseName}-enfrentamientos.png`
      : `${baseName}-enfrentamientos-${String(index + 1).padStart(2, "0")}.png`, { type: "image/png" }));
    const canShareFiles = typeof navigator.canShare === "function" && navigator.canShare({ files });
    if (typeof navigator.share === "function" && canShareFiles) {
      await navigator.share({ files });
      showToast("Imágenes del torneo compartidas.");
      return;
    }

    downloadFixtureImages(images, tournament);
    showToast(images.length === 1
      ? "Imagen del torneo descargada. Adjunta el archivo para compartirla."
      : `Se descargaron ${images.length} imágenes del torneo para compartir.`);
  } catch (error) {
    if (error.name !== "AbortError") showToast(`No se pudo compartir: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function shareStandings() {
  const tournament = state.tournament;
  if (!tournament) return;
  const tables = getStandingsTables(tournament);
  if (!tables.length) return;
  const button = elements.shareStandings;
  button.disabled = true;
  try {
    const image = await createStandingsImage(tournament, tables);
    const fileName = `${getSafeFileName(tournament.name)}-clasificacion.png`;
    const file = new File([image], fileName, { type: "image/png" });
    const canShareFile = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    if (typeof navigator.share === "function" && canShareFile) {
      await navigator.share({ files: [file] });
      showToast("Imagen de la clasificación compartida.");
      return;
    }

    downloadImage(image, fileName);
    showToast("Imagen de la clasificación descargada para compartir.");
  } catch (error) {
    if (error.name !== "AbortError") showToast(`No se pudo compartir la clasificación: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function shareChampion(tournament, winner, button) {
  if (tournament.phase !== "complete" || tournament.winnerId !== winner.id) return;
  button.disabled = true;
  try {
    const image = await createChampionImage(tournament, winner);
    const fileName = `${getSafeFileName(tournament.name)}-campeon-${getSafeFileName(winner.name)}.png`;
    const file = new File([image], fileName, { type: "image/png" });
    const canShareFile = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    if (typeof navigator.share === "function" && canShareFile) {
      await navigator.share({ files: [file] });
      showToast("Imagen del campeón compartida.");
      return;
    }

    downloadImage(image, fileName);
    showToast("Imagen del campeón descargada para compartir.");
  } catch (error) {
    if (error.name !== "AbortError") showToast(`No se pudo compartir al campeón: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function getMatchShareData(tournament, match) {
  const home = tournament.teams.find((team) => team.id === match.homeId);
  if (!home) throw new Error("No se encontró el equipo local.");
  const away = tournament.teams.find((team) => team.id === match.awayId);
  const isRest = match.bye && match.phase === "groups";
  const matchName = away ? `${home.name} vs ${away.name}` : isRest ? `${home.name} · descansa` : `${home.name} · clasificación`;
  const isFinished = match.bye || (match.homeScore !== "" && match.awayScore !== "");
  return {
    text: `${tournament.name}\n${matchName}\n${isFinished ? "FINALIZADO" : "PENDIENTE"}`,
    fileName: `${getSafeFileName(matchName)}.png`,
  };
}

async function shareMatch(match, button) {
  const tournament = state.tournament;
  if (!tournament) return;
  button.disabled = true;
  try {
    const share = getMatchShareData(tournament, match);
    const image = await createMatchImage(tournament, match);
    const file = new File([image], share.fileName, { type: "image/png" });
    const shareData = { text: share.text, files: [file] };
    const canShareFile = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
    if (typeof navigator.share === "function") {
      await navigator.share(canShareFile ? shareData : { text: share.text });
      if (canShareFile) {
        showToast("Partido e imagen compartidos.");
      } else {
        downloadImage(image, share.fileName);
        showToast("Resumen compartido; la imagen se descargó para adjuntarla.");
      }
      return;
    }

    downloadImage(image, share.fileName);
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(share.text);
        showToast("Imagen descargada y resumen copiado para compartir el partido.");
      } catch (error) {
        showToast("Imagen descargada. Adjunta el archivo para compartir el partido.");
      }
    } else {
      showToast("Imagen descargada. Adjunta el archivo para compartir el partido.");
    }
  } catch (error) {
    if (error.name !== "AbortError") showToast(`No se pudo compartir el partido: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

async function readLogo(file) {
  if (!file) return "";
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
    throw new Error("Usa una imagen PNG, JPG, WEBP o GIF.");
  }
  const { uploadLogo } = await firebaseServicePromise;
  return uploadLogo(file);
}

elements.teamForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = elements.teamName.value.trim();
  if (!name) {
    elements.teamName.focus();
    showToast("Escribe el nombre del equipo.");
    return;
  }
  if (state.teams.some((team) => team.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    showToast("Ya existe un equipo con ese nombre.");
    return;
  }
  try {
    const logo = await readLogo(elements.teamLogo.files[0]);
    if (state.tournament?.id) {
      state.pendingTournamentId = state.tournament.id;
      state.pendingTournamentOwnerUid = state.tournament.ownerUid;
    }
    state.teams.push({ id: createId(), name, logo });
    if (state.tournament) state.tournament = null;
    elements.teamName.value = "";
    elements.teamLogo.value = "";
    elements.uploadLabel.textContent = "Subir logo del equipo";
    renderTeams();
    persistState();
    elements.teamName.focus();
  } catch (error) {
    showToast(error.message);
  }
});

elements.teamLogo.addEventListener("change", () => {
  elements.uploadLabel.textContent = elements.teamLogo.files[0]?.name || "Subir logo del equipo";
});

document.querySelectorAll('input[name="format"]').forEach((input) => {
  input.addEventListener("change", () => {
    document.querySelectorAll(".format-option").forEach((option) => option.classList.toggle("selected", option.contains(input) && input.checked));
    elements.groupsSetting.classList.toggle("hidden", selectedFormat() !== "groups");
    elements.leagueFinalSetting.classList.toggle("hidden", selectedFormat() !== "league");
    updateMatchCountSetting();
  });
});

elements.matchCountInput.addEventListener("input", () => {
  elements.matchCountInput.dataset.userEdited = "true";
  updateMatchCountSetting();
});

elements.datePickerButton.addEventListener("click", () => {
  if (typeof elements.tournamentDate.showPicker === "function") {
    elements.tournamentDate.showPicker();
  } else {
    elements.tournamentDate.focus();
    elements.tournamentDate.click();
  }
});

elements.createButton.addEventListener("click", buildTournament);
elements.editTournament.addEventListener("click", () => {
  const tournament = state.tournament;
  document.querySelector("#tournament-name").value = tournament?.name || "";
  elements.tournamentDate.value = tournament?.date || getCurrentDateValue();
  const formatInput = document.querySelector(`input[name="format"][value="${tournament?.format || "groups"}"]`);
  formatInput.checked = true;
  formatInput.dispatchEvent(new Event("change", { bubbles: true }));
  elements.leagueFinalToggle.checked = Boolean(tournament?.leagueFinalEnabled);
  if (tournament?.format === "league" && tournament.matchCount) {
    elements.matchCountInput.value = String(tournament.matchCount);
  }
  updateMatchCountSetting();
  elements.dashboard.classList.add("hidden");
  elements.setup.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
});
document.querySelector("#export-fixtures").addEventListener("click", exportFixtureImages);
document.querySelector("#share-fixtures").addEventListener("click", shareFixtures);
elements.shareStandings.addEventListener("click", shareStandings);

async function initializeBuilder() {
  const parameters = new URLSearchParams(window.location.search);
  const tournamentId = parameters.get("id");
  const isNewTournament = parameters.get("nuevo") === "1";
  const cachedTournament = tournamentId ? getCachedTournament(tournamentId) : null;
  if (tournamentId) {
    document.querySelector(".hero").classList.add("hidden");
    elements.setup.classList.add("hidden");
    elements.dashboard.classList.add("hidden");
    elements.tournamentLoading.classList.remove("hidden");
  }
  if (cachedTournament) {
    state.tournament = cachedTournament;
    state.teams = cachedTournament.teams;
    state.canEdit = false;
    elements.tournamentDate.value = cachedTournament.date || getCurrentDateValue();
    elements.tournamentLoading.classList.add("hidden");
    elements.dashboard.classList.remove("hidden");
    renderDashboard();
    document.documentElement.classList.remove("loading-tournament");
  }

  try {
    const firebaseService = await firebaseServicePromise;
    await firebaseService.ensureAnonymousSession();
    state.backendReady = true;

    if (tournamentId) {
      const record = await firebaseService.getTournament(tournamentId);
      if (record) {
        state.tournament = record.tournament;
        state.teams = record.tournament.teams;
        state.canEdit = record.canEdit;
      } else if (cachedTournament) {
        state.canEdit = false;
        showToast("El torneo ya no está en Firestore; se muestran los datos guardados en este dispositivo.");
      } else {
        elements.tournamentLoading.textContent = "No se encontró ese torneo en Firestore.";
        elements.tournamentLoading.classList.add("error");
      }
    } else if (!isNewTournament) {
      loadState();
      state.canEdit = true;
      if (state.tournament?.id) {
        const record = await firebaseService.getTournament(state.tournament.id);
        if (record) {
          state.tournament = record.tournament;
          state.teams = record.tournament.teams;
          state.canEdit = record.canEdit;
        } else {
          delete state.tournament.id;
          delete state.tournament.ownerUid;
        }
      }
    }

    elements.tournamentDate.value = state.tournament?.date || getCurrentDateValue();
    renderTeams();
    if (state.tournament) {
      elements.tournamentLoading.classList.add("hidden");
      document.querySelector("#tournament-name").value = state.tournament.name;
      elements.setup.classList.add("hidden");
      elements.dashboard.classList.remove("hidden");
      renderDashboard();
      document.documentElement.classList.remove("loading-tournament");
    } else if (!tournamentId) {
      elements.setup.classList.remove("hidden");
      elements.dashboard.classList.add("hidden");
    }
  } catch (error) {
    state.backendReady = false;
    if (tournamentId) {
      if (state.tournament) {
        state.canEdit = false;
        renderDashboard();
        showToast(`No se pudo actualizar; se muestran los datos guardados: ${error.message}`);
      } else {
        elements.tournamentLoading.textContent = `No se pudo cargar el torneo: ${error.message}`;
        elements.tournamentLoading.classList.add("error");
        elements.tournamentLoading.classList.remove("hidden");
      }
    } else {
      renderTeams();
      showToast(`No se pudo conectar con Firebase: ${error.message}`);
    }
  }
}

initializeBuilder();
