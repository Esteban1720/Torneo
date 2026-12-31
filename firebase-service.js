import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { cacheTournament } from "./tournament-cache.js";

const firebaseApp = initializeApp({
  apiKey: "AIzaSyBLoGeXYYtU9Ec2h6PLjG7RJhcHzuGp1FY",
  authDomain: "torneoplay-f121f.firebaseapp.com",
  projectId: "torneoplay-f121f",
  storageBucket: "torneoplay-f121f.firebasestorage.app",
  messagingSenderId: "389406048256",
  appId: "1:389406048256:web:4123543390d52607ef98e5",
  measurementId: "G-ZJ95BBVNR2",
});

const auth = getAuth(firebaseApp);
const firestore = getFirestore(firebaseApp);
const tournamentCollection = "torneos";
const tournamentsPerPage = 25;
const cloudinaryCloudName = "df963uwem";
const cloudinaryUploadPreset = "TorneoPlay";
const formatToDatabase = { groups: "grupos", league: "liga", knockout: "eliminatoria" };
const phaseToDatabase = { groups: "grupos", league: "liga", knockout: "eliminatoria", complete: "finalizado" };
const formatFromDatabase = Object.fromEntries(Object.entries(formatToDatabase).map(([key, value]) => [value, key]));
const phaseFromDatabase = Object.fromEntries(Object.entries(phaseToDatabase).map(([key, value]) => [value, key]));

export async function ensureAnonymousSession() {
  if (auth.currentUser) return auth.currentUser;
  const credentials = await signInAnonymously(auth);
  return credentials.user;
}

function decodeEnum(value, dictionary, fieldName) {
  const decoded = dictionary[value];
  if (!decoded) throw new Error(`El campo ${fieldName} del torneo tiene un valor desconocido.`);
  return decoded;
}

function normalizeTournament(data, id) {
  if (!("nombre" in data)) return { ...data, id };
  return {
    id,
    name: data.nombre,
    date: data.fecha,
    format: decodeEnum(data.formato, formatFromDatabase, "formato"),
    matchCount: data.cantidadPartidos,
    leagueFinalEnabled: data.finalLigaHabilitada,
    teams: (data.equipos || []).map((team) => ({
      id: team.idEquipo,
      name: team.nombre,
      logo: team.escudo || "",
    })),
    groups: (data.grupos || []).map((group) => ({
      name: group.nombre,
      teamIds: group.idsEquipos,
    })),
    matches: (data.partidos || []).map((match) => ({
      id: match.idPartido,
      homeId: match.idLocal,
      awayId: match.idVisitante,
      homeScore: match.golesLocal,
      awayScore: match.golesVisitante,
      round: match.jornada,
      ...(match.idGanador ? { winnerId: match.idGanador } : {}),
      ...(match.descanso ? { bye: true } : {}),
      ...(match.fase ? { phase: decodeEnum(match.fase, phaseFromDatabase, "fase") } : {}),
    })),
    phase: decodeEnum(data.fase, phaseFromDatabase, "fase"),
    ...(data.idGanador ? { winnerId: data.idGanador } : {}),
    ownerUid: data.uidPropietario,
    createdAt: data.creadoEn,
    updatedAt: data.actualizadoEn,
  };
}

function serializeTournament(tournament, ownerUid, includeCreationDate = false) {
  if (!Array.isArray(tournament.teams) || !Array.isArray(tournament.groups) || !Array.isArray(tournament.matches)) {
    throw new Error("El torneo no tiene equipos, grupos o partidos válidos para guardar.");
  }
  const data = {
    nombre: tournament.name,
    nombreNormalizado: tournament.name.trim().toLocaleLowerCase(),
    fecha: tournament.date,
    formato: decodeEnum(tournament.format, formatToDatabase, "formato"),
    cantidadPartidos: tournament.matchCount ?? null,
    finalLigaHabilitada: Boolean(tournament.leagueFinalEnabled),
    equipos: tournament.teams.map((team) => ({
      idEquipo: team.id,
      nombre: team.name,
      escudo: team.logo || "",
    })),
    grupos: tournament.groups.map((group) => ({
      nombre: group.name,
      idsEquipos: group.teamIds,
    })),
    partidos: tournament.matches.map((match) => ({
      idPartido: match.id,
      idLocal: match.homeId,
      idVisitante: match.awayId,
      golesLocal: match.homeScore,
      golesVisitante: match.awayScore,
      jornada: match.round,
      ...(match.winnerId ? { idGanador: match.winnerId } : {}),
      ...(match.bye ? { descanso: true } : {}),
      ...(match.phase ? { fase: decodeEnum(match.phase, phaseToDatabase, "fase") } : {}),
    })),
    fase: decodeEnum(tournament.phase, phaseToDatabase, "fase"),
    ...(tournament.winnerId ? { idGanador: tournament.winnerId } : {}),
    uidPropietario: ownerUid,
    actualizadoEn: serverTimestamp(),
  };
  if (includeCreationDate) data.creadoEn = serverTimestamp();
  return data;
}

