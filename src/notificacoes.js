'use strict';

const { ensureSchema, isDatabaseConfigured, query } = require('./db');

function getClientIp(req) {
  if (!req) return '';
  const cfIp = req.headers && req.headers['cf-connecting-ip'];
  const xff = req.headers && req.headers['x-forwarded-for'];
  const realIp = req.headers && req.headers['x-real-ip'];
  let raw = '';
  if (typeof cfIp === 'string' && cfIp.trim()) {
    raw = cfIp.trim();
  } else if (typeof xff === 'string' && xff.trim()) {
    raw = xff.split(',')[0].trim();
  } else if (typeof realIp === 'string' && realIp.trim()) {
    raw = realIp.trim();
  } else if (req.ip) {
    raw = String(req.ip).trim();
  } else if (req.socket && req.socket.remoteAddress) {
    raw = String(req.socket.remoteAddress).trim();
  }
  // Clean IPv4-mapped IPv6 prefix
  raw = raw.replace(/^::ffff:/i, '');
  if (raw === '::1') raw = '127.0.0.1';
  return raw.slice(0, 64);
}

function safeClip(value, maxLen) {
  return String(value ?? '').trim().slice(0, maxLen);
}

async function logNotificacao({
  req = null,
  tipo = 'system',
  categoriaAtividade = '',
  titulo = '',
  mensagem = '',
  remetenteNome = '',
  remetenteEmail = '',
  remetenteTelefone = '',
  empresa = 'GSTech',
  servico = '',
  referencia = '',
  estado = 'new',
  ipOrigem = '',
  metodoHttp = '',
  rota = '',
}) {
  if (!isDatabaseConfigured()) return null;
  const allowedTipos = new Set(['contact', 'newsletter', 'system', 'user', 'settings', 'content']);
  const finalTipo = allowedTipos.has(tipo) ? tipo : 'system';
  const finalEstado = ['new', 'read', 'replied'].includes(estado) ? estado : 'new';
  const finalIp = safeClip(ipOrigem || getClientIp(req), 64);
  const finalMethod = safeClip(metodoHttp || (req && req.method) || '', 10).toUpperCase();
  const finalRoute = safeClip(rota || (req && (req.originalUrl || req.path || '').split('?')[0]) || '', 160);
  const finalTitle = safeClip(titulo || 'Atividade do sistema', 180);
  const finalMsg = safeClip(mensagem || finalTitle, 2500);

  try {
    await ensureSchema();
    const ins = await query(
      `INSERT INTO admin_notificacoes (
         tipo, categoria_atividade, titulo, remetente_nome, remetente_email,
         remetente_telefone, empresa, servico, mensagem, referencia, estado,
         ip_origem, metodo_http, rota
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING id`,
      [
        finalTipo,
        safeClip(categoriaAtividade, 60),
        finalTitle,
        safeClip(remetenteNome, 120),
        safeClip(remetenteEmail, 160),
        safeClip(remetenteTelefone, 50),
        safeClip(empresa, 140),
        safeClip(servico, 140),
        finalMsg,
        safeClip(referencia, 60),
        finalEstado,
        finalIp,
        finalMethod,
        finalRoute,
      ]
    );
    const id = ins.rows[0] && ins.rows[0].id;
    if (id && !referencia) {
      const prefix =
        finalTipo === 'contact'
          ? 'GST'
          : finalTipo === 'newsletter'
            ? 'NEWS'
            : finalTipo === 'user'
              ? 'USR'
              : finalTipo === 'settings'
                ? 'CFG'
                : finalTipo === 'content'
                  ? 'CNT'
                  : 'SYS';
      const refCode = `${prefix}-${finalTipo === 'contact' ? 1000 + Number(id) : id}`;
      await query('UPDATE admin_notificacoes SET referencia = $1 WHERE id = $2', [refCode, id]);
    }
    return id;
  } catch (err) {
    console.error('[notificacoes] log failed:', err.message);
    return null;
  }
}

function getActorFromReqAndBody(req, resBody) {
  const pgUser = (req && req.pgUser) || (resBody && resBody.user) || null;
  const nome =
    (pgUser && pgUser.entidade && pgUser.entidade.nome_completo) ||
    (pgUser && pgUser.nome_completo) ||
    (pgUser && pgUser.email) ||
    'Sistema';
  const email = (pgUser && pgUser.email) || '';
  return { nome: safeClip(nome, 120), email: safeClip(email, 160) };
}

