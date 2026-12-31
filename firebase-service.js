import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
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

export async function ensureAnonymousSession() {
  if (auth.currentUser) return auth.currentUser;
  const credentials = await signInAnonymously(auth);
  return credentials.user;
}

export async function listTournamentsPage(cursor = null) {
  await ensureAnonymousSession();
  const source = collection(firestore, tournamentCollection);
  const pageQuery = cursor
    ? query(source, orderBy("createdAt", "desc"), startAfter(cursor), limit(tournamentsPerPage))
    : query(source, orderBy("createdAt", "desc"), limit(tournamentsPerPage));
  const snapshot = await getDocs(pageQuery);
  const tournaments = snapshot.docs
    .map((entry) => ({ ...entry.data(), id: entry.id }))
    .filter((tournament) => typeof tournament.name === "string" && tournament.name.trim());
  return {
    tournaments,
    nextCursor: snapshot.docs[snapshot.docs.length - 1] || null,
    hasMore: snapshot.docs.length === tournamentsPerPage,
  };
}

export async function getTournament(tournamentId) {
  const user = await ensureAnonymousSession();
  const snapshot = await getDoc(doc(firestore, tournamentCollection, tournamentId));
  if (!snapshot.exists()) return null;
  const tournament = { ...snapshot.data(), id: snapshot.id };
  if (typeof tournament.name !== "string" || !Array.isArray(tournament.teams) || !Array.isArray(tournament.matches)) {
    throw new Error("El torneo guardado no tiene un formato válido.");
  }
  cacheTournament(tournament);
  return { tournament, canEdit: tournament.ownerUid === user.uid };
}

export async function saveTournament(tournament) {
  const user = await ensureAnonymousSession();
  const { id, createdAt, ...data } = tournament;
  const documentData = {
    ...data,
    nameLower: tournament.name.trim().toLocaleLowerCase(),
    ownerUid: user.uid,
    updatedAt: serverTimestamp(),
  };

  if (id) {
    const reference = doc(firestore, tournamentCollection, id);
    const current = await getDoc(reference);
    if (!current.exists()) throw new Error("El torneo ya no existe en Firestore.");
    if (current.data().ownerUid !== user.uid) throw new Error("No tienes permiso para modificar este torneo.");
    await updateDoc(reference, documentData);
    return { id, ownerUid: user.uid, createdAt };
  }

  const reference = await addDoc(collection(firestore, tournamentCollection), {
    ...documentData,
    createdAt: serverTimestamp(),
  });
  return { id: reference.id, ownerUid: user.uid };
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
