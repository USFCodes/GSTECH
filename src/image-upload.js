'use strict';

const multer = require('multer');
const sharp = require('sharp');

const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 MB max upload before compression
const MAX_OUTPUT_BYTES = 100 * 1024; // Strict 100 KB limit before sending to Cloudflare R2
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const storage = multer.memoryStorage();

const uploader = multer({
  storage,
  limits: {
    fileSize: MAX_INPUT_BYTES,
    files: 1,
    fields: 30,
    fieldSize: 64 * 1024,
  },
  fileFilter(req, file, cb) {
    if (!file || !ALLOWED_MIMES.has(file.mimetype)) {
      const err = new Error('INVALID_IMAGE_TYPE');
      err.statusCode = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

function uploadSingleImage(fieldName = 'foto') {
  return (req, res, next) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }
    uploader.single(fieldName)(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          ok: false,
          error: 'A imagem enviada é demasiado grande (máximo 10 MB antes da compressão).',
        });
      }
      if (err.message === 'INVALID_IMAGE_TYPE') {
        return res.status(400).json({
          ok: false,
          error: 'Envie apenas ficheiros de imagem válidos (JPG, PNG ou WEBP).',
        });
      }
      return res.status(400).json({
        ok: false,
        error: 'Não foi possível processar o ficheiro enviado.',
      });
    });
  };
}

function hasValidImageMagicBytes(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';
  return isJpeg || isPng || isWebp;
}

/**
 * Compresses an uploaded image strictly to <= 100 KB (WebP) using sharp.
 * Throws if input is invalid/corrupted or cannot fit within 100 KB.
 */
async function compressImageToMax100KB(inputBuffer, maxBytes = MAX_OUTPUT_BYTES) {
  if (!hasValidImageMagicBytes(inputBuffer)) {
    const err = new Error('Formato de imagem inválido ou corrompido.');
    err.statusCode = 400;
    throw err;
  }

  const targetMax = Math.min(Number(maxBytes) || MAX_OUTPUT_BYTES, MAX_OUTPUT_BYTES);
  const widths = [1024, 800, 640, 512, 400, 320, 240, 180];
  const qualities = [82, 72, 62, 52, 42, 34, 26, 20];

  try {
    // Strip metadata and honor EXIF orientation automatically
    for (const width of widths) {
      for (const quality of qualities) {
        const out = await sharp(inputBuffer, { failOn: 'error', limitInputPixels: 40_000_000 })
          .rotate()
          .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
          .webp({ quality, effort: 4 })
          .toBuffer();

        if (out.length <= targetMax) {
          return {
            buffer: out,
            mime: 'image/webp',
            ext: '.webp',
            bytes: out.length,
          };
        }
      }
    }

    // Final aggressive fallback for extremely noisy images
    const fallback = await sharp(inputBuffer, { failOn: 'error', limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 160, height: 160, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 16, effort: 6 })
      .toBuffer();

    if (fallback.length <= targetMax) {
      return {
        buffer: fallback,
        mime: 'image/webp',
        ext: '.webp',
        bytes: fallback.length,
      };
    }
  } catch (err) {
    if (err && err.statusCode === 400) throw err;
    const parseErr = new Error('Não foi possível ler ou comprimir esta imagem.');
    parseErr.statusCode = 400;
    throw parseErr;
  }

  const sizeErr = new Error('Não foi possível reduzir esta imagem para até 100 KB.');
  sizeErr.statusCode = 422;
  throw sizeErr;
}

module.exports = {
  MAX_INPUT_BYTES,
  MAX_OUTPUT_BYTES,
  uploadSingleImage,
  hasValidImageMagicBytes,
  compressImageToMax100KB,
};
