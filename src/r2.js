'use strict';

const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

let cachedClient = null;

function getR2Config() {
  const endpoint = String(process.env.R2_ENDPOINT || '').trim();
  const bucket = String(process.env.R2_BUCKET || '').trim();
  const publicUrl = String(process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();

  return { endpoint, bucket, publicUrl, accessKeyId, secretAccessKey };
}

function isR2Configured() {
  const cfg = getR2Config();
  return Boolean(cfg.endpoint && cfg.bucket && cfg.publicUrl && cfg.accessKeyId && cfg.secretAccessKey);
}

function getClient() {
  const cfg = getR2Config();
  if (!isR2Configured()) return null;
  if (cachedClient) return cachedClient;

  // Strip trailing bucket path from endpoint if the user pasted the full bucket S3 API URL
  let cleanEndpoint = cfg.endpoint.replace(/\/+$/, '');
  if (cleanEndpoint.endsWith(`/${cfg.bucket}`)) {
    cleanEndpoint = cleanEndpoint.slice(0, -(cfg.bucket.length + 1));
  }

  cachedClient = new S3Client({
    region: 'auto',
    endpoint: cleanEndpoint,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
    forcePathStyle: true,
  });

  return cachedClient;
}

function sanitizeFolder(folder) {
  const allowed = new Set(['uploads', 'avatars', 'testimonials', 'services', 'projects', 'gallery']);
  const clean = String(folder || 'uploads').trim().toLowerCase();
  return allowed.has(clean) ? clean : 'uploads';
}

function extractKeyFromPublicUrl(url) {
  const cfg = getR2Config();
  const s = String(url || '').trim();
  if (!cfg.publicUrl || !s) return null;
  const prefix = `${cfg.publicUrl}/`;
  if (!s.startsWith(prefix)) return null;
  const key = s.slice(prefix.length).split('?')[0].split('#')[0].trim();
  if (!key || key.includes('..') || key.startsWith('/')) return null;
  const firstSegment = key.split('/')[0];
  if (!new Set(['uploads', 'avatars', 'testimonials', 'services', 'projects', 'gallery']).has(firstSegment)) {
    return null;
  }
  return key;
}

async function uploadImageBuffer({ buffer, mime, ext, folder = 'uploads' }) {
  const cfg = getR2Config();
  const client = getClient();
  if (!client) {
    throw new Error('Armazenamento Cloudflare R2 não está totalmente configurado.');
  }

  const safeFolder = sanitizeFolder(folder);
  const safeExt = /^\.(jpg|png|webp)$/.test(ext) ? ext : '.jpg';
  const key = `${safeFolder}/${crypto.randomUUID()}${safeExt}`;

  await client.send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: buffer,
      ContentType: mime,
      CacheControl: 'public, max-age=31536000, immutable',
    })
  );

  return {
    key,
    url: `${cfg.publicUrl}/${key}`,
    storage: 'r2',
  };
}

async function deleteObjectByKey(key) {
  const cfg = getR2Config();
  const client = getClient();
  if (!client || typeof key !== 'string' || !key.trim()) return false;
  if (key.includes('..') || key.startsWith('/')) return false;

  await client.send(
    new DeleteObjectCommand({
      Bucket: cfg.bucket,
      Key: key.trim(),
    })
  );
  return true;
}

module.exports = {
  getR2Config,
  isR2Configured,
  uploadImageBuffer,
  deleteObjectByKey,
  extractKeyFromPublicUrl,
};
