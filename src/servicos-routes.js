'use strict';

const { isDatabaseConfigured, ensureSchema, query, withTransaction } = require('./db');
const { requirePgAuth, requirePgAdmin } = require('./auth-pg');
const {
  isR2Configured,
  uploadImageBuffer,
  deleteObjectByKey,
  extractKeyFromPublicUrl,
} = require('./r2');
const { uploadSingleImage, compressImageToMax100KB } = require('./image-upload');

const ALLOWED_BILLING = new Set(['one-time', 'recurring', 'custom']);
const ALLOWED_ESTADOS = new Set(['Publicado', 'Rascunho']);

function sanitizeText(value, maxLen = 200) {
  return String(value ?? '').trim().slice(0, maxLen);
}

function sanitizeInt(value, fallback = 0, min = 0, max = 999999999) {
  const n = Number.parseInt(String(value ?? fallback).replace(/[^\d-]/g, ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseBool(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === 'nao') return false;
  if (s === 'true' || s === '1' || s === 'yes' || s === 'sim') return true;
  return fallback;
}

function sanitizeSafeExternalUrl(value, maxLen = 500) {
  const s = String(value ?? '').trim().slice(0, maxLen);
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

function parseLinesList(raw, maxItems = 20, maxLen = 240) {
  if (Array.isArray(raw)) {
    return raw.map((x) => sanitizeText(x, maxLen)).filter(Boolean).slice(0, maxItems);
  }
  const s = String(raw ?? '').trim();
  if (!s) return [];
  if (s.startsWith('[')) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((x) => sanitizeText(x, maxLen)).filter(Boolean).slice(0, maxItems);
      }
    } catch {
      // fall through
    }
  }
  return s
    .split(/\r?\n/)
    .map((line) => sanitizeText(line, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function parseExamplesList(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else {
    const s = String(raw ?? '').trim();
    if (!s) return [];
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) list = parsed;
      } catch {
        list = [];
      }
    } else {
      // Simple text format per line: Name | Meta | https://url | CTA
      list = s
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const parts = line.split('|').map((p) => p.trim());
          return {
            name: parts[0] || '',
            meta: parts[1] || '',
            url: parts[2] || '',
            cta: parts[3] || (parts[2] ? 'Abrir' : ''),
          };
        });
    }
  }

  return list
    .map((item) => {
      if (typeof item === 'string') {
        return { name: sanitizeText(item, 120), meta: '', url: '', cta: '' };
      }
      if (!item || typeof item !== 'object') return null;
      const name = sanitizeText(item.name, 120);
      if (!name) return null;
      const url = sanitizeSafeExternalUrl(item.url, 400);
      return {
        name,
        meta: sanitizeText(item.meta, 200),
        url,
        cta: url ? (sanitizeText(item.cta, 60) || 'Abrir') : '',
      };
    })
    .filter(Boolean)
    .slice(0, 12);
}

function slugify(value, fallback = 'item') {
  const base = String(value || fallback)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56) || fallback;
  return `${base}-${Date.now().toString(36).slice(-4)}`;
}

function formatValor(row) {
  const billing = ALLOWED_BILLING.has(row.tipo_cobranca) ? row.tipo_cobranca : 'one-time';
  const funcionalidades = Array.isArray(row.funcionalidades)
    ? row.funcionalidades.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  return {
    id: String(row.id),
    sub_servico_id: String(row.sub_servico_id),
    slug: row.slug || String(row.id),
    tag: row.tag || '',
    nome: row.nome || '',
    name: row.nome || '',
    subtitulo: row.subtitulo || '',
    subtitle: row.subtitulo || '',
    tipo_cobranca: billing,
    billingType: billing,
    preco: Number(row.preco || 0),
    price: Number(row.preco || 0),
    preco_mensal: Number(row.preco_mensal || 0),
    monthlyPrice: Number(row.preco_mensal || 0),
    preco_anual: Number(row.preco_anual || 0),
    annualPrice: Number(row.preco_anual || 0),
    preco_texto: row.preco_texto || '',
    priceLabel: row.preco_texto || '',
    periodo_label: row.periodo_label || '',
    periodLabel: row.periodo_label || '',
    destaque: Boolean(row.destaque),
    featured: Boolean(row.destaque),
    cta_texto: row.cta_texto || 'Pedir proposta',
    ctaLabel: row.cta_texto || 'Pedir proposta',
    funcionalidades,
    features: funcionalidades,
    ordem: Number(row.ordem || 0),
    ativo: Boolean(row.ativo),
  };
}

