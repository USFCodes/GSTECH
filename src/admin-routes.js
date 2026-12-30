'use strict';

const { isDatabaseConfigured, ensureSchema, query, withTransaction } = require('./db');
const { requirePgAuth, requirePgStaff, requirePgAdmin } = require('./auth-pg');
const {
  isR2Configured,
  uploadImageBuffer,
  deleteObjectByKey,
  extractKeyFromPublicUrl,
} = require('./r2');
const { uploadSingleImage, compressImageToMax100KB } = require('./image-upload');
const { getClientIp } = require('./notificacoes');

const ALLOWED_CANAL_TYPES = new Set([
  'whatsapp',
  'facebook',
  'instagram',
  'linkedin',
  'youtube',
  'tiktok',
  'x',
  'website',
  'email',
  'telefone',
  'outro',
]);

const ALLOWED_MEMORIA_TIPOS = new Set([
  'Evento',
  'Projeto Entregue',
  'Equipa',
  'Infraestrutura',
  'Formação',
  'Institucional',
]);

const PT_MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeText(value, maxLen = 200) {
  return String(value ?? '').trim().slice(0, maxLen);
}

function sanitizeSafeUrlOrHandle(value, maxLen = 300) {
  const s = String(value ?? '').trim().slice(0, maxLen);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (/^(https?:|mailto:|tel:)/i.test(s)) {
    try {
      if (/^https?:/i.test(s)) {
        const parsed = new URL(s);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
      }
      return s;
    } catch {
      return '';
    }
  }
  return '';
}

function sanitizePhotoUrl(value) {
  const s = String(value ?? '').trim().slice(0, 500);
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {
    return '';
  }
  return '';
}

function sanitizeInt(value, fallback = 0, min = 0, max = 999) {
  const n = Number.parseInt(String(value ?? fallback), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseBoolField(value, defaultValue = true) {
  if (value === undefined || value === null || value === '') return defaultValue;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === 'nao') return false;
  if (s === 'true' || s === '1' || s === 'yes' || s === 'sim') return true;
  return defaultValue;
}

function formatInfo(row) {
  if (!row) return null;
  const cidade = row.cidade || '';
  const pais = row.pais || '';
  const location = [cidade, pais].filter(Boolean).join(', ');
  const phone1 = row.telefone_principal || '';
  const phone2 = row.telefone_secundario || '';
  const email = row.email_comercial || '';
  const phone1Digits = phone1.replace(/[^\d+]/g, '');
  const waDigits = phone2.replace(/\D/g, '');
  return {
    id: row.id,
    nome_empresa: row.nome_empresa || 'GSTech',
    email_comercial: email,
    emailHref: email ? `mailto:${email}` : '',
    telefone_principal: phone1,
    phonePrimaryHref: phone1Digits ? `tel:${phone1Digits}` : '',
    telefone_secundario: phone2,
    phoneSecondaryHref: phone2.replace(/[^\d+]/g, '') ? `tel:${phone2.replace(/[^\d+]/g, '')}` : '',
    whatsappHref: waDigits ? `https://wa.me/${waDigits}` : '',
    endereco: row.endereco || '',
    cidade,
    pais,
    location,
    horario: row.horario || '',
    descricao_slogan: row.descricao_slogan || '',
    aviso_titulo: row.aviso_titulo || '',
    aviso_texto: row.aviso_texto || '',
    atualizado_em: row.atualizado_em,
  };
}

function formatMetricas(row) {
  if (!row) return null;
  return {
    id: row.id,
    projetos_entregues: row.projetos_entregues || '120+',
    indice_retencao: row.indice_retencao || '98%',
    anos_em_ti: row.anos_em_ti || '12 anos',
    clientes_atendidos: row.clientes_atendidos || '45+',
    atualizado_em: row.atualizado_em,
  };
}

function formatCanal(row) {
  return {
    id: String(row.id),
    tipo: row.tipo || 'outro',
    nome: row.nome || '',
    valor: row.valor || '',
    ordem: Number(row.ordem || 0),
    ativo: Boolean(row.ativo),
  };
}

function sanitizeDate(value) {
  const s = String(value || '').trim();
  if (!DATE_RE.test(s)) return null;
  const parsed = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  return s;
}

function formatDatePtLabel(isoDate) {
  if (!DATE_RE.test(String(isoDate || ''))) return '';
  const [y, m] = String(isoDate).split('-');
  const monthIdx = Number.parseInt(m, 10) - 1;
  return monthIdx >= 0 && monthIdx < 12 ? `${PT_MONTHS[monthIdx]} ${y}` : String(isoDate);
}

function formatMemoria(row) {
  const publishDate = row.data_publicacao ? String(row.data_publicacao).slice(0, 10) : '';
  const ano = Number(row.ano || (publishDate ? publishDate.slice(0, 4) : new Date().getFullYear()));
  return {
    id: String(row.id),
    ano,
    year: String(ano),
    data_publicacao: publishDate,
    publishDate,
    dateLabel: formatDatePtLabel(publishDate),
    titulo: row.titulo || '',
    title: row.titulo || '',
    tipo: row.tipo || 'Evento',
    eventType: row.tipo || 'Evento',
    localizacao: row.localizacao || 'Bissau, Guiné-Bissau',
    location: row.localizacao || 'Bissau, Guiné-Bissau',
    descricao: row.descricao || '',
    description: row.descricao || '',
    foto_url: row.foto_url || '',
    image: row.foto_url || '',
    texto_alternativo: row.texto_alternativo || '',
    alt: row.texto_alternativo || row.titulo || '',
    estado: row.estado === 'Rascunho' ? 'Rascunho' : 'Publicado',
    status: row.estado === 'Rascunho' ? 'Rascunho' : 'Publicado',
  };
}

const ALLOWED_PROJETO_ESTADOS = new Set(['Publicado', 'Em curso', 'Rascunho']);

function sanitizeHttpUrl(value, maxLen = 500) {
  const s = String(value ?? '').trim().slice(0, maxLen);
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return '';
  }
  return '';
}

