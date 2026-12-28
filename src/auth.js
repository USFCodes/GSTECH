'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '..', 'firebase-applet-config.json');
const JWK_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_OWNER_EMAIL = (process.env.OWNER_EMAIL || 'usfcoded@gmail.com').trim().toLowerCase();

let cachedProjectId = null;
let cachedKeys = null;
let keysExpiresAt = 0;

function getFirebaseConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      projectId: parsed.projectId,
      appId: parsed.appId,
      apiKey: parsed.apiKey,
      authDomain: parsed.authDomain,
      firestoreDatabaseId: parsed.firestoreDatabaseId,
      storageBucket: parsed.storageBucket,
      messagingSenderId: parsed.messagingSenderId,
      oAuthClientId: parsed.oAuthClientId || '',
      recaptchaSiteKey: parsed.recaptchaSiteKey || '',
    };
  } catch {
    return null;
  }
}

function getProjectId() {
  if (cachedProjectId) return cachedProjectId;
  const cfg = getFirebaseConfig();
  cachedProjectId = cfg && cfg.projectId ? String(cfg.projectId) : '';
  return cachedProjectId;
}

function base64UrlToBuffer(input) {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGoogleJWKs() {
  const now = Date.now();
  if (cachedKeys && now < keysExpiresAt) {
    return cachedKeys;
  }

  const res = await fetch(JWK_URL, { method: 'GET' });
  if (!res.ok) {
    throw new Error('Failed to fetch token verification keys.');
  }

  const payload = await res.json();
  const map = new Map();
  if (payload && Array.isArray(payload.keys)) {
    for (const jwk of payload.keys) {
      if (jwk && jwk.kid) {
        map.set(jwk.kid, jwk);
      }
    }
  }

  const cacheHeader = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheHeader.match(/max-age=(\d+)/i);
  const ttlSeconds = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 21600) : 3600;
  cachedKeys = map;
  keysExpiresAt = now + ttlSeconds * 1000;
  return map;
}

async function verifyFirebaseIdToken(token) {
  if (typeof token !== 'string' || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = getProjectId();
  if (!projectId) return null;

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    return null;
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string') {
    return null;
  }

  const jwkMap = await fetchGoogleJWKs();
  const jwk = jwkMap.get(header.kid);
  if (!jwk) return null;

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signedData = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
  const signature = base64UrlToBuffer(parts[2]);

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signedData);
  verifier.end();
  if (!verifier.verify(publicKey, signature)) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (payload.iss !== expectedIssuer) return null;
  if (payload.aud !== projectId) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length === 0) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : '',
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === 'string' ? payload.name : '',
  };
}

function hashPassword(plainPassword) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(plainPassword, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyPasswordHash(plainPassword, storedHash) {
  if (typeof plainPassword !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;

  const saltHex = parts[1];
  const hashHex = parts[2];
  if (!/^[a-f0-9]+$/i.test(saltHex) || !/^[a-f0-9]+$/i.test(hashHex)) return false;

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const derived = crypto.scryptSync(plainPassword, salt, expected.length);

  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

async function requireOwnerAuth(req, res, next) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ ok: false, error: 'Sessão necessária. Inicie sessão com Google.' });
  }

  const token = authHeader.slice(7).trim();
  try {
    const user = await verifyFirebaseIdToken(token);
    if (!user || !user.emailVerified) {
      return res.status(401).json({ ok: false, error: 'Sessão inválida ou e-mail não verificado.' });
    }
    if (user.email !== DEFAULT_OWNER_EMAIL) {
      return res.status(403).json({ ok: false, error: 'Apenas o Controlador Geral pode executar esta ação.' });
    }
    req.authUser = user;
    return next();
  } catch {
    return res.status(503).json({ ok: false, error: 'Não foi possível validar a sessão neste momento.' });
  }
}

module.exports = {
  getFirebaseConfig,
  verifyFirebaseIdToken,
  requireOwnerAuth,
  hashPassword,
  verifyPasswordHash,
  DEFAULT_OWNER_EMAIL,
};