function formatSub(row, valores = []) {
  const entregaveis = Array.isArray(row.entregaveis)
    ? row.entregaveis.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const exemplos = Array.isArray(row.exemplos) ? row.exemplos : [];
  const galeria = Array.isArray(row.galeria) ? row.galeria : [];
  const estado = row.estado === 'Rascunho' ? 'Rascunho' : 'Publicado';
  return {
    id: String(row.id),
    servico_id: String(row.servico_id),
    slug: row.slug || String(row.id),
    numero: row.numero || '01',
    number: row.numero || '01',
    titulo: row.titulo || '',
    title: row.titulo || '',
    resumo_curto: row.resumo_curto || '',
    shortDesc: row.resumo_curto || '',
    descricao_completa: row.descricao_completa || '',
    fullDesc: row.descricao_completa || '',
    tag_resumo: row.tag_resumo || '',
    summaryTag: row.tag_resumo || '',
    preco_label: row.preco_label || '',
    priceLabel: row.preco_label || '',
    entregaveis,
    deliverables: entregaveis,
    exemplos,
    examples: exemplos,
    galeria,
    gallery: galeria,
    foto_url: row.foto_url || '',
    image: row.foto_url || '',
    foto_alt: row.foto_alt || '',
    imageAlt: row.foto_alt || row.titulo || '',
    estado,
    status: estado,
    ordem: Number(row.ordem || 0),
    valores,
    plans: valores,
  };
}

function formatServico(row, subservicos = []) {
  const entregaveis = Array.isArray(row.entregaveis)
    ? row.entregaveis.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const estado = row.estado === 'Rascunho' ? 'Rascunho' : 'Publicado';

  // Home page flip photos: pick first 2 photos from subservices belonging to this service
  const subPhotos = subservicos
    .filter((sub) => sub.estado === 'Publicado' && sub.foto_url)
    .slice(0, 2);
  const fallbackPhoto = row.foto_url || '';
  const frontImg = subPhotos[0] ? subPhotos[0].foto_url : fallbackPhoto;
  const frontAlt = subPhotos[0] ? (subPhotos[0].foto_alt || subPhotos[0].titulo) : (row.foto_alt || row.titulo);
  const backImg = subPhotos[1] ? subPhotos[1].foto_url : '';
  const backAlt = subPhotos[1] ? (subPhotos[1].foto_alt || subPhotos[1].titulo) : '';

  return {
    id: String(row.id),
    slug: row.slug || String(row.id),
    plan_group: row.plan_group || row.slug || String(row.id),
    planGroup: row.plan_group || row.slug || String(row.id),
    numero: row.numero || '01',
    number: row.numero || '01',
    categoria: row.categoria || '',
    category: row.categoria || '',
    label: row.categoria || row.titulo || '',
    titulo: row.titulo || '',
    title: row.titulo || '',
    resumo_curto: row.resumo_curto || '',
    shortDesc: row.resumo_curto || '',
    descricao_completa: row.descricao_completa || '',
    fullDesc: row.descricao_completa || '',
    nota_planos: row.nota_planos || '',
    note: row.nota_planos || '',
    entregaveis,
    deliverables: entregaveis,
    foto_url: row.foto_url || '',
    image: frontImg,
    imageAlt: frontAlt,
    hoverImage: backImg,
    hoverImageAlt: backAlt,
    destaque_largo: Boolean(row.destaque_largo),
    featuredWide: Boolean(row.destaque_largo),
    estado,
    status: estado,
    ordem: Number(row.ordem || 0),
    subservicos,
    subservices: subservicos,
  };
}