function describeMutation(req, resBody) {
  const method = String(req.method || '').toUpperCase();
  const path = String((req.originalUrl || req.path || '').split('?')[0]);
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const data = resBody && typeof resBody === 'object' ? resBody : {};
  const hasFile = Boolean(req.file);
  const removePhoto = body.remove_foto === 'true' || body.remove_foto === true;
  const idMatch = path.match(/\/(\d+)(?:\/|$)/);
  const targetId = idMatch ? idMatch[1] : '';

  // Skip self-referential, public form (handled explicitly), and non-mutating paths
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return null;
  if (
    path.startsWith('/api/admin/notificacoes') ||
    path === '/api/contact' ||
    path === '/api/newsletter' ||
    path === '/api/uploads' ||
    path === '/api/staff/verify-password' ||
    path === '/api/staff/hash-password'
  ) {
    return null;
  }

  const actor = getActorFromReqAndBody(req, data);

  // 1. Authentication & Owner Setup
  if (path === '/api/auth/login') {
    return {
      tipo: 'user',
      categoriaAtividade: 'Acesso',
      titulo: `Início de sessão: ${actor.nome}`,
      servico: 'Autenticação',
      mensagem: `O utilizador ${actor.nome}${actor.email ? ` (${actor.email})` : ''} iniciou sessão no painel.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path === '/api/auth/logout') {
    return null;
  }
  if (path === '/api/auth/setup-owner') {
    return {
      tipo: 'user',
      categoriaAtividade: 'Criação',
      titulo: 'Conta principal (Controlador Geral) configurada',
      servico: 'Autenticação',
      mensagem: `Configuração inicial da conta principal concluída${actor.email ? ` (${actor.email})` : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path === '/api/auth/first-access/set-password') {
    return {
      tipo: 'user',
      categoriaAtividade: 'Segurança',
      titulo: `Primeiro acesso concluído: ${actor.nome}`,
      servico: 'Código de Acesso',
      mensagem: `O utilizador ${actor.nome}${actor.email ? ` (${actor.email})` : ''} definiu o seu código de acesso pessoal.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }

  // 2. Users & Staff (Equipa)
  if (path === '/api/staff/users' && method === 'POST') {
    const u = data.user || {};
    const targetName = (u.entidade && u.entidade.nome_completo) || `${body.nome || ''} ${body.apelido || ''}`.trim() || body.email || 'Utilizador';
    const targetEmail = u.email || body.email || '';
    return {
      tipo: 'user',
      categoriaAtividade: hasFile ? 'Criação + Foto' : 'Criação',
      titulo: `Novo utilizador registado: ${targetName}`,
      servico: 'Equipa & Utilizadores',
      mensagem: `${actor.nome} criou a conta de ${targetName}${targetEmail ? ` (${targetEmail})` : ''}${hasFile ? ' com foto de perfil' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/staff/users/') && method === 'PATCH') {
    const u = data.user || {};
    const targetName = (u.entidade && u.entidade.nome_completo) || body.nome || `Utilizador #${targetId}`;
    const hasPw = Boolean(body.senha || body.password || body.nova_senha || body.codigo_acesso);
    const changes = [];
    if (hasFile) changes.push('foto de perfil atualizada');
    if (removePhoto) changes.push('foto de perfil removida');
    if (hasPw) changes.push('código de acesso alterado');
    if (body.nome || body.apelido || body.telemovel || body.cargo_id || body.nivel_escolar || body.nacionalidade || body.notas !== undefined) {
      changes.push('informações do perfil atualizadas');
    }
    if (body.ativo !== undefined) {
      changes.push(String(body.ativo) === 'false' || body.ativo === false ? 'conta desativada' : 'conta ativada');
    }
    const cat = hasFile || removePhoto ? 'Foto' : hasPw ? 'Segurança' : 'Edição';
    const detail = changes.length ? changes.join(', ') : 'dados atualizados';
    return {
      tipo: 'user',
      categoriaAtividade: cat,
      titulo: `${cat === 'Foto' ? 'Foto atualizada' : cat === 'Segurança' ? 'Segurança atualizada' : 'Perfil atualizado'}: ${targetName}`,
      servico: 'Equipa & Utilizadores',
      mensagem: `${actor.nome} alterou o utilizador ${targetName}: ${detail}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/staff/users/') && method === 'DELETE') {
    return {
      tipo: 'user',
      categoriaAtividade: 'Eliminação',
      titulo: `Utilizador removido (#${targetId})`,
      servico: 'Equipa & Utilizadores',
      mensagem: `${actor.nome} eliminou a conta de utilizador #${targetId}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }

  // 3. Settings & Company Info (Configurações)
  if (path === '/api/admin/info') {
    return {
      tipo: 'settings',
      categoriaAtividade: 'Edição',
      titulo: 'Dados da empresa atualizados',
      servico: 'Configurações',
      mensagem: `${actor.nome} atualizou as informações institucionais da empresa (${body.nome_empresa || 'GSTech'}).`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path === '/api/admin/metricas') {
    return {
      tipo: 'settings',
      categoriaAtividade: 'Edição',
      titulo: 'Métricas do site atualizadas',
      servico: 'Configurações',
      mensagem: `${actor.nome} atualizou os indicadores públicos da página inicial.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/canais')) {
    const canalNome = (data.canal && data.canal.nome) || body.nome || `#${targetId}`;
    const verb = method === 'POST' ? 'criado' : method === 'DELETE' ? 'eliminado' : 'atualizado';
    const cat = method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'settings',
      categoriaAtividade: cat,
      titulo: `Canal ${verb}: ${canalNome}`,
      servico: 'Configurações · Canais',
      mensagem: `${actor.nome} realizou uma operação de ${cat.toLowerCase()} no canal "${canalNome}".`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/testemunhas')) {
    const tstNome = (data.testemunha && data.testemunha.autor_nome) || body.autor_nome || `#${targetId}`;
    const verb = method === 'POST' ? 'adicionada' : method === 'DELETE' ? 'eliminada' : 'atualizada';
    const cat = hasFile ? 'Foto' : method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'settings',
      categoriaAtividade: cat,
      titulo: `Testemunha ${verb}: ${tstNome}`,
      servico: 'Configurações · Testemunhas',
      mensagem: `${actor.nome} (${cat.toLowerCase()}) no testemunho de "${tstNome}"${hasFile ? ' com nova foto' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }

  // 4. Content (Galeria, Projetos, Serviços, Subserviços, Planos)
  if (path.startsWith('/api/admin/memorias')) {
    const item = data.memoria || data.item || {};
    const label = item.title || item.titulo || body.titulo || `#${targetId}`;
    const verb = method === 'POST' ? 'publicada' : method === 'DELETE' ? 'eliminada' : 'atualizada';
    const cat = hasFile ? 'Foto' : method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'content',
      categoriaAtividade: cat,
      titulo: `Galeria ${verb}: ${label}`,
      servico: 'Galeria',
      mensagem: `${actor.nome} — foto da galeria "${label}" ${verb}${hasFile ? ' (nova imagem enviada)' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/projetos')) {
    const item = data.projeto || {};
    const label = item.nome || body.nome || item.titulo || body.titulo || `#${targetId}`;
    const verb = method === 'POST' ? 'criado' : method === 'DELETE' ? 'eliminado' : 'atualizado';
    const cat = hasFile ? 'Foto' : method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'content',
      categoriaAtividade: cat,
      titulo: `Projeto ${verb}: ${label}`,
      servico: 'Projetos',
      mensagem: `${actor.nome} — projeto "${label}" ${verb}${hasFile ? ' (nova imagem enviada)' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/servicos-valores')) {
    const item = data.valor || {};
    const label = item.nome || body.nome || `#${targetId}`;
    const verb = method === 'POST' ? 'criado' : method === 'DELETE' ? 'eliminado' : 'atualizado';
    const cat = method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'content',
      categoriaAtividade: cat,
      titulo: `Plano / Valor ${verb}: ${label}`,
      servico: 'Serviços · Planos',
      mensagem: `${actor.nome} — plano "${label}" ${verb}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/servicos-sub')) {
    const item = data.subservico || {};
    const label = item.titulo || body.titulo || `#${targetId}`;
    const verb = method === 'POST' ? 'criado' : method === 'DELETE' ? 'eliminado' : 'atualizado';
    const cat = hasFile ? 'Foto' : method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'content',
      categoriaAtividade: cat,
      titulo: `Subserviço ${verb}: ${label}`,
      servico: 'Serviços · Subserviços',
      mensagem: `${actor.nome} — subserviço "${label}" ${verb}${hasFile ? ' (nova imagem enviada)' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }
  if (path.startsWith('/api/admin/servicos')) {
    const item = data.servico || {};
    const label = item.titulo || item.categoria || body.titulo || body.categoria || `#${targetId}`;
    const verb = method === 'POST' ? 'criado' : method === 'DELETE' ? 'eliminado' : 'atualizado';
    const cat = hasFile ? 'Foto' : method === 'POST' ? 'Criação' : method === 'DELETE' ? 'Eliminação' : 'Edição';
    return {
      tipo: 'content',
      categoriaAtividade: cat,
      titulo: `Serviço ${verb}: ${label}`,
      servico: 'Serviços',
      mensagem: `${actor.nome} — serviço "${label}" ${verb}${hasFile ? ' (nova imagem enviada)' : ''}.`,
      remetenteNome: actor.nome,
      remetenteEmail: actor.email,
    };
  }

  return null;
}

function auditActivityMiddleware(req, res, next) {
  const originalJson = res.json.bind(res);
  let logged = false;
  res.json = function patchedJson(body) {
    if (!logged && res.statusCode >= 200 && res.statusCode < 300 && body && body.ok !== false) {
      logged = true;
      try {
        const entry = describeMutation(req, body);
        if (entry) {
          logNotificacao({ req, ...entry }).catch(() => {});
        }
      } catch (err) {
        console.error('[notificacoes] audit error:', err.message);
      }
    }
    return originalJson(body);
  };
  return next();
}

module.exports = {
  getClientIp,
  logNotificacao,
  auditActivityMiddleware,
};
