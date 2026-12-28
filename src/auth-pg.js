'use strict';

const crypto = require('crypto');
const {
  isDatabaseConfigured,
  ensureSchema,
  query,
  withTransaction,
  checkDatabaseHealth,
} = require('./db');
const { hashPassword, verifyPasswordHash, DEFAULT_OWNER_EMAIL } = require('./auth');
const {
  isR2Configured,
  uploadImageBuffer,
  deleteObjectByKey,
  extractKeyFromPublicUrl,
} = require('./r2');
const { uploadSingleImage, compressImageToMax100KB } = require('./image-upload');

const SESSION_COOKIE_NAME = 'gstech_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutos
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// In-memory fallback prevents hardcoded signing secret in source code
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function signTokenHash(rawToken) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(String(rawToken)).digest('hex');
}

function parseCookies(cookieHeader) {
  const map = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return map;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

function extractSessionToken(req) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && bearer.split('.').length !== 3) {
      // Non-JWT opaque token issued by PostgreSQL sessions
      return bearer;
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || '';
}

function setSessionCookie(res, token) {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function verifyRequestOrigin(req) {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  // Require same-origin header when cookie-authenticated mutation arrives
  const origin = req.headers.origin;
  if (!origin) {
    return req.headers['x-requested-with'] === 'GSTech';
  }
  const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!expectedHost) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === expectedHost;
  } catch {
    return false;
  }
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function sanitizeText(value, maxLen = 120) {
  return String(value || '').trim().slice(0, maxLen);
}

function sanitizeDate(value) {
  const s = String(value || '').trim();
  if (!s) return null;
  if (!DATE_RE.test(s)) return null;
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return s;
}

function sanitizeYears(value) {
  const num = Number.parseInt(String(value ?? '0'), 10);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(num, 80);
}

function parseBoolField(value, defaultValue = true) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === 'nao') return false;
  if (s === 'true' || s === '1' || s === 'yes' || s === 'sim') return true;
  return defaultValue;
}

function sanitizePhotoUrl(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s.slice(0, 500);
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href.slice(0, 500);
    }
  } catch {
    return '';
  }
  return '';
}

function mapUserRow(row) {
  if (!row) return null;
  const nome = row.nome || '';
  const apelido = row.apelido || '';
  return {
    id: String(row.id),
    email: row.email,
    ativo: Boolean(row.ativo),
    precisa_definir_senha: Boolean(row.precisa_definir_senha),
    criado_em: row.criado_em,
    entidade: {
      id: row.entidade_id ? String(row.entidade_id) : null,
      nome,
      apelido,
      nome_completo: `${nome} ${apelido}`.trim() || row.email.split('@')[0],
      telemovel: row.telemovel || '',
      nacionalidade: row.nacionalidade || '',
      d_nascimento: row.d_nascimento || null,
      d_admissao: row.d_admissao || null,
      anos_de_experiencia: Number(row.anos_de_experiencia || 0),
      nivel_escolar: row.nivel_escolar || '',
      foto_url: row.foto_url || '',
      notas: row.notas || '',
    },
    cargo: row.cargo_id
      ? {
          id: String(row.cargo_id),
          nome: row.cargo_nome || '',
          codigo: row.cargo_codigo || 'cliente',
          descricao: row.cargo_descricao || '',
          nivel_acesso: Number(row.cargo_nivel_acesso || 1),
        }
      : null,
  };
}

const USER_SELECT_SQL = `
  SELECT
    u.id,
    u.email,
    u.ativo,
    (u.precisa_definir_senha OR u.senha IS NULL OR u.senha = '') AS precisa_definir_senha,
    u.criado_em,
    e.id AS entidade_id,
    e.nome,
    e.apelido,
    e.telemovel,
    e.nacionalidade,
    TO_CHAR(e.d_nascimento, 'YYYY-MM-DD') AS d_nascimento,
    TO_CHAR(e.d_admissao, 'YYYY-MM-DD') AS d_admissao,
    e.anos_de_experiencia,
    e.nivel_escolar,
    e.foto_url,
    e.notas,
    c.id AS cargo_id,
    c.nome AS cargo_nome,
    c.codigo AS cargo_codigo,
    c.descricao AS cargo_descricao,
    c.nivel_acesso AS cargo_nivel_acesso
  FROM usuarios u
  LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
  LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
`;