async function fetchServicesTree({ onlyPublic = false } = {}) {
  await ensureSchema();
  const [svcRes, subRes, valRes] = await Promise.all([
    query(
      onlyPublic
        ? `SELECT * FROM servicos WHERE estado = 'Publicado' ORDER BY ordem ASC, id ASC`
        : `SELECT * FROM servicos ORDER BY ordem ASC, id ASC`
    ),
    query(
      onlyPublic
        ? `SELECT * FROM servicos_sub WHERE estado = 'Publicado' ORDER BY ordem ASC, id ASC`
        : `SELECT * FROM servicos_sub ORDER BY ordem ASC, id ASC`
    ),
    query(
      onlyPublic
        ? `SELECT * FROM servicos_valores WHERE ativo = TRUE ORDER BY ordem ASC, id ASC`
        : `SELECT * FROM servicos_valores ORDER BY ordem ASC, id ASC`
    ),
  ]);

  const valoresBySub = new Map();
  const flatValores = valRes.rows.map(formatValor);
  for (const v of flatValores) {
    if (!valoresBySub.has(v.sub_servico_id)) valoresBySub.set(v.sub_servico_id, []);
    valoresBySub.get(v.sub_servico_id).push(v);
  }

  const subsBySvc = new Map();
  const flatSubs = subRes.rows.map((r) => formatSub(r, valoresBySub.get(String(r.id)) || []));
  for (const s of flatSubs) {
    if (!subsBySvc.has(s.servico_id)) subsBySvc.set(s.servico_id, []);
    subsBySvc.get(s.servico_id).push(s);
  }

  const servicos = svcRes.rows.map((r) => formatServico(r, subsBySvc.get(String(r.id)) || []));
  return { servicos, subservicos: flatSubs, valores: flatValores };
}

async function processAndUploadPhoto(file) {
  if (!file || !file.buffer) return { uploaded: null, error: null };
  if (!isR2Configured()) {
    return {
      uploaded: null,
      error: { status: 503, message: 'Armazenamento Cloudflare R2 não está configurado. Nenhuma alteração foi guardada.' },
    };
  }
  let compressed;
  try {
    compressed = await compressImageToMax100KB(file.buffer);
  } catch (imgErr) {
    return {
      uploaded: null,
      error: { status: imgErr.statusCode || 400, message: imgErr.message || 'Não foi possível comprimir a imagem para até 100 KB.' },
    };
  }
  try {
    const uploaded = await uploadImageBuffer({
      buffer: compressed.buffer,
      mime: compressed.mime,
      ext: compressed.ext,
      folder: 'services',
    });
    return { uploaded, error: null };
  } catch (r2Err) {
    console.error('[servicos] R2 upload failed:', r2Err.message);
    return {
      uploaded: null,
      error: { status: 502, message: 'Falha ao enviar a imagem para o Cloudflare R2. Nenhuma alteração foi guardada.' },
    };
  }
}