function parseOutcomesList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((item) => sanitizeText(item, 240)).filter(Boolean).slice(0, 15);
  }
  const s = String(raw ?? '').trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => sanitizeText(item, 240)).filter(Boolean).slice(0, 15);
      }
    } catch {
      // Fall through to newline split
    }
  }
  return s
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, 240))
    .filter(Boolean)
    .slice(0, 15);
}

function slugifyProjeto(name) {
  const base = String(name || 'projeto')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'projeto';
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

function formatProjeto(row) {
  const resultados = Array.isArray(row.resultados)
    ? row.resultados.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const estado = ALLOWED_PROJETO_ESTADOS.has(row.estado) ? row.estado : 'Publicado';
  const ano = Number(row.ano || new Date().getFullYear());
  return {
    id: String(row.id),
    slug: row.slug || String(row.id),
    nome: row.nome || '',
    metric: row.nome || '',
    titulo: row.titulo || '',
    title: row.titulo || '',
    categoria: row.categoria || 'Software',
    category: row.categoria || 'Software',
    estado,
    status: estado,
    ano,
    year: String(ano),
    cliente: row.cliente || '',
    client: row.cliente || '',
    resumo: row.resumo || '',
    summary: row.resumo || '',
    desafio: row.desafio || '',
    challenge: row.desafio || '',
    solucao: row.solucao || '',
    solution: row.solucao || '',
    resultados,
    outcomes: resultados,
    link_url: row.link_url || '',
    url: row.link_url || '',
    link_label: row.link_label || '',
    urlLabel: row.link_label || '',
    foto_url: row.foto_url || '',
    image: row.foto_url || '',
    foto_alt: row.foto_alt || '',
    imageAlt: row.foto_alt || row.titulo || row.nome || '',
    ordem: Number(row.ordem || 0),
  };
}

function formatTestemunha(row) {
  const nome = row.autor_nome || '';
  const cargo = row.autor_cargo || '';
  const empresa = row.empresa || '';
  const roleCombined = [cargo, empresa].filter(Boolean).join(' · ');
  const initials = nome
    .replace(/^(Dr\.|Dra\.|Eng\.|Sr\.|Sra\.)\s*/i, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => (p[0] ? p[0].toUpperCase() : ''))
    .join('') || 'GS';
  return {
    id: String(row.id),
    autor_nome: nome,
    autor_cargo: cargo,
    empresa,
    role_label: roleCombined,
    localizacao: row.localizacao || 'Bissau, Guiné-Bissau',
    texto: row.texto || '',
    avaliacao: Number(row.avaliacao || 5),
    foto_url: row.foto_url || '',
    initials,
    ordem: Number(row.ordem || 0),
    ativo: Boolean(row.ativo),
  };
}

async function fetchFullAdminConfig({ onlyActive = false } = {}) {
  await ensureSchema();
  const [infoRes, metricasRes, canaisRes, testRes] = await Promise.all([
    query('SELECT * FROM admin_info WHERE id = 1 LIMIT 1'),
    query('SELECT * FROM admin_metricas WHERE id = 1 LIMIT 1'),
    query(
      onlyActive
        ? 'SELECT * FROM admin_canais WHERE ativo = TRUE ORDER BY ordem ASC, id ASC'
        : 'SELECT * FROM admin_canais ORDER BY ordem ASC, id ASC'
    ),
    query(
      onlyActive
        ? 'SELECT * FROM admin_testemunhas WHERE ativo = TRUE ORDER BY ordem ASC, id ASC'
        : 'SELECT * FROM admin_testemunhas ORDER BY ordem ASC, id ASC'
    ),
  ]);
  return {
    info: formatInfo(infoRes.rows[0]),
    metricas: formatMetricas(metricasRes.rows[0]),
    canais: canaisRes.rows.map(formatCanal),
    testemunhas: testRes.rows.map(formatTestemunha),
  };
}

function registerAdminRoutes(app) {
  // Public read-only endpoint feeding Home, About, Footer, Contact, etc.
  app.get('/api/public/site-config', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados não configurada.' });
    }
    try {
      const cfg = await fetchFullAdminConfig({ onlyActive: true });
      return res.json({ ok: true, ...cfg });
    } catch (err) {
      console.error('[admin] public site-config error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os dados do site.' });
    }
  });

  // Public read-only team endpoint for /sobre (excludes clients and private personal/contact fields)
  app.get('/api/public/equipa', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados não configurada.' });
    }
    try {
      await ensureSchema();
      const result = await query(
        `SELECT
           e.id,
           e.nome,
           e.apelido,
           e.foto_url,
           e.notas,
           c.nome AS cargo_nome,
           c.codigo AS cargo_codigo,
           c.descricao AS cargo_descricao
         FROM usuarios u
         INNER JOIN usuarios_entidades e ON e.usuario_id = u.id
         LEFT JOIN usuarios_cargos c ON c.id = e.cargo_id
         WHERE u.ativo = TRUE
           AND COALESCE(c.codigo, '') <> 'cliente'
         ORDER BY COALESCE(c.nivel_acesso, 0) DESC, e.nome ASC, e.id ASC`
      );

      const equipa = result.rows.map((row) => {
        const first = String(row.nome || '').trim();
        const last = String(row.apelido || '').trim();
        const fullName = last && !first.toLowerCase().endsWith(last.toLowerCase())
          ? `${first} ${last}`.trim()
          : (first || last || 'Membro GSTech');
        const initials = fullName
          .replace(/^(Dr\.|Dra\.|Eng\.|Sr\.|Sra\.)\s*/i, '')
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((part) => (part[0] ? part[0].toUpperCase() : ''))
          .join('') || 'GS';
        const fotoUrl = sanitizePhotoUrl(row.foto_url);
        const notesText = sanitizeText(row.notas, 400);
        const roleDesc = sanitizeText(row.cargo_descricao, 400);
        const bio = notesText || roleDesc || 'Membro da equipa técnica e operacional da GSTech.';
        return {
          id: String(row.id),
          name: fullName,
          initials,
          role: sanitizeText(row.cargo_nome, 100) || 'Equipa GSTech',
          cargo_codigo: sanitizeText(row.cargo_codigo, 50),
          bio,
          foto_url: fotoUrl,
        };
      });

      return res.json({ ok: true, equipa });
    } catch (err) {
      console.error('[admin] public equipa error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar a equipa.' });
    }
  });

  // Authenticated Dashboard read endpoint (includes inactive channels/testimonials)
  app.get('/api/admin/config', requirePgAuth, async (req, res) => {
    try {
      const cfg = await fetchFullAdminConfig({ onlyActive: false });
      return res.json({ ok: true, ...cfg });
    } catch (err) {
      console.error('[admin] config read error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar as configurações.' });
    }
  });

  // Update admin_info (managers only)
  app.put('/api/admin/info', requirePgAdmin, async (req, res) => {
    const b = req.body || {};
    const nomeEmpresa = sanitizeText(b.nome_empresa, 120);
    if (nomeEmpresa.length < 2) {
      return res.status(400).json({ ok: false, error: 'O nome da empresa é obrigatório.' });
    }
    const emailComercial = sanitizeText(b.email_comercial, 160);
    const telefonePrincipal = sanitizeText(b.telefone_principal, 50);
    const telefoneSecundario = sanitizeText(b.telefone_secundario, 50);
    const endereco = sanitizeText(b.endereco, 220);
    const cidade = sanitizeText(b.cidade, 100);
    const pais = sanitizeText(b.pais, 100);
    const horario = sanitizeText(b.horario, 140);
    const descricaoSlogan = sanitizeText(b.descricao_slogan, 260);
    const avisoTitulo = sanitizeText(b.aviso_titulo, 180);
    const avisoTexto = sanitizeText(b.aviso_texto, 1000);

    try {
      await ensureSchema();
      const upd = await query(
        `INSERT INTO admin_info (
           id, nome_empresa, email_comercial, telefone_principal, telefone_secundario,
           endereco, cidade, pais, horario, descricao_slogan, aviso_titulo, aviso_texto, atualizado_em
         )
         VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
         ON CONFLICT (id) DO UPDATE SET
           nome_empresa = EXCLUDED.nome_empresa,
           email_comercial = EXCLUDED.email_comercial,
           telefone_principal = EXCLUDED.telefone_principal,
           telefone_secundario = EXCLUDED.telefone_secundario,
           endereco = EXCLUDED.endereco,
           cidade = EXCLUDED.cidade,
           pais = EXCLUDED.pais,
           horario = EXCLUDED.horario,
           descricao_slogan = EXCLUDED.descricao_slogan,
           aviso_titulo = EXCLUDED.aviso_titulo,
           aviso_texto = EXCLUDED.aviso_texto,
           atualizado_em = NOW()
         RETURNING *`,
        [
          nomeEmpresa,
          emailComercial,
          telefonePrincipal,
          telefoneSecundario,
          endereco,
          cidade,
          pais,
          horario,
          descricaoSlogan,
          avisoTitulo,
          avisoTexto,
        ]
      );
      return res.json({ ok: true, info: formatInfo(upd.rows[0]) });
    } catch (err) {
      console.error('[admin] info update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível guardar os dados da empresa.' });
    }
  });

  // Update admin_metricas (managers only)
  app.put('/api/admin/metricas', requirePgAdmin, async (req, res) => {
    const b = req.body || {};
    const projetos = sanitizeText(b.projetos_entregues, 40) || '120+';
    const retencao = sanitizeText(b.indice_retencao, 40) || '98%';
    const anos = sanitizeText(b.anos_em_ti, 40) || '12 anos';
    const clientes = sanitizeText(b.clientes_atendidos, 40) || '45+';

    try {
      await ensureSchema();
      const upd = await query(
        `INSERT INTO admin_metricas (id, projetos_entregues, indice_retencao, anos_em_ti, clientes_atendidos, atualizado_em)
         VALUES (1, $1, $2, $3, $4, NOW())
         ON CONFLICT (id) DO UPDATE SET
           projetos_entregues = EXCLUDED.projetos_entregues,
           indice_retencao = EXCLUDED.indice_retencao,
           anos_em_ti = EXCLUDED.anos_em_ti,
           clientes_atendidos = EXCLUDED.clientes_atendidos,
           atualizado_em = NOW()
         RETURNING *`,
        [projetos, retencao, anos, clientes]
      );
      return res.json({ ok: true, metricas: formatMetricas(upd.rows[0]) });
    } catch (err) {
      console.error('[admin] metricas update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível guardar as métricas.' });
    }
  });

  // CRUD for admin_canais (managers only)
  app.post('/api/admin/canais', requirePgAdmin, async (req, res) => {
    const b = req.body || {};
    const tipoRaw = String(b.tipo || 'outro').trim().toLowerCase();
    const tipo = ALLOWED_CANAL_TYPES.has(tipoRaw) ? tipoRaw : 'outro';
    const nome = sanitizeText(b.nome, 100);
    const valor = sanitizeSafeUrlOrHandle(b.valor, 300);
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);
    const ativo = b.ativo !== false;

    if (nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do canal.' });
    }
    if (!valor) {
      return res.status(400).json({ ok: false, error: 'Informe um link válido (https://, mailto: ou tel:).' });
    }

    try {
      await ensureSchema();
      const ins = await query(
        `INSERT INTO admin_canais (tipo, nome, valor, ordem, ativo)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [tipo, nome, valor, ordem, ativo]
      );
      return res.status(201).json({ ok: true, canal: formatCanal(ins.rows[0]) });
    } catch (err) {
      console.error('[admin] canal create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o canal.' });
    }
  });

  app.patch('/api/admin/canais/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    const b = req.body || {};
    const tipoRaw = b.tipo !== undefined ? String(b.tipo).trim().toLowerCase() : null;
    const tipo = tipoRaw !== null ? (ALLOWED_CANAL_TYPES.has(tipoRaw) ? tipoRaw : 'outro') : null;
    const nome = b.nome !== undefined ? sanitizeText(b.nome, 100) : null;
    const hasValor = b.valor !== undefined;
    const valor = hasValor ? sanitizeSafeUrlOrHandle(b.valor, 300) : null;
    if (hasValor && !valor) {
      return res.status(400).json({ ok: false, error: 'Informe um link válido (https://, mailto: ou tel:).' });
    }
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;
    const ativo = b.ativo !== undefined ? Boolean(b.ativo) : null;

    try {
      const upd = await query(
        `UPDATE admin_canais
         SET
           tipo = COALESCE($1, tipo),
           nome = COALESCE($2, nome),
           valor = COALESCE($3, valor),
           ordem = COALESCE($4, ordem),
           ativo = COALESCE($5, ativo),
           atualizado_em = NOW()
         WHERE id = $6
         RETURNING *`,
        [tipo, nome, valor, ordem, ativo, id]
      );
      if (upd.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Canal não encontrado.' });
      }
      return res.json({ ok: true, canal: formatCanal(upd.rows[0]) });
    } catch (err) {
      console.error('[admin] canal update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o canal.' });
    }
  });

  app.delete('/api/admin/canais/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    try {
      const del = await query('DELETE FROM admin_canais WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Canal não encontrado.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[admin] canal delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível remover o canal.' });
    }
  });

  // CRUD for admin_testemunhas (managers only) — photo upload via multer -> <=100KB -> R2 -> SQL
  app.post('/api/admin/testemunhas', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const b = req.body || {};
    const autorNome = sanitizeText(b.autor_nome, 120);
    const autorCargo = sanitizeText(b.autor_cargo, 140);
    const empresa = sanitizeText(b.empresa, 160);
    const localizacao = sanitizeText(b.localizacao, 120) || 'Bissau, Guiné-Bissau';
    const texto = sanitizeText(b.texto, 1200);
    const avaliacao = sanitizeInt(b.avaliacao, 5, 1, 5);
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);
    const ativo = parseBoolField(b.ativo, true);

    if (autorNome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do autor.' });
    }
    if (texto.length < 10) {
      return res.status(400).json({ ok: false, error: 'Escreva o texto do testemunho (mín. 10 caracteres).' });
    }

    let uploadedPhoto = null;
    try {
      await ensureSchema();

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. O testemunho não foi guardado.',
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
          uploadedPhoto = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'testimonials',
          });
        } catch (r2Err) {
          console.error('[admin] R2 testimonial upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a imagem para o Cloudflare R2. O testemunho não foi guardado.',
          });
        }
      }

      const fotoUrl = uploadedPhoto ? uploadedPhoto.url : '';

      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO admin_testemunhas (
             autor_nome, autor_cargo, empresa, localizacao, texto, avaliacao, foto_url, ordem, ativo
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING *`,
          [autorNome, autorCargo, empresa, localizacao, texto, avaliacao, fotoUrl, ordem, ativo]
        );
        return formatTestemunha(ins.rows[0]);
      });

      return res.status(201).json({ ok: true, testemunha: created });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] testemunha create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o testemunho.' });
    }
  });

  app.patch('/api/admin/testemunhas/:id', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    const b = req.body || {};
    const autorNome = b.autor_nome !== undefined ? sanitizeText(b.autor_nome, 120) : null;
    const autorCargo = b.autor_cargo !== undefined ? sanitizeText(b.autor_cargo, 140) : null;
    const empresa = b.empresa !== undefined ? sanitizeText(b.empresa, 160) : null;
    const localizacao = b.localizacao !== undefined ? sanitizeText(b.localizacao, 120) : null;
    const texto = b.texto !== undefined ? sanitizeText(b.texto, 1200) : null;
    const avaliacao = b.avaliacao !== undefined ? sanitizeInt(b.avaliacao, 5, 1, 5) : null;
    const removerFoto = parseBoolField(b.remover_foto, false);
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;
    const ativo = b.ativo !== undefined ? parseBoolField(b.ativo, true) : null;

    if (autorNome !== null && autorNome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do autor.' });
    }
    if (texto !== null && texto.length < 10) {
      return res.status(400).json({ ok: false, error: 'Escreva o texto do testemunho (mín. 10 caracteres).' });
    }

    let uploadedPhoto = null;
    let previousFotoUrl = '';
    try {
      const existing = await query('SELECT id, foto_url FROM admin_testemunhas WHERE id = $1 LIMIT 1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Testemunho não encontrado.' });
      }
      previousFotoUrl = existing.rows[0].foto_url || '';

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. A foto não foi atualizada.',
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
          uploadedPhoto = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'testimonials',
          });
        } catch (r2Err) {
          console.error('[admin] R2 testimonial update upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a imagem para o Cloudflare R2. Nenhuma alteração foi guardada.',
          });
        }
      }

      const shouldChangeFoto = Boolean(uploadedPhoto) || removerFoto;
      const nextFotoUrl = uploadedPhoto ? uploadedPhoto.url : (removerFoto ? '' : null);

      const updated = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE admin_testemunhas
           SET
             autor_nome = COALESCE($1, autor_nome),
             autor_cargo = COALESCE($2, autor_cargo),
             empresa = COALESCE($3, empresa),
             localizacao = COALESCE($4, localizacao),
             texto = COALESCE($5, texto),
             avaliacao = COALESCE($6, avaliacao),
             foto_url = CASE WHEN $7::boolean THEN $8 ELSE foto_url END,
             ordem = COALESCE($9, ordem),
             ativo = COALESCE($10, ativo),
             atualizado_em = NOW()
           WHERE id = $11
           RETURNING *`,
          [autorNome, autorCargo, empresa, localizacao, texto, avaliacao, shouldChangeFoto, nextFotoUrl, ordem, ativo, id]
        );
        return upd.rows[0] ? formatTestemunha(upd.rows[0]) : null;
      });

      if (!updated) {
        if (uploadedPhoto && uploadedPhoto.key) {
          deleteObjectByKey(uploadedPhoto.key).catch(() => {});
        }
        return res.status(404).json({ ok: false, error: 'Testemunho não encontrado.' });
      }

      if (shouldChangeFoto && previousFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(previousFotoUrl);
        if (oldKey && (!uploadedPhoto || oldKey !== uploadedPhoto.key)) {
          deleteObjectByKey(oldKey).catch(() => {});
        }
      }

      return res.json({ ok: true, testemunha: updated });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] testemunha update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o testemunho.' });
    }
  });

  app.delete('/api/admin/testemunhas/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    try {
      const del = await query('DELETE FROM admin_testemunhas WHERE id = $1 RETURNING id, foto_url', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Testemunho não encontrado.' });
      }
      const oldKey = extractKeyFromPublicUrl(del.rows[0].foto_url || '');
      if (oldKey) {
        deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[admin] testemunha delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível remover o testemunho.' });
    }
  });

  // Public read-only endpoint for /galerias (published memories ordered by year desc, date desc)
  app.get('/api/public/memorias', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados não configurada.' });
    }
    try {
      await ensureSchema();
      const anoParam = String(req.query.ano || '').trim();
      let result;
      if (/^\d{4}$/.test(anoParam)) {
        result = await query(
          `SELECT id, ano, TO_CHAR(data_publicacao, 'YYYY-MM-DD') AS data_publicacao,
                  titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado
           FROM admin_memorias
           WHERE estado = 'Publicado' AND ano = $1
           ORDER BY ano DESC, data_publicacao DESC, id DESC`,
          [Number.parseInt(anoParam, 10)]
        );
      } else {
        result = await query(
          `SELECT id, ano, TO_CHAR(data_publicacao, 'YYYY-MM-DD') AS data_publicacao,
                  titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado
           FROM admin_memorias
           WHERE estado = 'Publicado'
           ORDER BY ano DESC, data_publicacao DESC, id DESC`
        );
      }
      return res.json({ ok: true, memorias: result.rows.map(formatMemoria) });
    } catch (err) {
      console.error('[admin] public memorias error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar as memórias.' });
    }
  });

  // Authenticated Dashboard read endpoint (includes drafts)
  app.get('/api/admin/memorias', requirePgAuth, async (req, res) => {
    try {
      await ensureSchema();
      const result = await query(
        `SELECT id, ano, TO_CHAR(data_publicacao, 'YYYY-MM-DD') AS data_publicacao,
                titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado
         FROM admin_memorias
         ORDER BY ano DESC, data_publicacao DESC, id DESC`
      );
      return res.json({ ok: true, memorias: result.rows.map(formatMemoria) });
    } catch (err) {
      console.error('[admin] admin memorias read error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar as memórias.' });
    }
  });

  // Create memory (photo uploaded via multer -> <=100KB WebP -> Cloudflare R2 -> PostgreSQL)
  app.post('/api/admin/memorias', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const b = req.body || {};
    const currentYear = new Date().getFullYear();
    const ano = sanitizeInt(b.ano, currentYear, 1990, 2100);
    const dataPublicacao = sanitizeDate(b.data_publicacao) || new Date().toISOString().slice(0, 10);
    const titulo = sanitizeText(b.titulo, 160);
    const rawTipo = sanitizeText(b.tipo, 60);
    const tipo = ALLOWED_MEMORIA_TIPOS.has(rawTipo) ? rawTipo : 'Evento';
    const localizacao = sanitizeText(b.localizacao, 120) || 'Bissau, Guiné-Bissau';
    const descricao = sanitizeText(b.descricao, 2000);
    const textoAlternativo = sanitizeText(b.texto_alternativo, 220) || titulo;
    const estado = b.estado === 'Rascunho' ? 'Rascunho' : 'Publicado';

    if (titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título do evento / memória.' });
    }
    if (descricao.length < 4) {
      return res.status(400).json({ ok: false, error: 'Escreva uma descrição para esta memória.' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ ok: false, error: 'Carregue uma fotografia para registar a memória.' });
    }

    let uploadedPhoto = null;
    try {
      await ensureSchema();
      if (!isR2Configured()) {
        return res.status(503).json({
          ok: false,
          error: 'Armazenamento Cloudflare R2 não está configurado. A memória não foi guardada.',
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
        uploadedPhoto = await uploadImageBuffer({
          buffer: compressed.buffer,
          mime: compressed.mime,
          ext: compressed.ext,
          folder: 'gallery',
        });
      } catch (r2Err) {
        console.error('[admin] R2 memoria upload failed:', r2Err.message);
        return res.status(502).json({
          ok: false,
          error: 'Falha ao enviar a imagem para o Cloudflare R2. A memória não foi guardada.',
        });
      }

      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO admin_memorias (
             ano, data_publicacao, titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, ano, TO_CHAR(data_publicacao, 'YYYY-MM-DD') AS data_publicacao,
                     titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado`,
          [ano, dataPublicacao, titulo, tipo, localizacao, descricao, uploadedPhoto.url, textoAlternativo, estado]
        );
        return formatMemoria(ins.rows[0]);
      });

      return res.status(201).json({ ok: true, memoria: created });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 memoria rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] memoria create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível guardar a memória.' });
    }
  });

  // Update memory (optional new photo uploaded strictly to R2 <=100KB before SQL commit)
  app.patch('/api/admin/memorias/:id', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    const b = req.body || {};
    const ano = b.ano !== undefined ? sanitizeInt(b.ano, new Date().getFullYear(), 1990, 2100) : null;
    const dataPublicacao = b.data_publicacao !== undefined ? sanitizeDate(b.data_publicacao) : null;
    const titulo = b.titulo !== undefined ? sanitizeText(b.titulo, 160) : null;
    const rawTipo = b.tipo !== undefined ? sanitizeText(b.tipo, 60) : null;
    const tipo = rawTipo !== null ? (ALLOWED_MEMORIA_TIPOS.has(rawTipo) ? rawTipo : 'Evento') : null;
    const localizacao = b.localizacao !== undefined ? sanitizeText(b.localizacao, 120) : null;
    const descricao = b.descricao !== undefined ? sanitizeText(b.descricao, 2000) : null;
    const textoAlternativo = b.texto_alternativo !== undefined ? sanitizeText(b.texto_alternativo, 220) : null;
    const estado = b.estado !== undefined ? (b.estado === 'Rascunho' ? 'Rascunho' : 'Publicado') : null;

    if (titulo !== null && titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título do evento / memória.' });
    }
    if (descricao !== null && descricao.length < 4) {
      return res.status(400).json({ ok: false, error: 'Escreva uma descrição para esta memória.' });
    }

    let uploadedPhoto = null;
    let previousFotoUrl = '';
    try {
      const existing = await query('SELECT id, foto_url FROM admin_memorias WHERE id = $1 LIMIT 1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Memória não encontrada.' });
      }
      previousFotoUrl = existing.rows[0].foto_url || '';

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. A foto não foi atualizada.',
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
          uploadedPhoto = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'gallery',
          });
        } catch (r2Err) {
          console.error('[admin] R2 memoria update upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a imagem para o Cloudflare R2. Nenhuma alteração foi guardada.',
          });
        }
      }

      const nextFotoUrl = uploadedPhoto ? uploadedPhoto.url : null;
      const updated = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE admin_memorias
           SET
             ano = COALESCE($1, ano),
             data_publicacao = COALESCE($2::date, data_publicacao),
             titulo = COALESCE($3, titulo),
             tipo = COALESCE($4, tipo),
             localizacao = COALESCE($5, localizacao),
             descricao = COALESCE($6, descricao),
             foto_url = COALESCE($7, foto_url),
             texto_alternativo = COALESCE($8, texto_alternativo),
             estado = COALESCE($9, estado),
             atualizado_em = NOW()
           WHERE id = $10
           RETURNING id, ano, TO_CHAR(data_publicacao, 'YYYY-MM-DD') AS data_publicacao,
                     titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado`,
          [ano, dataPublicacao, titulo, tipo, localizacao, descricao, nextFotoUrl, textoAlternativo, estado, id]
        );
        return upd.rows[0] ? formatMemoria(upd.rows[0]) : null;
      });

      if (!updated) {
        if (uploadedPhoto && uploadedPhoto.key) {
          deleteObjectByKey(uploadedPhoto.key).catch(() => {});
        }
        return res.status(404).json({ ok: false, error: 'Memória não encontrada.' });
      }

      if (uploadedPhoto && previousFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(previousFotoUrl);
        if (oldKey && oldKey !== uploadedPhoto.key) {
          deleteObjectByKey(oldKey).catch(() => {});
        }
      }

      return res.json({ ok: true, memoria: updated });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 memoria rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] memoria update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar a memória.' });
    }
  });

  app.delete('/api/admin/memorias/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    try {
      const del = await query('DELETE FROM admin_memorias WHERE id = $1 RETURNING id, foto_url', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Memória não encontrada.' });
      }
      const oldKey = extractKeyFromPublicUrl(del.rows[0].foto_url || '');
      if (oldKey) {
        deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[admin] memoria delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível remover a memória.' });
    }
  });

  // Public read-only endpoint for /projetos and home showcase (excludes Rascunho)
  app.get('/api/public/projetos', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados não configurada.' });
    }
    try {
      await ensureSchema();
      const estadoParam = sanitizeText(req.query.estado, 20);
      let result;
      if (estadoParam === 'Publicado' || estadoParam === 'Em curso') {
        result = await query(
          `SELECT * FROM projetos
           WHERE estado = $1
           ORDER BY ordem ASC, ano DESC, id DESC`,
          [estadoParam]
        );
      } else {
        result = await query(
          `SELECT * FROM projetos
           WHERE estado IN ('Publicado', 'Em curso')
           ORDER BY ordem ASC, ano DESC, id DESC`
        );
      }
      return res.json({ ok: true, projetos: result.rows.map(formatProjeto) });
    } catch (err) {
      console.error('[admin] public projetos error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os projetos.' });
    }
  });

  // Authenticated Dashboard read endpoint (includes Rascunho)
  app.get('/api/admin/projetos', requirePgAuth, async (req, res) => {
    try {
      await ensureSchema();
      const result = await query(
        `SELECT * FROM projetos
         ORDER BY ordem ASC, ano DESC, id DESC`
      );
      return res.json({ ok: true, projetos: result.rows.map(formatProjeto) });
    } catch (err) {
      console.error('[admin] admin projetos read error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os projetos.' });
    }
  });

  // Create project (optional photo uploaded via multer -> <=100KB WebP -> R2 -> PostgreSQL)
  app.post('/api/admin/projetos', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const b = req.body || {};
    const currentYear = new Date().getFullYear();
    const nome = sanitizeText(b.nome, 120);
    const titulo = sanitizeText(b.titulo, 180);
    const categoria = sanitizeText(b.categoria, 80) || 'Software';
    const rawEstado = sanitizeText(b.estado, 20);
    const estado = ALLOWED_PROJETO_ESTADOS.has(rawEstado) ? rawEstado : 'Publicado';
    const ano = sanitizeInt(b.ano, currentYear, 1990, 2100);
    const cliente = sanitizeText(b.cliente, 160);
    const resumo = sanitizeText(b.resumo, 2000);
    const desafio = sanitizeText(b.desafio, 2000);
    const solucao = sanitizeText(b.solucao, 2000);
    const resultados = parseOutcomesList(b.resultados !== undefined ? b.resultados : b.resultados_texto);
    const rawLink = String(b.link_url ?? '').trim();
    const linkUrl = rawLink ? sanitizeHttpUrl(rawLink, 500) : '';
    const linkLabel = sanitizeText(b.link_label, 100);
    const fotoAlt = sanitizeText(b.foto_alt, 220) || titulo || nome;
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);

    if (nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do projeto.' });
    }
    if (titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título / subtítulo do projeto.' });
    }
    if (rawLink && !linkUrl) {
      return res.status(400).json({ ok: false, error: 'O link do projeto deve começar com https:// ou http://.' });
    }

    let uploadedPhoto = null;
    try {
      await ensureSchema();

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. O projeto não foi guardado.',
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
          uploadedPhoto = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'projects',
          });
        } catch (r2Err) {
          console.error('[admin] R2 projeto upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a imagem para o Cloudflare R2. O projeto não foi guardado.',
          });
        }
      }

      const fotoUrl = uploadedPhoto ? uploadedPhoto.url : '';
      const slug = slugifyProjeto(nome);

      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO projetos (
             slug, nome, titulo, categoria, estado, ano, cliente,
             resumo, desafio, solucao, resultados, link_url, link_label,
             foto_url, foto_alt, ordem
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16)
           RETURNING *`,
          [
            slug, nome, titulo, categoria, estado, ano, cliente,
            resumo, desafio, solucao, JSON.stringify(resultados),
            linkUrl, linkLabel, fotoUrl, fotoAlt, ordem,
          ]
        );
        return formatProjeto(ins.rows[0]);
      });

      return res.status(201).json({ ok: true, projeto: created });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 projeto rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] projeto create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o projeto.' });
    }
  });

  // Update project (optional new photo uploaded strictly to R2 <=100KB before SQL commit)
  app.patch('/api/admin/projetos/:id', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    const b = req.body || {};
    const nome = b.nome !== undefined ? sanitizeText(b.nome, 120) : null;
    const titulo = b.titulo !== undefined ? sanitizeText(b.titulo, 180) : null;
    const categoria = b.categoria !== undefined ? sanitizeText(b.categoria, 80) : null;
    const rawEstado = b.estado !== undefined ? sanitizeText(b.estado, 20) : null;
    const estado = rawEstado !== null ? (ALLOWED_PROJETO_ESTADOS.has(rawEstado) ? rawEstado : 'Publicado') : null;
    const ano = b.ano !== undefined ? sanitizeInt(b.ano, new Date().getFullYear(), 1990, 2100) : null;
    const cliente = b.cliente !== undefined ? sanitizeText(b.cliente, 160) : null;
    const resumo = b.resumo !== undefined ? sanitizeText(b.resumo, 2000) : null;
    const desafio = b.desafio !== undefined ? sanitizeText(b.desafio, 2000) : null;
    const solucao = b.solucao !== undefined ? sanitizeText(b.solucao, 2000) : null;
    const hasResultados = b.resultados !== undefined || b.resultados_texto !== undefined;
    const resultadosJson = hasResultados
      ? JSON.stringify(parseOutcomesList(b.resultados !== undefined ? b.resultados : b.resultados_texto))
      : null;
    const hasLink = b.link_url !== undefined;
    const rawLink = hasLink ? String(b.link_url ?? '').trim() : '';
    const linkUrl = hasLink ? (rawLink ? sanitizeHttpUrl(rawLink, 500) : '') : null;
    const linkLabel = b.link_label !== undefined ? sanitizeText(b.link_label, 100) : null;
    const fotoAlt = b.foto_alt !== undefined ? sanitizeText(b.foto_alt, 220) : null;
    const removerFoto = parseBoolField(b.remover_foto, false);
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;

    if (nome !== null && nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do projeto.' });
    }
    if (titulo !== null && titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título / subtítulo do projeto.' });
    }
    if (hasLink && rawLink && !linkUrl) {
      return res.status(400).json({ ok: false, error: 'O link do projeto deve começar com https:// ou http://.' });
    }

    let uploadedPhoto = null;
    let previousFotoUrl = '';
    try {
      const existing = await query('SELECT id, foto_url FROM projetos WHERE id = $1 LIMIT 1', [id]);
      if (existing.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Projeto não encontrado.' });
      }
      previousFotoUrl = existing.rows[0].foto_url || '';

      if (req.file && req.file.buffer) {
        if (!isR2Configured()) {
          return res.status(503).json({
            ok: false,
            error: 'Armazenamento Cloudflare R2 não está configurado. A foto não foi atualizada.',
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
          uploadedPhoto = await uploadImageBuffer({
            buffer: compressed.buffer,
            mime: compressed.mime,
            ext: compressed.ext,
            folder: 'projects',
          });
        } catch (r2Err) {
          console.error('[admin] R2 projeto update upload failed:', r2Err.message);
          return res.status(502).json({
            ok: false,
            error: 'Falha ao enviar a imagem para o Cloudflare R2. Nenhuma alteração foi guardada.',
          });
        }
      }

      const shouldChangeFoto = Boolean(uploadedPhoto) || removerFoto;
      const nextFotoUrl = uploadedPhoto ? uploadedPhoto.url : (removerFoto ? '' : null);

      const updated = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE projetos
           SET
             nome = COALESCE($1, nome),
             titulo = COALESCE($2, titulo),
             categoria = COALESCE($3, categoria),
             estado = COALESCE($4, estado),
             ano = COALESCE($5, ano),
             cliente = COALESCE($6, cliente),
             resumo = COALESCE($7, resumo),
             desafio = COALESCE($8, desafio),
             solucao = COALESCE($9, solucao),
             resultados = COALESCE($10::jsonb, resultados),
             link_url = COALESCE($11, link_url),
             link_label = COALESCE($12, link_label),
             foto_url = CASE WHEN $13::boolean THEN $14 ELSE foto_url END,
             foto_alt = COALESCE($15, foto_alt),
             ordem = COALESCE($16, ordem),
             atualizado_em = NOW()
           WHERE id = $17
           RETURNING *`,
          [
            nome, titulo, categoria, estado, ano, cliente,
            resumo, desafio, solucao, resultadosJson,
            linkUrl, linkLabel, shouldChangeFoto, nextFotoUrl, fotoAlt, ordem, id,
          ]
        );
        return upd.rows[0] ? formatProjeto(upd.rows[0]) : null;
      });

      if (!updated) {
        if (uploadedPhoto && uploadedPhoto.key) {
          deleteObjectByKey(uploadedPhoto.key).catch(() => {});
        }
        return res.status(404).json({ ok: false, error: 'Projeto não encontrado.' });
      }

      if (shouldChangeFoto && previousFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(previousFotoUrl);
        if (oldKey && (!uploadedPhoto || oldKey !== uploadedPhoto.key)) {
          deleteObjectByKey(oldKey).catch(() => {});
        }
      }

      return res.json({ ok: true, projeto: updated });
    } catch (err) {
      if (uploadedPhoto && uploadedPhoto.key) {
        deleteObjectByKey(uploadedPhoto.key).catch((delErr) => {
          console.error('[admin] R2 projeto rollback delete failed:', delErr.message);
        });
      }
      console.error('[admin] projeto update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o projeto.' });
    }
  });

  app.delete('/api/admin/projetos/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    try {
      const del = await query('DELETE FROM projetos WHERE id = $1 RETURNING id, foto_url', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Projeto não encontrado.' });
      }
      const oldKey = extractKeyFromPublicUrl(del.rows[0].foto_url || '');
      if (oldKey) {
        deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[admin] projeto delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível remover o projeto.' });
    }
  });

  // ── Notifications (admin_notificacoes) ─────────────────────────────
  function formatNotificacao(row) {
    return {
      id: String(row.id),
      type: row.tipo,
      activityType: row.categoria_atividade || '',
      title: row.titulo,
      senderName: row.remetente_nome || '',
      senderEmail: row.remetente_email || '',
      senderPhone: row.remetente_telefone || '',
      company: row.empresa || '',
      service: row.servico || '',
      message: row.mensagem || '',
      reference: row.referencia || '',
      ip: row.ip_origem || '',
      method: row.metodo_http || '',
      route: row.rota || '',
      status: row.estado,
      createdAt: row.criado_em instanceof Date ? row.criado_em.toISOString() : String(row.criado_em || ''),
      updatedAt: row.atualizado_em instanceof Date ? row.atualizado_em.toISOString() : String(row.atualizado_em || ''),
    };
  }

  app.get('/api/admin/notificacoes', requirePgStaff, async (req, res) => {
    try {
      const result = await query(
        `SELECT id, tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
                empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado, criado_em, atualizado_em
         FROM admin_notificacoes
         ORDER BY criado_em DESC, id DESC
         LIMIT 200`
      );
      return res.json({ ok: true, notificacoes: result.rows.map(formatNotificacao) });
    } catch (err) {
      console.error('[admin] notificacoes list error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar as notificações.' });
    }
  });

  app.post('/api/admin/notificacoes', requirePgAdmin, async (req, res) => {
    const titulo = sanitizeText(req.body && req.body.titulo, 180);
    const mensagem = sanitizeText(req.body && req.body.mensagem, 2500);
    if (titulo.length < 2 || mensagem.length < 2) {
      return res.status(400).json({ ok: false, error: 'Preencha o assunto e a mensagem do aviso.' });
    }
    const senderName = sanitizeText(
      (req.pgUser && req.pgUser.entidade && req.pgUser.entidade.nome_completo) ||
        (req.pgUser && req.pgUser.email) ||
        'Controlador Geral',
      120
    );
    const senderEmail = sanitizeText((req.pgUser && req.pgUser.email) || '', 160);
    const senderIp = getClientIp(req);
    try {
      const ins = await query(
        `INSERT INTO admin_notificacoes (
           tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
           empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado
         )
         VALUES ('system', 'Aviso Interno', $1, $2, $3, '', 'GSTech', 'Aviso Interno', $4, '', $5, 'POST', '/api/admin/notificacoes', 'new')
         RETURNING id, tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
                   empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado, criado_em, atualizado_em`,
        [titulo, senderName, senderEmail, mensagem, senderIp]
      );
      const row = ins.rows[0];
      const refCode = `SYS-${row.id}`;
      await query('UPDATE admin_notificacoes SET referencia = $1 WHERE id = $2', [refCode, row.id]);
      row.referencia = refCode;
      return res.status(201).json({ ok: true, notificacao: formatNotificacao(row) });
    } catch (err) {
      console.error('[admin] notificacao create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível publicar o aviso interno.' });
    }
  });

  app.patch('/api/admin/notificacoes/marcar-todas-lidas', requirePgAdmin, async (req, res) => {
    try {
      const upd = await query(
        `UPDATE admin_notificacoes
         SET estado = 'read', atualizado_em = NOW()
         WHERE estado = 'new'`
      );
      return res.json({ ok: true, updated: upd.rowCount || 0 });
    } catch (err) {
      console.error('[admin] notificacoes mark-all error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar as notificações.' });
    }
  });

  app.patch('/api/admin/notificacoes/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    const estado = sanitizeText(req.body && req.body.estado, 20);
    if (!['new', 'read', 'replied'].includes(estado)) {
      return res.status(400).json({ ok: false, error: 'Estado de notificação inválido.' });
    }
    try {
      const upd = await query(
        `UPDATE admin_notificacoes
         SET estado = $1, atualizado_em = NOW()
         WHERE id = $2
         RETURNING id, tipo, categoria_atividade, titulo, remetente_nome, remetente_email, remetente_telefone,
                   empresa, servico, mensagem, referencia, ip_origem, metodo_http, rota, estado, criado_em, atualizado_em`,
        [estado, id]
      );
      if (upd.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Notificação não encontrada.' });
      }
      return res.json({ ok: true, notificacao: formatNotificacao(upd.rows[0]) });
    } catch (err) {
      console.error('[admin] notificacao update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar a notificação.' });
    }
  });

  app.delete('/api/admin/notificacoes/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) {
      return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    }
    try {
      const del = await query('DELETE FROM admin_notificacoes WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) {
        return res.status(404).json({ ok: false, error: 'Notificação não encontrada.' });
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[admin] notificacao delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível eliminar a notificação.' });
    }
  });
}

module.exports = {
  registerAdminRoutes,
};