async function createSession(usuarioId) {
  const sessionId = crypto.randomUUID();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = signTokenHash(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await query(
    `INSERT INTO usuarios_sessoes (id, usuario_id, token_hash, expira_em)
     VALUES ($1, $2, $3, $4)`,
    [sessionId, usuarioId, tokenHash, expiresAt.toISOString()]
  );

  // Best-effort cleanup of expired sessions
  query('DELETE FROM usuarios_sessoes WHERE expira_em <= NOW()').catch(() => {});

  return { rawToken, expiresAt };
}

async function getPgUserFromRequest(req) {
  if (!isDatabaseConfigured()) return null;
  const rawToken = extractSessionToken(req);
  if (!rawToken) return null;

  const tokenHash = signTokenHash(rawToken);
  const result = await query(
    `${USER_SELECT_SQL}
     INNER JOIN usuarios_sessoes s ON s.usuario_id = u.id
     WHERE s.token_hash = $1 AND s.expira_em > NOW() AND u.ativo = TRUE
     LIMIT 1`,
    [tokenHash]
  );

  if (result.rows.length === 0) return null;
  return mapUserRow(result.rows[0]);
}

async function needsOwnerSetup() {
  if (!isDatabaseConfigured()) return false;
  await ensureSchema();
  const res = await query(
    `SELECT COUNT(*)::int AS total
     FROM usuarios u
     LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
     LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
     WHERE c.codigo = 'owner' OR LOWER(u.email) = $1`,
    [DEFAULT_OWNER_EMAIL]
  );
  return (res.rows[0] ? res.rows[0].total : 0) === 0;
}

async function requirePgAuth(req, res, next) {
  try {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    await ensureSchema();
    const user = await getPgUserFromRequest(req);
    if (!user) {
      return res.status(401).json({ ok: false, error: 'Sessão inválida ou expirada.' });
    }
    req.pgUser = user;
    return next();
  } catch (err) {
    console.error('[auth-pg] Auth check error:', err.message);
    return res.status(503).json({ ok: false, error: 'Não foi possível validar a sessão.' });
  }
}

async function requirePgStaff(req, res, next) {
  return requirePgAuth(req, res, () => {
    const nivel = req.pgUser && req.pgUser.cargo ? req.pgUser.cargo.nivel_acesso : 0;
    if (nivel < 40) {
      return res.status(403).json({ ok: false, error: 'Sem permissão para esta operação.' });
    }
    return next();
  });
}

const ACCOUNT_MANAGER_CODES = new Set(['owner', 'admin', 'it']);

function isAccountManager(user) {
  if (!user || !user.cargo) return false;
  return ACCOUNT_MANAGER_CODES.has(String(user.cargo.codigo || '').toLowerCase()) || Number(user.cargo.nivel_acesso || 0) >= 60;
}

async function requirePgAdmin(req, res, next) {
  return requirePgAuth(req, res, () => {
    if (!isAccountManager(req.pgUser)) {
      return res.status(403).json({
        ok: false,
        error: 'Apenas Controlador Geral, Administrador ou IT / Software podem gerir contas.',
      });
    }
    return next();
  });
}

function normalizePhoneDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function registerPgAuthRoutes(app) {
  // Public status check — returns non-sensitive flags only
  app.get('/api/auth/status', async (req, res) => {
    const health = await checkDatabaseHealth();
    let ownerSetupNeeded = false;
    if (health.connected) {
      try {
        ownerSetupNeeded = await needsOwnerSetup();
      } catch {
        ownerSetupNeeded = false;
      }
    }
    return res.json({
      ok: true,
      dbConfigured: health.configured,
      dbConnected: health.connected,
      needsOwnerSetup: ownerSetupNeeded,
      ownerEmail: ownerSetupNeeded ? DEFAULT_OWNER_EMAIL : '',
      r2Configured: isR2Configured(),
    });
  });

  // Public list of active cargos
  app.get('/api/auth/cargos', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }
    try {
      await ensureSchema();
      const result = await query(
        `SELECT id, nome, codigo, descricao, nivel_acesso
         FROM usuarios_cargos
         WHERE ativo = TRUE
         ORDER BY nivel_acesso DESC, nome ASC`
      );
      return res.json({ ok: true, cargos: result.rows });
    } catch (err) {
      console.error('[auth-pg] cargos error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os cargos.' });
    }
  });

  // One-time first-run owner account setup (locks itself permanently once owner exists)
  app.post('/api/auth/setup-owner', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Configure DATABASE_URL antes de criar a conta.' });
    }

    const body = req.body || {};
    const email = normalizeEmail(body.email || DEFAULT_OWNER_EMAIL);
    const password = typeof body.password === 'string' ? body.password : '';
    const nome = sanitizeText(body.nome, 120);
    const apelido = sanitizeText(body.apelido, 120);
    const telemovel = sanitizeText(body.telemovel, 40);
    const nacionalidade = sanitizeText(body.nacionalidade, 80);
    const dNascimento = sanitizeDate(body.d_nascimento);
    const dAdmissao = sanitizeDate(body.d_admissao);
    const anosExp = sanitizeYears(body.anos_de_experiencia);
    const nivelEscolar = sanitizeText(body.nivel_escolar, 100);

    if (email !== DEFAULT_OWNER_EMAIL) {
      return res.status(403).json({
        ok: false,
        error: `A configuração inicial é reservada ao e-mail do administrador (${DEFAULT_OWNER_EMAIL}).`,
      });
    }
    if (password.length < 4 || password.length > 128) {
      return res.status(400).json({
        ok: false,
        error: 'Escolha um código com entre 4 e 128 caracteres.',
      });
    }
    if (nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Introduza o seu nome.' });
    }

    try {
      await ensureSchema();
      const createdUser = await withTransaction(async (client) => {
        // Serialize concurrent setup attempts
        await client.query('SELECT pg_advisory_xact_lock(88421001)');

        const check = await client.query(
          `SELECT COUNT(*)::int AS total
           FROM usuarios u
           LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
           LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
           WHERE c.codigo = 'owner' OR LOWER(u.email) = $1`,
          [DEFAULT_OWNER_EMAIL]
        );
        if ((check.rows[0] ? check.rows[0].total : 0) > 0) {
          const lockedErr = new Error('OWNER_ALREADY_EXISTS');
          lockedErr.statusCode = 409;
          throw lockedErr;
        }

        const cargoRes = await client.query(
          `SELECT id FROM usuarios_cargos WHERE codigo = 'owner' LIMIT 1`
        );
        const cargoId = cargoRes.rows[0] ? cargoRes.rows[0].id : null;
        const senhaHash = hashPassword(password);

        const userInsert = await client.query(
          `INSERT INTO usuarios (email, senha)
           VALUES ($1, $2)
           RETURNING id`,
          [email, senhaHash]
        );
        const usuarioId = userInsert.rows[0].id;

        await client.query(
          `INSERT INTO usuarios_entidades (
             usuario_id, cargo_id, nome, apelido, telemovel, nacionalidade,
             d_nascimento, d_admissao, anos_de_experiencia, nivel_escolar
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            usuarioId,
            cargoId,
            nome,
            apelido,
            telemovel,
            nacionalidade,
            dNascimento,
            dAdmissao,
            anosExp,
            nivelEscolar,
          ]
        );

        const full = await client.query(
          `${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`,
          [usuarioId]
        );
        return mapUserRow(full.rows[0]);
      });

      const { rawToken } = await createSession(createdUser.id);
      setSessionCookie(res, rawToken);
      return res.status(201).json({ ok: true, user: createdUser });
    } catch (err) {
      if (err && err.statusCode === 409) {
        return res.status(409).json({
          ok: false,
          error: 'A conta de Administrador já foi criada. Utilize o login normal.',
        });
      }
      console.error('[auth-pg] setup-owner error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar a conta de Administrador.' });
    }
  });

  // Public self-registration removed: accounts are created only inside the Dashboard by Owner/Admin.

  // Login with institutional email + code OR phone number + code (min 4 chars)
  // Accounts created without a code transition cleanly to first-time code creation.
  app.post('/api/auth/login', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }

    const body = req.body || {};
    const method = body.method === 'phone' ? 'phone' : 'email';
    const rawIdentifier = String(
      body.identifier || (method === 'phone' ? body.telemovel : body.email) || ''
    ).trim();
    const password = typeof body.password === 'string' ? body.password : '';

    try {
      await ensureSchema();
      let result;

      if (method === 'phone') {
        const phoneDigits = normalizePhoneDigits(rawIdentifier);
        if (phoneDigits.length < 7) {
          return res.status(400).json({ ok: false, error: 'Introduza um número de telemóvel válido.' });
        }
        result = await query(
          `SELECT u.id, u.senha, u.ativo, u.precisa_definir_senha
           FROM usuarios u
           INNER JOIN usuarios_entidades e ON e.usuario_id = u.id
           WHERE regexp_replace(COALESCE(e.telemovel, ''), '[^0-9]', '', 'g') = $1
           LIMIT 1`,
          [phoneDigits]
        );
      } else {
        const email = normalizeEmail(rawIdentifier);
        if (!EMAIL_RE.test(email)) {
          return res.status(400).json({ ok: false, error: 'Introduza um e-mail institucional válido.' });
        }
        result = await query(
          `SELECT u.id, u.senha, u.ativo, u.precisa_definir_senha
           FROM usuarios u
           WHERE LOWER(u.email) = $1
           LIMIT 1`,
          [email]
        );
      }

      if (result.rows.length === 0 || !result.rows[0].ativo) {
        if (password.length < 4) {
          return res.status(400).json({ ok: false, error: 'Introduza o seu código de acesso (mín. 4 caracteres).' });
        }
        return res.status(401).json({ ok: false, error: 'Credenciais ou código incorretos.' });
      }

      const row = result.rows[0];
      const needsPasswordSetup = Boolean(row.precisa_definir_senha) || !row.senha;
      if (needsPasswordSetup) {
        return res.status(200).json({
          ok: false,
          needsFirstPassword: true,
          message: 'Primeiro acesso detetado! Crie o seu código de acesso pessoal (mín. 4 caracteres).',
        });
      }

      if (password.length < 4 || password.length > 128) {
        return res.status(400).json({ ok: false, error: 'Introduza o seu código de acesso (mín. 4 caracteres).' });
      }

      if (!verifyPasswordHash(password, row.senha)) {
        return res.status(401).json({ ok: false, error: 'Credenciais ou código incorretos.' });
      }

      const full = await query(`${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`, [row.id]);
      const user = mapUserRow(full.rows[0]);

      const { rawToken } = await createSession(user.id);
      setSessionCookie(res, rawToken);
      return res.status(200).json({ ok: true, user });
    } catch (err) {
      console.error('[auth-pg] login error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível iniciar sessão neste momento.' });
    }
  });

  // First-time code setup — ONLY succeeds when account has no code set yet (atomic guard)
  app.post('/api/auth/first-access/set-password', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }

    const body = req.body || {};
    const method = body.method === 'phone' ? 'phone' : 'email';
    const rawIdentifier = String(
      body.identifier || (method === 'phone' ? body.telemovel : body.email) || ''
    ).trim();
    const newPassword = typeof body.password === 'string' ? body.password : '';
    const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : newPassword;

    if (newPassword.length < 4 || newPassword.length > 128) {
      return res.status(400).json({ ok: false, error: 'O código de acesso deve ter entre 4 e 128 caracteres.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ ok: false, error: 'A confirmação do código não coincide.' });
    }

    try {
      await ensureSchema();
      const senhaHash = hashPassword(newPassword);
      let updatedId = null;

      if (method === 'phone') {
        const phoneDigits = normalizePhoneDigits(rawIdentifier);
        if (phoneDigits.length < 7) {
          return res.status(400).json({ ok: false, error: 'Introduza um número de telemóvel válido.' });
        }
        const upd = await query(
          `UPDATE usuarios u
           SET senha = $1, precisa_definir_senha = FALSE, atualizado_em = NOW()
           FROM usuarios_entidades e
           WHERE e.usuario_id = u.id
             AND regexp_replace(COALESCE(e.telemovel, ''), '[^0-9]', '', 'g') = $2
             AND u.ativo = TRUE
             AND (u.precisa_definir_senha = TRUE OR u.senha IS NULL OR u.senha = '')
           RETURNING u.id`,
          [senhaHash, phoneDigits]
        );
        updatedId = upd.rows[0] ? upd.rows[0].id : null;
      } else {
        const email = normalizeEmail(rawIdentifier);
        if (!EMAIL_RE.test(email)) {
          return res.status(400).json({ ok: false, error: 'Introduza um e-mail institucional válido.' });
        }
        const upd = await query(
          `UPDATE usuarios
           SET senha = $1, precisa_definir_senha = FALSE, atualizado_em = NOW()
           WHERE LOWER(email) = $2
             AND ativo = TRUE
             AND (precisa_definir_senha = TRUE OR senha IS NULL OR senha = '')
           RETURNING id`,
          [senhaHash, email]
        );
        updatedId = upd.rows[0] ? upd.rows[0].id : null;
      }

      if (!updatedId) {
        return res.status(409).json({
          ok: false,
          error: 'Esta conta não está disponível para definição inicial de código. Utilize o login normal.',
        });
      }

      const full = await query(`${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`, [updatedId]);
      const user = mapUserRow(full.rows[0]);
      const { rawToken } = await createSession(user.id);
      setSessionCookie(res, rawToken);
      return res.status(200).json({ ok: true, user });
    } catch (err) {
      console.error('[auth-pg] first-access error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível definir o código neste momento.' });
    }
  });

  // Admin-only team account listing inside Dashboard
  app.get('/api/staff/users', requirePgAdmin, async (req, res) => {
    try {
      const result = await query(
        `${USER_SELECT_SQL}
         ORDER BY COALESCE(c.nivel_acesso, 0) DESC, COALESCE(e.nome, u.email) ASC`
      );
      return res.json({ ok: true, users: result.rows.map(mapUserRow) });
    } catch (err) {
      console.error('[auth-pg] staff/users list error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar as contas da equipa.' });
    }
  });

  // Managers (Controlador Geral, Administrador, IT / Software) create accounts WITHOUT password.
  // Optional profile photo is compressed to <= 100 KB and stored in Cloudflare R2 BEFORE SQL insert.
  // If R2 upload fails, nothing is saved in SQL; if SQL fails, the R2 object is deleted (compensation).
  app.post('/api/staff/users', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const body = req.body || {};
    const email = normalizeEmail(body.email);
    const nome = sanitizeText(body.nome || body.name, 120);
    const apelido = sanitizeText(body.apelido, 120);
    const telemovel = sanitizeText(body.telemovel || body.phone, 40);
    const nacionalidade = sanitizeText(body.nacionalidade, 80);
    const dNascimento = sanitizeDate(body.d_nascimento);
    const dAdmissao = sanitizeDate(body.d_admissao);
    const anosExp = sanitizeYears(body.anos_de_experiencia);
    const nivelEscolar = sanitizeText(body.nivel_escolar, 100);
    const notas = sanitizeText(body.notas, 600);
    const ativo = parseBoolField(body.ativo, true);
    const requestedCargoCode = String(body.cargo_codigo || 'it').trim().toLowerCase();

    if (nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Introduza o nome do utilizador.' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ ok: false, error: 'Introduza um e-mail institucional válido.' });
    }

    const callerNivel = req.pgUser && req.pgUser.cargo ? Number(req.pgUser.cargo.nivel_acesso || 0) : 0;
    let uploadedAvatar = null;

    try {
      // Pre-validate uniqueness and role privilege BEFORE uploading to Cloudflare R2
      const existingPre = await query('SELECT id FROM usuarios WHERE LOWER(email) = $1 LIMIT 1', [email]);
      if (existingPre.rows.length > 0) {
        return res.status(409).json({ ok: false, error: 'Já existe uma conta registada com este e-mail.' });
      }

      const preCargoRes = await query(
        'SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = $1 LIMIT 1',
        [requestedCargoCode]
      );
      const preFallbackCargo = preCargoRes.rows.length
        ? preCargoRes
        : await query(`SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = 'tecnico' LIMIT 1`);
      const preCargoRow = preFallbackCargo.rows[0] || null;
      if (preCargoRow && Number(preCargoRow.nivel_acesso || 0) > callerNivel) {
        return res.status(403).json({ ok: false, error: 'Não tem permissão para atribuir um cargo superior ao seu.' });
      }

      // Upload image strictly to Cloudflare R2 (<= 100 KB) before SQL write
      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. A imagem não foi guardada.',
          });
        }
        let compressed;
        try {
          compressed = await compressImageToMax100KB(req.file.buffer);
        } catch (imgErr) {
          return res.status(imgErr.statusCode || 400).json({
            ok: false,
            error: imgErr.message || 'Não foi possível comprimir a imagem para até 100 KB.',
          });
        }
        try {
          uploadedAvatar = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'avatars',
          });
        } catch (r2Err) {
          console.error('[auth-pg] R2 avatar upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a foto para o Cloudflare R2. A conta não foi criada.',
          });
        }
      }

      const fotoUrl = uploadedAvatar ? uploadedAvatar.url : '';

      const createdUser = await withTransaction(async (client) => {
        const existing = await client.query(
          'SELECT id FROM usuarios WHERE LOWER(email) = $1 LIMIT 1',
          [email]
        );
        if (existing.rows.length > 0) {
          const dupErr = new Error('EMAIL_EXISTS');
          dupErr.statusCode = 409;
          throw dupErr;
        }

        const cargoRes = await client.query(
          'SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = $1 LIMIT 1',
          [requestedCargoCode]
        );
        const fallbackCargoRes = cargoRes.rows.length
          ? cargoRes
          : await client.query(`SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = 'tecnico' LIMIT 1`);
        const cargoRow = fallbackCargoRes.rows[0] || null;
        if (cargoRow && Number(cargoRow.nivel_acesso || 0) > callerNivel) {
          const privErr = new Error('CARGO_FORBIDDEN');
          privErr.statusCode = 403;
          throw privErr;
        }
        const cargoId = cargoRow ? cargoRow.id : null;

        // Account starts without password; user sets their own code on first login
        const userInsert = await client.query(
          `INSERT INTO usuarios (email, senha, precisa_definir_senha, ativo)
           VALUES ($1, NULL, TRUE, $2)
           RETURNING id`,
          [email, ativo]
        );
        const usuarioId = userInsert.rows[0].id;

        await client.query(
          `INSERT INTO usuarios_entidades (
             usuario_id, cargo_id, nome, apelido, telemovel, nacionalidade,
             d_nascimento, d_admissao, anos_de_experiencia, nivel_escolar, foto_url, notas
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
          [
            usuarioId,
            cargoId,
            nome,
            apelido,
            telemovel,
            nacionalidade,
            dNascimento,
            dAdmissao,
            anosExp,
            nivelEscolar,
            fotoUrl,
            notas,
          ]
        );

        const full = await client.query(`${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`, [usuarioId]);
        return mapUserRow(full.rows[0]);
      });

      return res.status(201).json({ ok: true, user: createdUser });
    } catch (err) {
      // Compensate: remove newly uploaded R2 avatar if SQL transaction failed
      if (uploadedAvatar && uploadedAvatar.key) {
        deleteObjectByKey(uploadedAvatar.key).catch((delErr) => {
          console.error('[auth-pg] R2 rollback delete failed:', delErr.message);
        });
      }
      if (err && err.statusCode === 409) {
        return res.status(409).json({ ok: false, error: 'Já existe uma conta registada com este e-mail.' });
      }
      if (err && err.statusCode === 403) {
        return res.status(403).json({ ok: false, error: 'Não tem permissão para atribuir um cargo superior ao seu.' });
      }
      console.error('[auth-pg] staff/users create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar a conta.' });
    }
  });

  // Managers can update all fields within their privilege level (including <=100KB R2 photo upload).
  // All other roles can ONLY update their own telemovel and notas.
  app.patch('/api/staff/users/:id', requirePgAuth, uploadSingleImage('foto'), async (req, res) => {
    const targetId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(targetId)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }

    const manager = isAccountManager(req.pgUser);
    const isSelf = String(req.pgUser.id) === targetId;
    if (!manager && !isSelf) {
      return res.status(403).json({ ok: false, error: 'Apenas pode editar o seu próprio telemóvel e notas.' });
    }

    const body = req.body || {};

    // Non-managers: strictly restrict updates to own telemovel and notas ONLY
    if (!manager) {
      const telemovel = body.telemovel !== undefined ? sanitizeText(body.telemovel, 40) : null;
      const notas = body.notas !== undefined ? sanitizeText(body.notas, 600) : null;
      try {
        await query(
          `UPDATE usuarios_entidades
           SET
             telemovel = COALESCE($1, telemovel),
             notas = COALESCE($2, notas),
             atualizado_em = NOW()
           WHERE usuario_id = $3`,
          [telemovel, notas, targetId]
        );
        const full = await query(`${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`, [targetId]);
        if (full.rows.length === 0) {
          return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
        }
        return res.json({ ok: true, user: mapUserRow(full.rows[0]) });
      } catch (err) {
        console.error('[auth-pg] self update error:', err.message);
        return res.status(500).json({ ok: false, error: 'Não foi possível atualizar os seus dados.' });
      }
    }

    const nome = body.nome !== undefined ? sanitizeText(body.nome, 120) : null;
    const apelido = body.apelido !== undefined ? sanitizeText(body.apelido, 120) : null;
    const telemovel = body.telemovel !== undefined ? sanitizeText(body.telemovel, 40) : null;
    const nacionalidade = body.nacionalidade !== undefined ? sanitizeText(body.nacionalidade, 80) : null;
    const hasNascimento = Object.prototype.hasOwnProperty.call(body, 'd_nascimento');
    const dNascimento = hasNascimento ? sanitizeDate(body.d_nascimento) : null;
    const hasAdmissao = Object.prototype.hasOwnProperty.call(body, 'd_admissao');
    const dAdmissao = hasAdmissao ? sanitizeDate(body.d_admissao) : null;
    const anosExp = body.anos_de_experiencia !== undefined ? sanitizeYears(body.anos_de_experiencia) : null;
    const nivelEscolar = body.nivel_escolar !== undefined ? sanitizeText(body.nivel_escolar, 100) : null;
    const notas = body.notas !== undefined ? sanitizeText(body.notas, 600) : null;
    const email = body.email !== undefined ? normalizeEmail(body.email) : null;
    const ativo = body.ativo !== undefined ? parseBoolField(body.ativo, true) : null;
    const removerFoto = parseBoolField(body.remover_foto, false);
    const requestedCargoCode = body.cargo_codigo ? String(body.cargo_codigo).trim().toLowerCase() : null;
    const newPassword = typeof body.password === 'string' && body.password.length > 0 ? body.password : null;

    if (email !== null && !EMAIL_RE.test(email)) {
      return res.status(400).json({ ok: false, error: 'Introduza um e-mail institucional válido.' });
    }
    if (newPassword !== null && (newPassword.length < 4 || newPassword.length > 128)) {
      return res.status(400).json({ ok: false, error: 'O código de acesso deve ter pelo menos 4 caracteres.' });
    }

    const callerNivel = req.pgUser && req.pgUser.cargo ? Number(req.pgUser.cargo.nivel_acesso || 0) : 0;
    let uploadedAvatar = null;
    let previousFotoUrl = '';

    try {
      // Pre-check target existence and privilege BEFORE uploading any file to Cloudflare R2
      const preTarget = await query(
        `SELECT u.id, e.foto_url, COALESCE(c.nivel_acesso, 0) AS target_nivel
         FROM usuarios u
         LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
         LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
         WHERE u.id = $1
         LIMIT 1`,
        [targetId]
      );
      if (preTarget.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
      }
      if (Number(preTarget.rows[0].target_nivel) > callerNivel) {
        return res.status(403).json({ ok: false, error: 'Não tem permissão para alterar um cargo superior ao seu.' });
      }
      previousFotoUrl = preTarget.rows[0].foto_url || '';

      if (requestedCargoCode) {
        const preCargo = await query('SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = $1 LIMIT 1', [requestedCargoCode]);
        if (preCargo.rows[0] && Number(preCargo.rows[0].nivel_acesso || 0) > callerNivel) {
          return res.status(403).json({ ok: false, error: 'Não tem permissão para atribuir um cargo superior ao seu.' });
        }
      }

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. A imagem não foi atualizada.',
          });
        }
        let compressed;
        try {
          compressed = await compressImageToMax100KB(req.file.buffer);
        } catch (imgErr) {
          return res.status(imgErr.statusCode || 400).json({
            ok: false,
            error: imgErr.message || 'Não foi possível comprimir a imagem para até 100 KB.',
          });
        }
        try {
          uploadedAvatar = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'avatars',
          });
        } catch (r2Err) {
          console.error('[auth-pg] R2 avatar update upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a foto para o Cloudflare R2. Nenhuma alteração foi guardada.',
          });
        }
      }

      const shouldChangeFoto = Boolean(uploadedAvatar) || removerFoto;
      const nextFotoUrl = uploadedAvatar ? uploadedAvatar.url : (removerFoto ? '' : null);

      const updated = await withTransaction(async (client) => {
        const current = await client.query(
          `SELECT u.id, COALESCE(c.nivel_acesso, 0) AS target_nivel
           FROM usuarios u
           LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
           LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
           WHERE u.id = $1
           LIMIT 1`,
          [targetId]
        );
        if (current.rows.length === 0) return null;
        if (Number(current.rows[0].target_nivel) > callerNivel) {
          const privErr = new Error('TARGET_FORBIDDEN');
          privErr.statusCode = 403;
          throw privErr;
        }

        if (email !== null) {
          await client.query(
            'UPDATE usuarios SET email = $1, atualizado_em = NOW() WHERE id = $2',
            [email, targetId]
          );
        }
        if (ativo !== null) {
          await client.query(
            'UPDATE usuarios SET ativo = $1, atualizado_em = NOW() WHERE id = $2',
            [ativo, targetId]
          );
        }
        if (newPassword !== null) {
          await client.query(
            'UPDATE usuarios SET senha = $1, precisa_definir_senha = FALSE, atualizado_em = NOW() WHERE id = $2',
            [hashPassword(newPassword), targetId]
          );
          await client.query('DELETE FROM usuarios_sessoes WHERE usuario_id = $1', [targetId]);
        }

        let cargoId = null;
        if (requestedCargoCode) {
          const cRes = await client.query('SELECT id, nivel_acesso FROM usuarios_cargos WHERE codigo = $1 LIMIT 1', [requestedCargoCode]);
          if (cRes.rows[0] && Number(cRes.rows[0].nivel_acesso || 0) > callerNivel) {
            const privErr = new Error('CARGO_FORBIDDEN');
            privErr.statusCode = 403;
            throw privErr;
          }
          cargoId = cRes.rows[0] ? cRes.rows[0].id : null;
        }

        await client.query(
          `UPDATE usuarios_entidades
           SET
             nome = COALESCE($1, nome),
             apelido = COALESCE($2, apelido),
             telemovel = COALESCE($3, telemovel),
             cargo_id = COALESCE($4, cargo_id),
             nacionalidade = COALESCE($5, nacionalidade),
             d_nascimento = CASE WHEN $6::boolean THEN $7::date ELSE d_nascimento END,
             d_admissao = CASE WHEN $8::boolean THEN $9::date ELSE d_admissao END,
             anos_de_experiencia = COALESCE($10, anos_de_experiencia),
             nivel_escolar = COALESCE($11, nivel_escolar),
             foto_url = CASE WHEN $12::boolean THEN $13 ELSE foto_url END,
             notas = COALESCE($14, notas),
             atualizado_em = NOW()
           WHERE usuario_id = $15`,
          [
            nome,
            apelido,
            telemovel,
            cargoId,
            nacionalidade,
            hasNascimento,
            dNascimento,
            hasAdmissao,
            dAdmissao,
            anosExp,
            nivelEscolar,
            shouldChangeFoto,
            nextFotoUrl,
            notas,
            targetId,
          ]
        );

        const full = await client.query(`${USER_SELECT_SQL} WHERE u.id = $1 LIMIT 1`, [targetId]);
        return mapUserRow(full.rows[0]);
      });

      if (!updated) {
        if (uploadedAvatar && uploadedAvatar.key) {
          deleteObjectByKey(uploadedAvatar.key).catch(() => {});
        }
        return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
      }

      // Remove old R2 avatar only after SQL commit succeeds
      if (shouldChangeFoto && previousFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(previousFotoUrl);
        if (oldKey && (!uploadedAvatar || oldKey !== uploadedAvatar.key)) {
          deleteObjectByKey(oldKey).catch(() => {});
        }
      }

      return res.json({ ok: true, user: updated });
    } catch (err) {
      if (uploadedAvatar && uploadedAvatar.key) {
        deleteObjectByKey(uploadedAvatar.key).catch((delErr) => {
          console.error('[auth-pg] R2 rollback delete failed:', delErr.message);
        });
      }
      if (err && err.statusCode === 403) {
        return res.status(403).json({ ok: false, error: 'Não tem permissão para alterar um cargo superior ao seu.' });
      }
      console.error('[auth-pg] staff/users update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar a conta.' });
    }
  });

  // Manager-only account deletion (prevents deleting own account or higher privilege level)
  app.delete('/api/staff/users/:id', requirePgAdmin, async (req, res) => {
    const targetId = String(req.params.id || '').trim();
    if (!/^\d+$/.test(targetId)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    if (String(req.pgUser.id) === targetId) {
      return res.status(400).json({ ok: false, error: 'Não pode remover a sua própria conta ativa.' });
    }
    const callerNivel = req.pgUser && req.pgUser.cargo ? Number(req.pgUser.cargo.nivel_acesso || 0) : 0;
    try {
      const targetRes = await query(
        `SELECT u.id, e.foto_url, COALESCE(c.nivel_acesso, 0) AS target_nivel
         FROM usuarios u
         LEFT JOIN usuarios_entidades e ON e.usuario_id = u.id
         LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
         WHERE u.id = $1 LIMIT 1`,
        [targetId]
      );
      if (targetRes.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Conta não encontrada.' });
      }
      if (Number(targetRes.rows[0].target_nivel) > callerNivel) {
        return res.status(403).json({ ok: false, error: 'Não tem permissão para remover uma conta de nível superior ao seu.' });
      }
      const oldFotoUrl = targetRes.rows[0].foto_url || '';
      await query('DELETE FROM usuarios WHERE id = $1', [targetId]);
      const oldKey = extractKeyFromPublicUrl(oldFotoUrl);
      if (oldKey) {
        deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[auth-pg] staff/users delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível remover a conta.' });
    }
  });

  // Logout (revokes session row + clears cookie)
  app.post('/api/auth/logout', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    try {
      const rawToken = extractSessionToken(req);
      if (rawToken && isDatabaseConfigured()) {
        await query('DELETE FROM usuarios_sessoes WHERE token_hash = $1', [signTokenHash(rawToken)]);
      }
    } catch {
      // Clear cookie even if session delete fails
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  // Current authenticated user profile
  app.get('/api/auth/me', requirePgAuth, (req, res) => {
    return res.json({ ok: true, user: req.pgUser });
  });

  // Request 6-digit OTP for password recovery (stored hashed with 10 min expiry)
  app.post('/api/auth/otp/request', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }

    const email = normalizeEmail(req.body && req.body.email);
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ ok: false, error: 'Introduza um e-mail válido.' });
    }

    try {
      await ensureSchema();
      const otpCode = String(crypto.randomInt(100000, 1000000));
      const otpHash = sha256(otpCode);
      const expiry = new Date(Date.now() + OTP_TTL_MS);

      await query(
        `UPDATE usuarios
         SET otp = $1, otp_expiry = $2, atualizado_em = NOW()
         WHERE LOWER(email) = $3 AND ativo = TRUE`,
        [otpHash, expiry.toISOString(), email]
      );

      // Generic message avoids revealing whether an account exists
      return res.json({
        ok: true,
        message: 'Se o e-mail estiver registado, foi gerado um código OTP válido por 10 minutos.',
      });
    } catch (err) {
      console.error('[auth-pg] otp/request error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível processar o pedido OTP.' });
    }
  });

  // Verify OTP and reset password
  app.post('/api/auth/otp/verify', async (req, res) => {
    if (!verifyRequestOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'Origem da requisição não permitida.' });
    }
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados PostgreSQL não configurada.' });
    }

    const body = req.body || {};
    const email = normalizeEmail(body.email);
    const otp = String(body.otp || '').trim();
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ ok: false, error: 'Informe um e-mail e código OTP de 6 dígitos válidos.' });
    }
    if (newPassword.length < 4 || newPassword.length > 128) {
      return res.status(400).json({ ok: false, error: 'O novo código deve ter entre 4 e 128 caracteres.' });
    }

    try {
      await ensureSchema();
      const resUser = await query(
        `SELECT id, otp, otp_expiry
         FROM usuarios
         WHERE LOWER(email) = $1 AND ativo = TRUE
         LIMIT 1`,
        [email]
      );
      if (resUser.rows.length === 0 || !resUser.rows[0].otp || !resUser.rows[0].otp_expiry) {
        return res.status(400).json({ ok: false, error: 'Código OTP inválido ou expirado.' });
      }

      const row = resUser.rows[0];
      if (new Date(row.otp_expiry).getTime() <= Date.now()) {
        return res.status(400).json({ ok: false, error: 'Código OTP expirado. Peça um novo código.' });
      }

      const providedHash = Buffer.from(sha256(otp), 'hex');
      const storedHash = Buffer.from(String(row.otp), 'hex');
      if (providedHash.length !== storedHash.length || !crypto.timingSafeEqual(providedHash, storedHash)) {
        return res.status(400).json({ ok: false, error: 'Código OTP inválido.' });
      }

      const nextHash = hashPassword(newPassword);
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE usuarios
           SET senha = $1, otp = NULL, otp_expiry = NULL, atualizado_em = NOW()
           WHERE id = $2`,
          [nextHash, row.id]
        );
        // Revoke old sessions after password reset
        await client.query('DELETE FROM usuarios_sessoes WHERE usuario_id = $1', [row.id]);
      });

      clearSessionCookie(res);
      return res.json({
        ok: true,
        message: 'Palavra-passe atualizada com sucesso. Pode iniciar sessão agora.',
      });
    } catch (err) {
      console.error('[auth-pg] otp/verify error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível validar o código OTP.' });
    }
  });
}

module.exports = {
  registerPgAuthRoutes,
  getPgUserFromRequest,
  requirePgAuth,
  requirePgStaff,
  requirePgAdmin,
  verifyRequestOrigin,
  SESSION_COOKIE_NAME,
};