function registerServicosRoutes(app) {
  // Public endpoint for Home (/), /servicos, and /planos
  app.get('/api/public/servicos', async (req, res) => {
    if (!isDatabaseConfigured()) {
      return res.status(503).json({ ok: false, error: 'Base de dados não configurada.' });
    }
    try {
      const data = await fetchServicesTree({ onlyPublic: true });
      return res.json({ ok: true, servicos: data.servicos });
    } catch (err) {
      console.error('[servicos] public list error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os serviços.' });
    }
  });

  // Dashboard read endpoint (includes drafts & inactive plans)
  app.get('/api/admin/servicos', requirePgAuth, async (req, res) => {
    try {
      const data = await fetchServicesTree({ onlyPublic: false });
      return res.json({ ok: true, ...data });
    } catch (err) {
      console.error('[servicos] admin list error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível carregar os serviços.' });
    }
  });

  // ---- SERVIÇOS PRINCIPAIS (servicos) ----
  app.post('/api/admin/servicos', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const b = req.body || {};
    const numero = sanitizeText(b.numero, 10) || '01';
    const categoria = sanitizeText(b.categoria, 80);
    const titulo = sanitizeText(b.titulo, 160);
    const resumoCurto = sanitizeText(b.resumo_curto, 600);
    const descricaoCompleta = sanitizeText(b.descricao_completa, 3000);
    const notaPlanos = sanitizeText(b.nota_planos, 600);
    const entregaveis = parseLinesList(b.entregaveis !== undefined ? b.entregaveis : b.entregaveis_texto, 20, 220);
    const fotoAlt = sanitizeText(b.foto_alt, 220) || titulo;
    const destaqueLargo = parseBool(b.destaque_largo, false);
    const estado = ALLOWED_ESTADOS.has(b.estado) ? b.estado : 'Publicado';
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);

    if (categoria.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe a categoria do serviço.' });
    }
    if (titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título do serviço.' });
    }

    const { uploaded, error } = await processAndUploadPhoto(req.file);
    if (error) return res.status(error.status).json({ ok: false, error: error.message });

    try {
      await ensureSchema();
      const slug = slugify(categoria, 'servico');
      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO servicos (
             slug, plan_group, numero, categoria, titulo, resumo_curto,
             descricao_completa, nota_planos, entregaveis, foto_url, foto_alt,
             destaque_largo, estado, ordem
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14)
           RETURNING *`,
          [
            slug, slug, numero, categoria, titulo, resumoCurto,
            descricaoCompleta, notaPlanos, JSON.stringify(entregaveis),
            uploaded ? uploaded.url : '', fotoAlt, destaqueLargo, estado, ordem,
          ]
        );
        return formatServico(ins.rows[0], []);
      });
      return res.status(201).json({ ok: true, servico: created });
    } catch (err) {
      if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
      console.error('[servicos] create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o serviço.' });
    }
  });

  app.patch('/api/admin/servicos/:id', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    const b = req.body || {};
    const numero = b.numero !== undefined ? sanitizeText(b.numero, 10) : null;
    const categoria = b.categoria !== undefined ? sanitizeText(b.categoria, 80) : null;
    const titulo = b.titulo !== undefined ? sanitizeText(b.titulo, 160) : null;
    const resumoCurto = b.resumo_curto !== undefined ? sanitizeText(b.resumo_curto, 600) : null;
    const descricaoCompleta = b.descricao_completa !== undefined ? sanitizeText(b.descricao_completa, 3000) : null;
    const notaPlanos = b.nota_planos !== undefined ? sanitizeText(b.nota_planos, 600) : null;
    const hasEnt = b.entregaveis !== undefined || b.entregaveis_texto !== undefined;
    const entJson = hasEnt
      ? JSON.stringify(parseLinesList(b.entregaveis !== undefined ? b.entregaveis : b.entregaveis_texto, 20, 220))
      : null;
    const fotoAlt = b.foto_alt !== undefined ? sanitizeText(b.foto_alt, 220) : null;
    const destaqueLargo = b.destaque_largo !== undefined ? parseBool(b.destaque_largo, false) : null;
    const estado = b.estado !== undefined ? (ALLOWED_ESTADOS.has(b.estado) ? b.estado : 'Publicado') : null;
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;
    const removerFoto = parseBool(b.remover_foto, false);

    if (categoria !== null && categoria.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe a categoria do serviço.' });
    }
    if (titulo !== null && titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título do serviço.' });
    }

    let uploaded = null;
    try {
      const existing = await query('SELECT id, foto_url FROM servicos WHERE id = $1 LIMIT 1', [id]);
      if (existing.rows.length === 0) return res.status(404).json({ ok: false, error: 'Serviço não encontrado.' });
      const prevFotoUrl = existing.rows[0].foto_url || '';

      const uploadRes = await processAndUploadPhoto(req.file);
      if (uploadRes.error) return res.status(uploadRes.error.status).json({ ok: false, error: uploadRes.error.message });
      uploaded = uploadRes.uploaded;

      const shouldChangeFoto = Boolean(uploaded) || removerFoto;
      const nextFotoUrl = uploaded ? uploaded.url : (removerFoto ? '' : null);

      const updated = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE servicos
           SET
             numero = COALESCE($1, numero),
             categoria = COALESCE($2, categoria),
             titulo = COALESCE($3, titulo),
             resumo_curto = COALESCE($4, resumo_curto),
             descricao_completa = COALESCE($5, descricao_completa),
             nota_planos = COALESCE($6, nota_planos),
             entregaveis = COALESCE($7::jsonb, entregaveis),
             foto_url = CASE WHEN $8::boolean THEN $9 ELSE foto_url END,
             foto_alt = COALESCE($10, foto_alt),
             destaque_largo = COALESCE($11, destaque_largo),
             estado = COALESCE($12, estado),
             ordem = COALESCE($13, ordem),
             atualizado_em = NOW()
           WHERE id = $14
           RETURNING *`,
          [numero, categoria, titulo, resumoCurto, descricaoCompleta, notaPlanos, entJson, shouldChangeFoto, nextFotoUrl, fotoAlt, destaqueLargo, estado, ordem, id]
        );
        return upd.rows[0] || null;
      });

      if (!updated) {
        if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
        return res.status(404).json({ ok: false, error: 'Serviço não encontrado.' });
      }
      if (shouldChangeFoto && prevFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(prevFotoUrl);
        if (oldKey && (!uploaded || oldKey !== uploaded.key)) deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true, servico: formatServico(updated, []) });
    } catch (err) {
      if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
      console.error('[servicos] update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o serviço.' });
    }
  });

  app.delete('/api/admin/servicos/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    try {
      const subPhotosRes = await query('SELECT foto_url FROM servicos_sub WHERE servico_id = $1', [id]);
      const del = await query('DELETE FROM servicos WHERE id = $1 RETURNING id, foto_url', [id]);
      if (del.rows.length === 0) return res.status(404).json({ ok: false, error: 'Serviço não encontrado.' });

      const urlsToDelete = [del.rows[0].foto_url || '', ...subPhotosRes.rows.map((r) => r.foto_url || '')];
      for (const u of urlsToDelete) {
        const key = extractKeyFromPublicUrl(u);
        if (key) deleteObjectByKey(key).catch(() => {});
      }
      return res.json({ ok: true });
    } catch (err) {
      console.error('[servicos] delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível eliminar o serviço.' });
    }
  });

  // ---- SUBSERVIÇOS (servicos_sub) ----
  app.post('/api/admin/servicos-sub', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const b = req.body || {};
    const servicoId = String(b.servico_id || '').trim();
    if (!/^\d+$/.test(servicoId)) return res.status(400).json({ ok: false, error: 'Selecione o serviço principal.' });
    const numero = sanitizeText(b.numero, 10) || '01';
    const titulo = sanitizeText(b.titulo, 160);
    const resumoCurto = sanitizeText(b.resumo_curto, 600);
    const descricaoCompleta = sanitizeText(b.descricao_completa, 3000);
    const tagResumo = sanitizeText(b.tag_resumo, 140);
    const precoLabel = sanitizeText(b.preco_label, 140);
    const entregaveis = parseLinesList(b.entregaveis !== undefined ? b.entregaveis : b.entregaveis_texto, 20, 220);
    const exemplos = parseExamplesList(b.exemplos !== undefined ? b.exemplos : b.exemplos_texto);
    const fotoAlt = sanitizeText(b.foto_alt, 220) || titulo;
    const estado = ALLOWED_ESTADOS.has(b.estado) ? b.estado : 'Publicado';
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);

    if (titulo.length < 2) return res.status(400).json({ ok: false, error: 'Informe o título do subserviço.' });

    const { uploaded, error } = await processAndUploadPhoto(req.file);
    if (error) return res.status(error.status).json({ ok: false, error: error.message });

    try {
      await ensureSchema();
      const parentCheck = await query('SELECT id FROM servicos WHERE id = $1 LIMIT 1', [servicoId]);
      if (parentCheck.rows.length === 0) {
        if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
        return res.status(400).json({ ok: false, error: 'Serviço principal não encontrado.' });
      }
      const slug = slugify(titulo, 'subservico');
      const created = await withTransaction(async (client) => {
        const ins = await client.query(
          `INSERT INTO servicos_sub (
             servico_id, slug, numero, titulo, resumo_curto, descricao_completa,
             tag_resumo, preco_label, entregaveis, exemplos, foto_url, foto_alt, estado, ordem
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11, $12, $13, $14)
           RETURNING *`,
          [
            servicoId, slug, numero, titulo, resumoCurto, descricaoCompleta,
            tagResumo, precoLabel, JSON.stringify(entregaveis), JSON.stringify(exemplos),
            uploaded ? uploaded.url : '', fotoAlt, estado, ordem,
          ]
        );
        return formatSub(ins.rows[0], []);
      });
      return res.status(201).json({ ok: true, subservico: created });
    } catch (err) {
      if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
      console.error('[servicos-sub] create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o subserviço.' });
    }
  });

  app.patch('/api/admin/servicos-sub/:id', requirePgAdmin, uploadSingleImage('foto'), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    const b = req.body || {};
    const servicoId = b.servico_id !== undefined && /^\d+$/.test(String(b.servico_id)) ? String(b.servico_id) : null;
    const numero = b.numero !== undefined ? sanitizeText(b.numero, 10) : null;
    const titulo = b.titulo !== undefined ? sanitizeText(b.titulo, 160) : null;
    const resumoCurto = b.resumo_curto !== undefined ? sanitizeText(b.resumo_curto, 600) : null;
    const descricaoCompleta = b.descricao_completa !== undefined ? sanitizeText(b.descricao_completa, 3000) : null;
    const tagResumo = b.tag_resumo !== undefined ? sanitizeText(b.tag_resumo, 140) : null;
    const precoLabel = b.preco_label !== undefined ? sanitizeText(b.preco_label, 140) : null;
    const hasEnt = b.entregaveis !== undefined || b.entregaveis_texto !== undefined;
    const entJson = hasEnt
      ? JSON.stringify(parseLinesList(b.entregaveis !== undefined ? b.entregaveis : b.entregaveis_texto, 20, 220))
      : null;
    const hasEx = b.exemplos !== undefined || b.exemplos_texto !== undefined;
    const exJson = hasEx
      ? JSON.stringify(parseExamplesList(b.exemplos !== undefined ? b.exemplos : b.exemplos_texto))
      : null;
    const fotoAlt = b.foto_alt !== undefined ? sanitizeText(b.foto_alt, 220) : null;
    const estado = b.estado !== undefined ? (ALLOWED_ESTADOS.has(b.estado) ? b.estado : 'Publicado') : null;
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;
    const removerFoto = parseBool(b.remover_foto, false);

    if (titulo !== null && titulo.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o título do subserviço.' });
    }

    let uploaded = null;
    try {
      const existing = await query('SELECT id, foto_url FROM servicos_sub WHERE id = $1 LIMIT 1', [id]);
      if (existing.rows.length === 0) return res.status(404).json({ ok: false, error: 'Subserviço não encontrado.' });
      const prevFotoUrl = existing.rows[0].foto_url || '';

      const uploadRes = await processAndUploadPhoto(req.file);
      if (uploadRes.error) return res.status(uploadRes.error.status).json({ ok: false, error: uploadRes.error.message });
      uploaded = uploadRes.uploaded;

      const shouldChangeFoto = Boolean(uploaded) || removerFoto;
      const nextFotoUrl = uploaded ? uploaded.url : (removerFoto ? '' : null);

      const updated = await withTransaction(async (client) => {
        const upd = await client.query(
          `UPDATE servicos_sub
           SET
             servico_id = COALESCE($1, servico_id),
             numero = COALESCE($2, numero),
             titulo = COALESCE($3, titulo),
             resumo_curto = COALESCE($4, resumo_curto),
             descricao_completa = COALESCE($5, descricao_completa),
             tag_resumo = COALESCE($6, tag_resumo),
             preco_label = COALESCE($7, preco_label),
             entregaveis = COALESCE($8::jsonb, entregaveis),
             exemplos = COALESCE($9::jsonb, exemplos),
             foto_url = CASE WHEN $10::boolean THEN $11 ELSE foto_url END,
             foto_alt = COALESCE($12, foto_alt),
             estado = COALESCE($13, estado),
             ordem = COALESCE($14, ordem),
             atualizado_em = NOW()
           WHERE id = $15
           RETURNING *`,
          [servicoId, numero, titulo, resumoCurto, descricaoCompleta, tagResumo, precoLabel, entJson, exJson, shouldChangeFoto, nextFotoUrl, fotoAlt, estado, ordem, id]
        );
        return upd.rows[0] || null;
      });

      if (!updated) {
        if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
        return res.status(404).json({ ok: false, error: 'Subserviço não encontrado.' });
      }
      if (shouldChangeFoto && prevFotoUrl) {
        const oldKey = extractKeyFromPublicUrl(prevFotoUrl);
        if (oldKey && (!uploaded || oldKey !== uploaded.key)) deleteObjectByKey(oldKey).catch(() => {});
      }
      return res.json({ ok: true, subservico: formatSub(updated, []) });
    } catch (err) {
      if (uploaded && uploaded.key) deleteObjectByKey(uploaded.key).catch(() => {});
      console.error('[servicos-sub] update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o subserviço.' });
    }
  });

  app.delete('/api/admin/servicos-sub/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    try {
      const del = await query('DELETE FROM servicos_sub WHERE id = $1 RETURNING id, foto_url', [id]);
      if (del.rows.length === 0) return res.status(404).json({ ok: false, error: 'Subserviço não encontrado.' });
      const oldKey = extractKeyFromPublicUrl(del.rows[0].foto_url || '');
      if (oldKey) deleteObjectByKey(oldKey).catch(() => {});
      return res.json({ ok: true });
    } catch (err) {
      console.error('[servicos-sub] delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível eliminar o subserviço.' });
    }
  });

  // ---- PLANOS / VALORES (servicos_valores) ----
  app.post('/api/admin/servicos-valores', requirePgAdmin, async (req, res) => {
    const b = req.body || {};
    const subId = String(b.sub_servico_id || '').trim();
    if (!/^\d+$/.test(subId)) return res.status(400).json({ ok: false, error: 'Selecione o subserviço.' });
    const nome = sanitizeText(b.nome, 120);
    if (nome.length < 2) return res.status(400).json({ ok: false, error: 'Informe o nome do plano.' });
    const tag = sanitizeText(b.tag, 80);
    const subtitulo = sanitizeText(b.subtitulo, 400);
    const tipoCobranca = ALLOWED_BILLING.has(b.tipo_cobranca) ? b.tipo_cobranca : 'one-time';
    const preco = sanitizeInt(b.preco, 0, 0, 999999999);
    const precoMensal = sanitizeInt(b.preco_mensal, 0, 0, 999999999);
    const precoAnual = sanitizeInt(b.preco_anual, 0, 0, 999999999);
    const precoTexto = sanitizeText(b.preco_texto, 120);
    const periodoLabel = sanitizeText(b.periodo_label, 80);
    const destaque = parseBool(b.destaque, false);
    const ctaTexto = sanitizeText(b.cta_texto, 80) || 'Pedir proposta';
    const funcionalidades = parseLinesList(b.funcionalidades !== undefined ? b.funcionalidades : b.funcionalidades_texto, 20, 240);
    const ordem = sanitizeInt(b.ordem, 0, 0, 999);
    const ativo = b.ativo !== false;

    try {
      await ensureSchema();
      const subCheck = await query('SELECT id FROM servicos_sub WHERE id = $1 LIMIT 1', [subId]);
      if (subCheck.rows.length === 0) return res.status(400).json({ ok: false, error: 'Subserviço não encontrado.' });

      const slug = slugify(nome, 'plano');
      const ins = await query(
        `INSERT INTO servicos_valores (
           sub_servico_id, slug, tag, nome, subtitulo, tipo_cobranca,
           preco, preco_mensal, preco_anual, preco_texto, periodo_label,
           destaque, cta_texto, funcionalidades, ordem, ativo
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16)
         RETURNING *`,
        [
          subId, slug, tag, nome, subtitulo, tipoCobranca,
          preco, precoMensal, precoAnual, precoTexto, periodoLabel,
          destaque, ctaTexto, JSON.stringify(funcionalidades), ordem, ativo,
        ]
      );
      return res.status(201).json({ ok: true, valor: formatValor(ins.rows[0]) });
    } catch (err) {
      console.error('[servicos-valores] create error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível criar o plano.' });
    }
  });

  app.patch('/api/admin/servicos-valores/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    const b = req.body || {};
    const subId = b.sub_servico_id !== undefined && /^\d+$/.test(String(b.sub_servico_id)) ? String(b.sub_servico_id) : null;
    const tag = b.tag !== undefined ? sanitizeText(b.tag, 80) : null;
    const nome = b.nome !== undefined ? sanitizeText(b.nome, 120) : null;
    const subtitulo = b.subtitulo !== undefined ? sanitizeText(b.subtitulo, 400) : null;
    const tipoCobranca = b.tipo_cobranca !== undefined ? (ALLOWED_BILLING.has(b.tipo_cobranca) ? b.tipo_cobranca : 'one-time') : null;
    const preco = b.preco !== undefined ? sanitizeInt(b.preco, 0, 0, 999999999) : null;
    const precoMensal = b.preco_mensal !== undefined ? sanitizeInt(b.preco_mensal, 0, 0, 999999999) : null;
    const precoAnual = b.preco_anual !== undefined ? sanitizeInt(b.preco_anual, 0, 0, 999999999) : null;
    const precoTexto = b.preco_texto !== undefined ? sanitizeText(b.preco_texto, 120) : null;
    const periodoLabel = b.periodo_label !== undefined ? sanitizeText(b.periodo_label, 80) : null;
    const destaque = b.destaque !== undefined ? parseBool(b.destaque, false) : null;
    const ctaTexto = b.cta_texto !== undefined ? sanitizeText(b.cta_texto, 80) : null;
    const hasFunc = b.funcionalidades !== undefined || b.funcionalidades_texto !== undefined;
    const funcJson = hasFunc
      ? JSON.stringify(parseLinesList(b.funcionalidades !== undefined ? b.funcionalidades : b.funcionalidades_texto, 20, 240))
      : null;
    const ordem = b.ordem !== undefined ? sanitizeInt(b.ordem, 0, 0, 999) : null;
    const ativo = b.ativo !== undefined ? parseBool(b.ativo, true) : null;

    if (nome !== null && nome.length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome do plano.' });
    }

    try {
      const upd = await query(
        `UPDATE servicos_valores
         SET
           sub_servico_id = COALESCE($1, sub_servico_id),
           tag = COALESCE($2, tag),
           nome = COALESCE($3, nome),
           subtitulo = COALESCE($4, subtitulo),
           tipo_cobranca = COALESCE($5, tipo_cobranca),
           preco = COALESCE($6, preco),
           preco_mensal = COALESCE($7, preco_mensal),
           preco_anual = COALESCE($8, preco_anual),
           preco_texto = COALESCE($9, preco_texto),
           periodo_label = COALESCE($10, periodo_label),
           destaque = COALESCE($11, destaque),
           cta_texto = COALESCE($12, cta_texto),
           funcionalidades = COALESCE($13::jsonb, funcionalidades),
           ordem = COALESCE($14, ordem),
           ativo = COALESCE($15, ativo),
           atualizado_em = NOW()
         WHERE id = $16
         RETURNING *`,
        [subId, tag, nome, subtitulo, tipoCobranca, preco, precoMensal, precoAnual, precoTexto, periodoLabel, destaque, ctaTexto, funcJson, ordem, ativo, id]
      );
      if (upd.rows.length === 0) return res.status(404).json({ ok: false, error: 'Plano não encontrado.' });
      return res.json({ ok: true, valor: formatValor(upd.rows[0]) });
    } catch (err) {
      console.error('[servicos-valores] update error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível atualizar o plano.' });
    }
  });

  app.delete('/api/admin/servicos-valores/:id', requirePgAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'Identificador inválido.' });
    try {
      const del = await query('DELETE FROM servicos_valores WHERE id = $1 RETURNING id', [id]);
      if (del.rows.length === 0) return res.status(404).json({ ok: false, error: 'Plano não encontrado.' });
      return res.json({ ok: true });
    } catch (err) {
      console.error('[servicos-valores] delete error:', err.message);
      return res.status(500).json({ ok: false, error: 'Não foi possível eliminar o plano.' });
    }
  });
}

module.exports = { registerServicosRoutes };
