'use strict';

require('dotenv').config();

const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { validateContact, saveContact, saveNewsletter } = require('./src/store');
const {
  getFirebaseConfig,
  requireOwnerAuth,
  hashPassword,
  verifyPasswordHash,
} = require('./src/auth');
const { ensureSchema, isDatabaseConfigured, query } = require('./src/db');
const { registerPgAuthRoutes, getPgUserFromRequest, verifyRequestOrigin } = require('./src/auth-pg');
const { registerAdminRoutes } = require('./src/admin-routes');
const { registerServicosRoutes } = require('./src/servicos-routes');
const { isR2Configured, uploadImageBuffer } = require('./src/r2');
const { compressImageToMax100KB } = require('./src/image-upload');
const { getClientIp, auditActivityMiddleware } = require('./src/notificacoes');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');

// Ensure upload directory exists
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Security headers
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Accept authenticated PostgreSQL staff session OR Firebase Owner token for uploads
async function requireUploadAuth(req, res, next) {
  try {
    const pgUser = await getPgUserFromRequest(req);
    if (pgUser && pgUser.cargo && pgUser.cargo.nivel_acesso >= 40) {
      if (!verifyRequestOrigin(req)) {
        return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
      }
      req.pgUser = pgUser;
      return next();
    }
  } catch {
    // Fall through to Firebase owner check
  }
  return requireOwnerAuth(req, res, next);
}

// Larger body parser solely for authenticated image uploads (Cloudflare R2 with safe local fallback)
app.post('/api/uploads', express.json({ limit: '6mb' }), requireUploadAuth, async (req, res) => {
  const dataUrl = req.body && typeof req.body.dataUrl === 'string' ? req.body.dataUrl : '';
  const folder = req.body && typeof req.body.folder === 'string' ? req.body.folder : 'uploads';
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ ok: false, error: 'Envie apenas imagens JPG, PNG ou WEBP válidas.' });
  }

  const mime = match[1];
  const base64Body = match[2];
  let buffer;
  try {
    buffer = Buffer.from(base64Body, 'base64');
  } catch {
    return res.status(400).json({ ok: false, error: 'Não foi possível ler o ficheiro enviado.' });
  }

  if (buffer.length < 32 || buffer.length > 4 * 1024 * 1024) {
    return res.status(400).json({ ok: false, error: 'A imagem deve ter no máximo 4 MB.' });
  }

  // Validate real magic bytes to prevent disguised uploads
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  let ext = '';
  if (mime === 'image/jpeg' && isJpeg) ext = '.jpg';
  else if (mime === 'image/png' && isPng) ext = '.png';
  else if (mime === 'image/webp' && isWebp) ext = '.webp';
  else {
    return res.status(400).json({ ok: false, error: 'Formato de imagem inválido ou corrompido.' });
  }

  let compressed;
  try {
    compressed = await compressImageToMax100KB(buffer);
  } catch (imgErr) {
    return res.status(imgErr.statusCode || 400).json({
      ok: false,
      error: imgErr.message || 'Não foi possível comprimir a imagem para até 100 KB.',
    });
  }

  if (isR2Configured()) {
    try {
      const uploaded = await uploadImageBuffer({
        buffer: compressed.buffer,
        mime: compressed.mime,
        ext: compressed.ext,
        folder,
      });
      return res.status(201).json({
        ok: true,
        url: uploaded.url,
        key: uploaded.key,
        bytes: compressed.bytes,
        storage: 'r2',
      });
    } catch (err) {
      console.error('[r2] Upload failed:', err.message);
      return res.status(502).json({ ok: false, error: 'Não foi possível enviar a imagem para o Cloudflare R2.' });
    }
  }

  const safeName = `${crypto.randomUUID()}${compressed.ext}`;
  const targetPath = path.resolve(UPLOAD_DIR, safeName);
  if (!targetPath.startsWith(UPLOAD_DIR + path.sep)) {
    return res.status(400).json({ ok: false, error: 'Caminho de ficheiro inválido.' });
  }

  try {
    fs.writeFileSync(targetPath, compressed.buffer);
    return res.status(201).json({
      ok: true,
      url: `/uploads/${safeName}`,
      bytes: compressed.bytes,
      storage: 'local',
    });
  } catch {
    return res.status(500).json({ ok: false, error: 'Não foi possível guardar a imagem no servidor.' });
  }
});

// Compact JSON body parser for all other API routes
app.use(express.json({ limit: '32kb' }));

// Public Firebase Web Config (safe client keys only)
app.get('/firebase-applet-config.json', (req, res) => {
  const cfg = getFirebaseConfig();
  if (!cfg) {
    return res.status(503).json({ ok: false, error: 'Configuração da base de dados indisponível.' });
  }
  return res.json(cfg);
});

// API Routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'GSTech' });
});

app.use(auditActivityMiddleware);

registerPgAuthRoutes(app);
registerAdminRoutes(app);
registerServicosRoutes(app);

app.post('/api/staff/hash-password', requireOwnerAuth, (req, res) => {
  const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
  if (password.length < 4 || password.length > 128) {
    return res.status(400).json({
      ok: false,
      error: 'O código de acesso deve ter entre 4 e 128 caracteres.',
    });
  }
  const passwordHash = hashPassword(password);
  return res.status(200).json({ ok: true, passwordHash });
});

app.post('/api/staff/verify-password', requireOwnerAuth, (req, res) => {
  const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';
  const storedHash = req.body && typeof req.body.passwordHash === 'string' ? req.body.passwordHash : '';
  if (!password || !storedHash) {
    return res.status(400).json({ ok: false, error: 'Dados incompletos para verificação.' });
  }
  return res.status(200).json({ ok: true, match: verifyPasswordHash(password, storedHash) });
});

