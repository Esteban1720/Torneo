import { cacheTournament, cacheTournamentList, getCachedTournamentList } from "./tournament-cache.js";

const firebaseServicePromise = import("./firebase-service.js");
const searchInput = document.querySelector("#tournament-search");
const tournamentList = document.querySelector("#tournament-list");
const listStatus = document.querySelector("#list-status");
const tournamentCount = document.querySelector("#tournament-count");
const loadMoreButton = document.querySelector("#load-more-tournaments");
let tournaments = getCachedTournamentList();
let loadError = "";
let refreshError = "";
let nextCursor = null;
let hasMore = false;
let loadingMore = false;

function formatDate(date) {
  if (!date) return "";
  const value = typeof date.toDate === "function" ? date.toDate() : new Date(date);
  if (Number.isNaN(value.getTime())) return "";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(value);
}

function dateMillis(value) {
  if (!value) return 0;
  const date = typeof value.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? 0 : date.getTime();
}

function formatName(format) {
  if (format === "groups") return "FASE DE GRUPOS";
  if (format === "league") return "TIPO LIGA";
  if (format === "knockout") return "ELIMINATORIA";
  return "TORNEO FC";
}

function renderTournaments() {
  const search = searchInput.value.trim().toLocaleLowerCase();
  const filtered = tournaments.filter((tournament) => tournament.name.toLocaleLowerCase().includes(search));
  tournamentList.replaceChildren();
  tournamentCount.textContent = String(filtered.length);

  if (!filtered.length) {
    listStatus.textContent = loadError
      ? loadError
      : tournaments.length && hasMore
        ? "No hay coincidencias entre los torneos cargados. Carga más para seguir buscando."
        : tournaments.length
          ? "No encontramos torneos con ese nombre."
          : "Todavía no hay torneos. Crea el primero.";
    listStatus.classList.remove("hidden", "error");
    if (loadError || refreshError) {
      listStatus.textContent = loadError || refreshError;
      listStatus.classList.add("error");
    }
    loadMoreButton.classList.toggle("hidden", !hasMore && !loadingMore);
    loadMoreButton.disabled = loadingMore;
    loadMoreButton.textContent = loadingMore ? "CARGANDO…" : "CARGAR MÁS TORNEOS";
    return;
  }

  if (loadingMore) {
    listStatus.textContent = "Cargando más torneos…";
    listStatus.classList.remove("hidden", "error");
  } else if (refreshError) {
    listStatus.textContent = refreshError;
    listStatus.classList.remove("hidden");
    listStatus.classList.add("error");
  } else {
    listStatus.classList.add("hidden");
  }
  filtered.forEach((tournament) => {
    const card = document.createElement("a");
    card.className = "home-tournament-card";
    card.href = `torneo.html?id=${encodeURIComponent(tournament.id)}`;
    card.addEventListener("click", () => cacheTournament(tournament));

    const title = document.createElement("h3");
    title.textContent = tournament.name;
    const format = document.createElement("span");
    format.className = "home-tournament-format";
    format.textContent = formatName(tournament.format);
    const date = document.createElement("span");
    date.className = "home-tournament-date";
    date.textContent = formatDate(tournament.createdAt) || formatDate(tournament.date) || "Fecha por confirmar";
    const arrow = document.createElement("span");
    arrow.className = "home-tournament-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";

    const details = document.createElement("div");
    details.className = "home-tournament-details";
    details.append(format, date);
    card.append(title, details, arrow);
    tournamentList.append(card);
  });
  loadMoreButton.classList.toggle("hidden", !hasMore && !loadingMore);
  loadMoreButton.disabled = loadingMore;
  loadMoreButton.textContent = loadingMore ? "CARGANDO…" : "CARGAR MÁS TORNEOS";
}

async function initializeHome() {
  if (!tournaments.length) {
    listStatus.textContent = "Cargando torneos…";
    listStatus.classList.remove("hidden", "error");
  } else {
    renderTournaments();
  }

  try {
    const firebaseService = await firebaseServicePromise;
    const page = await firebaseService.listTournamentsPage();
    const merged = new Map(tournaments.map((tournament) => [tournament.id, tournament]));
    page.tournaments.forEach((tournament) => merged.set(tournament.id, tournament));
    tournaments = Array.from(merged.values()).sort((left, right) => dateMillis(right.createdAt) - dateMillis(left.createdAt));
    nextCursor = page.nextCursor;
    hasMore = page.hasMore;
    cacheTournamentList(tournaments);
    loadError = "";
    refreshError = "";
    renderTournaments();
  } catch (error) {
    const detail = error.code === "permission-denied"
      ? "Firebase denegó la lectura. Revisa las reglas de Firestore para la colección torneos."
      : error.message;
    const message = `No se pudieron actualizar los torneos: ${detail}`;
    if (tournaments.length) refreshError = `${message} Se muestran los datos guardados.`;
    else loadError = message;
    renderTournaments();
  }
}

async function loadMoreTournaments() {
  if (loadingMore || !hasMore) return;
  loadingMore = true;
  renderTournaments();
  try {
    const firebaseService = await firebaseServicePromise;
    const page = await firebaseService.listTournamentsPage(nextCursor);
    const merged = new Map(tournaments.map((tournament) => [tournament.id, tournament]));
    page.tournaments.forEach((tournament) => merged.set(tournament.id, tournament));
    tournaments = Array.from(merged.values()).sort((left, right) => dateMillis(right.createdAt) - dateMillis(left.createdAt));
    nextCursor = page.nextCursor;
    hasMore = page.hasMore;
    cacheTournamentList(tournaments);
    refreshError = "";
  } catch (error) {
    refreshError = `No se pudieron cargar más torneos: ${error.message}`;
  } finally {
    loadingMore = false;
    renderTournaments();
  }
}

searchInput.addEventListener("input", renderTournaments);
loadMoreButton.addEventListener("click", loadMoreTournaments);
initializeHome();
