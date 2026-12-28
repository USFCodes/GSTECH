// Módulo Firebase Web Modular SDK (ESM puro via gstatic CDN) + validação de ligação e erros estruturados

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

export const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let cachedPromise = null;
let cachedInstances = null;

export async function getFirebase() {
  if (cachedInstances) return cachedInstances;
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    const res = await fetch('/firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error('Não foi possível carregar a configuração da base de dados.');
    }
    const config = await res.json();
    const app = getApps().length ? getApp() : initializeApp(config);
    const auth = getAuth(app);
    // CRITICAL: Always pass firestoreDatabaseId explicitly.
    // Force HTTPS long-polling so proxied/iframe networks don't fail WebChannel with [code=unavailable].
    let db;
    try {
      db = initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          useFetchStreams: false,
          ignoreUndefinedProperties: true,
        },
        config.firestoreDatabaseId
      );
    } catch {
      db = getFirestore(app, config.firestoreDatabaseId);
    }
    const googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    cachedInstances = { app, auth, db, config, googleProvider };

    if (typeof window !== 'undefined' && navigator.onLine !== false) {
      testConnection(db);
    }
    return cachedInstances;
  })();

  return cachedPromise;
}

async function testConnection(db) {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code = error && error.code ? String(error.code) : '';
    const msg = error instanceof Error ? error.message : String(error);
    if (code === 'permission-denied') {
      // Expected because default-deny rules block /test/connection — confirms backend is reachable.
      return;
    }
    if (code === 'unavailable' || msg.includes('the client is offline')) {
      console.warn('Firestore temporariamente indisponível — o site mantém os dados locais até restabelecer ligação.');
    }
  }
}

export async function handleFirestoreError(error, operationType, path) {
  const auth = cachedInstances ? cachedInstances.auth : null;
  const user = auth ? auth.currentUser : null;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user ? user.uid : null,
      email: user ? user.email : null,
      emailVerified: user ? user.emailVerified : null,
      isAnonymous: user ? user.isAnonymous : null,
      tenantId: user ? user.tenantId : null,
      providerInfo: user && Array.isArray(user.providerData)
        ? user.providerData.map((p) => ({ providerId: p.providerId, email: p.email }))
        : [],
    },
    operationType,
    path: path || null,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function slugId(prefix, text) {
  const base = String(text || 'item')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${base || 'reg'}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
}

export async function signInOwnerWithGoogle() {
  const { auth, googleProvider } = await getFirebase();
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase() {
  const { auth } = await getFirebase();
  return signOut(auth);
}

export async function getIdToken() {
  const { auth } = await getFirebase();
  if (!auth.currentUser) return null;
  return auth.currentUser.getIdToken();
}

export async function subscribeAuth(callback) {
  const { auth } = await getFirebase();
  return onAuthStateChanged(auth, callback);
}

export async function fetchPublishedServices(maxItems = 50) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const path = 'services';
  try {
    const { db } = await getFirebase();
    const q = query(collection(db, path), where('status', '==', 'Publicado'), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true }));
  } catch {
    return null;
  }
}

export async function fetchPublishedGallery(maxItems = 80) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const path = 'gallery';
  try {
    const { db } = await getFirebase();
    const q = query(collection(db, path), where('status', '==', 'Publicado'), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.publishDate || b.year || '').localeCompare(String(a.publishDate || a.year || '')));
  } catch {
    return null;
  }
}

export async function fetchPublicCompanySettings() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  try {
    const { db } = await getFirebase();
    const snap = await getDoc(doc(db, 'settings', 'company'));
    return snap.exists() ? snap.data() : null;
  } catch {
    return null;
  }
}

export async function submitPublicNotification(payload) {
  const { db } = await getFirebase();
  const id = slugId(payload.type === 'newsletter' ? 'news' : 'msg', payload.reference || payload.senderEmail || 'site');
  const docData = {
    type: payload.type === 'newsletter' ? 'newsletter' : 'contact',
    title: String(payload.title || 'Nova mensagem do site').slice(0, 180),
    senderName: String(payload.senderName || '').slice(0, 120),
    senderEmail: String(payload.senderEmail || '').slice(0, 160),
    senderPhone: String(payload.senderPhone || '').slice(0, 40),
    company: String(payload.company || '').slice(0, 120),
    service: String(payload.service || '').slice(0, 120),
    message: String(payload.message || '').slice(0, 2500),
    reference: String(payload.reference || '').slice(0, 40),
    status: 'new',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'notifications', id), docData);
    return id;
  } catch (err) {
    await handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
}

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
};