app.post('/api/contact', async (req, res) => {
  const result = validateContact(req.body);
  if (!result.valid) {
    return res.status(400).json({
      ok: false,
      error: 'Verifique os campos destacados antes de enviar.',
      errors: result.errors,
    });
  }

  const d = result.data;
  const senderIp = getClientIp(req);
  if (isDatabaseConfigured()) {
    try {
      await ensureSchema();
      const titulo = `Nova mensagem de ${d.name} (${d.service})`.slice(0, 180);
      const ins = await query(
        `INSERT INTO admin_notificacoes (
           tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
           empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado
         )
         VALUES ('contact', 'Contacto', $1, $2, $3, $4, $5, $6, $7, '', $8, 'POST', '/api/contact', 'new')
         RETURNING id`,
        [titulo, d.name, d.email, d.phone, d.company, d.service, d.message, senderIp]
      );
      const refCode = `GST-${1000 + Number(ins.rows[0].id)}`;
      await query('UPDATE admin_notificacoes SET referencia = $1 WHERE id = $2', [refCode, ins.rows[0].id]);
      return res.status(201).json({
        ok: true,
        reference: refCode,
        message: `Pedido recebido com sucesso. Referência: ${refCode}. A nossa equipa responderá em até 1 dia útil.`,
      });
    } catch (err) {
      console.error('[contact] DB insert failed:', err.message);
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível registar o pedido no momento. Tente novamente.',
      });
    }
  }

  const saved = saveContact(d);
  return res.status(201).json({
    ok: true,
    reference: saved.id,
    message: `Pedido recebido com sucesso. Referência: ${saved.id}. A nossa equipa responderá em até 1 dia útil.`,
  });
});

app.post('/api/newsletter', async (req, res) => {
  const rawEmail = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawEmail)) {
    return res.status(400).json({ ok: false, error: 'Informe um endereço de e-mail válido.' });
  }

  const senderIp = getClientIp(req);
  if (isDatabaseConfigured()) {
    try {
      await ensureSchema();
      const sub = await query(
        `INSERT INTO newsletter_inscritos (email, ip_origem)
         VALUES ($1, $2)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [rawEmail, senderIp]
      );
      if (sub.rows.length === 0) {
        return res.status(200).json({
          ok: true,
          duplicate: true,
          message: 'Este e-mail já está inscrito nas novidades da GSTech.',
        });
      }
      const refCode = `NEWS-${sub.rows[0].id}`;
      await query(
        `INSERT INTO admin_notificacoes (
           tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
           empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado
         )
         VALUES ('newsletter', 'Newsletter', $1, 'Newsletter', $2, '', '', 'Newsletter', $3, $4, $5, 'POST', '/api/newsletter', 'new')`,
        [
          `Nova inscrição na newsletter: ${rawEmail}`.slice(0, 180),
          rawEmail,
          `O endereço ${rawEmail} subscreveu as novidades da GSTech.`,
          refCode,
          senderIp,
        ]
      );
      return res.status(201).json({
        ok: true,
        duplicate: false,
        message: 'Inscrição confirmada. Obrigado por acompanhar a GSTech.',
      });
    } catch (err) {
      console.error('[newsletter] DB insert failed:', err.message);
      return res.status(500).json({
        ok: false,
        error: 'Não foi possível concluir a inscrição no momento. Tente novamente.',
      });
    }
  }

  const result = saveNewsletter(rawEmail);
  if (!result.ok) {
    return res.status(result.status || 400).json({ ok: false, error: result.error });
  }
  return res.status(result.duplicate ? 200 : 201).json(result);
});

// Redirects for legacy .html URLs
const legacyRedirects = {
  '/index.html': '/',
  '/about.html': '/sobre',
  '/services.html': '/servicos',
  '/single-service.html': '/servicos',
  '/project.html': '/projetos',
  '/project-details.html': '/projetos',
  '/pricing.html': '/planos',
  '/blog.html': '/galerias',
  '/single-post.html': '/galerias',
  '/blog': '/galerias',
  '/faq.html': '/faq',
  '/contact.html': '/contato',
  '/entrar': '/login',
  '/painel': '/dashboard',
};

Object.entries(legacyRedirects).forEach(([from, to]) => {
  app.get(from, (req, res) => res.redirect(301, to));
});

// Clean Page Routes
const pageRoutes = {
  '/': 'index.html',
  '/sobre': 'sobre.html',
  '/servicos': 'servicos.html',
  '/projetos': 'projetos.html',
  '/planos': 'planos.html',
  '/galerias': 'galerias.html',
  '/faq': 'faq.html',
  '/contato': 'contato.html',
  '/login': 'login.html',
  '/dashboard': 'dashboard.html',
};

Object.entries(pageRoutes).forEach(([route, file]) => {
  app.get(route, (req, res) => {
    if (route === '/login' || route === '/dashboard') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
    res.sendFile(path.join(PUBLIC_DIR, file));
  });
});

// Public Static Assets (CSS, JS, Images, Uploads)
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  dotfiles: 'ignore',
}));

// Error handler for malformed JSON / oversized payload
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Formato de dados inválido.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'O ficheiro enviado excede o tamanho permitido (máx. 4 MB).' });
  }
  return next(err);
});

// 404 Fallback
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'Rota não encontrada.' });
  }
  return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`GSTech server running at http://${HOST}:${PORT}`);
  if (isDatabaseConfigured()) {
    ensureSchema()
      .then(() => console.log('[db] PostgreSQL schema verified.'))
      .catch((err) => console.error('[db] Schema init failed:', err.message));
  }
});