function createTournamentDocumentId(name) {
  const slug = name.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase()
    .slice(0, 80)
    .replace(/-$/g, "") || "torneo";
  const suffix = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().slice(0, 8)
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return `${slug}-${suffix}`;
}

async function getTournamentPage(source, field, cursor) {
  const pageQuery = cursor
    ? query(source, orderBy(field, "desc"), startAfter(cursor), limit(tournamentsPerPage))
    : query(source, orderBy(field, "desc"), limit(tournamentsPerPage));
  return getDocs(pageQuery);
}

export async function listTournamentsPage(cursor = {}) {
  await ensureAnonymousSession();
  const source = collection(firestore, tournamentCollection);
  const [legacySnapshot, spanishSnapshot] = await Promise.all([
    getTournamentPage(source, "createdAt", cursor.legacy),
    getTournamentPage(source, "creadoEn", cursor.spanish),
  ]);
  const entries = [
    ...legacySnapshot.docs.map((document) => ({
      source: "legacy",
      document,
      tournament: normalizeTournament(document.data(), document.id),
    })),
    ...spanishSnapshot.docs.map((document) => ({
      source: "spanish",
      document,
      tournament: normalizeTournament(document.data(), document.id),
    })),
  ].filter(({ tournament }) => typeof tournament.name === "string" && tournament.name.trim());
  entries.sort((left, right) => {
    const leftDate = left.tournament.createdAt?.toMillis?.() || Date.parse(left.tournament.createdAt) || 0;
    const rightDate = right.tournament.createdAt?.toMillis?.() || Date.parse(right.tournament.createdAt) || 0;
    return rightDate - leftDate;
  });
  const page = entries.slice(0, tournamentsPerPage);
  const nextCursor = { legacy: cursor.legacy || null, spanish: cursor.spanish || null };
  page.forEach((entry) => { nextCursor[entry.source] = entry.document; });
  return {
    tournaments: page.map((entry) => entry.tournament),
    nextCursor,
    hasMore: entries.length > tournamentsPerPage
      || legacySnapshot.docs.length === tournamentsPerPage
      || spanishSnapshot.docs.length === tournamentsPerPage,
  };
}

export async function getTournament(tournamentId) {
  const user = await ensureAnonymousSession();
  const snapshot = await getDoc(doc(firestore, tournamentCollection, tournamentId));
  if (!snapshot.exists()) return null;
  const tournament = normalizeTournament(snapshot.data(), snapshot.id);
  if (typeof tournament.name !== "string" || !Array.isArray(tournament.teams) || !Array.isArray(tournament.matches)) {
    throw new Error("El torneo guardado no tiene un formato válido.");
  }
  cacheTournament(tournament);
  return { tournament, canEdit: tournament.ownerUid === user.uid };
}

export async function saveTournament(tournament) {
  const user = await ensureAnonymousSession();
  const { id, createdAt, ...data } = tournament;
  const legacyDocumentData = {
    ...data,
    nameLower: tournament.name.trim().toLocaleLowerCase(),
    ownerUid: user.uid,
    updatedAt: serverTimestamp(),
  };

  if (id) {
    const reference = doc(firestore, tournamentCollection, id);
    const current = await getDoc(reference);
    if (!current.exists()) throw new Error("El torneo ya no existe en Firestore.");
    const currentData = current.data();
    const ownerUid = currentData.uidPropietario || currentData.ownerUid;
    if (ownerUid !== user.uid) throw new Error("No tienes permiso para modificar este torneo.");
    await updateDoc(reference, "nombre" in currentData
      ? serializeTournament(tournament, user.uid)
      : legacyDocumentData);
    return { id, ownerUid: user.uid, createdAt };
  }

  const reference = doc(firestore, tournamentCollection, createTournamentDocumentId(tournament.name));
  await setDoc(reference, serializeTournament(tournament, user.uid, true));
  return { id: reference.id, ownerUid: user.uid, createdAt: new Date() };
}

export async function uploadLogo(file) {
  if (!cloudinaryUploadPreset) {
    throw new Error("Falta configurar el preset unsigned de Cloudinary para subir escudos.");
  }

  const body = new FormData();
  body.append("file", file);
  body.append("upload_preset", cloudinaryUploadPreset);
  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/image/upload`, {
    method: "POST",
    body,
  });
  const result = await response.json();
  if (!response.ok || typeof result.secure_url !== "string") {
    throw new Error(result.error?.message || "Cloudinary no pudo guardar el escudo.");
  }
  return result.secure_url;
}
