// Controlador do Painel do Owner GSTech — suporta Modo Nuvem (Google/Firestore) e Modo Demonstração (via /login)

import { COMPANY, GALLERY_PHOTOS } from './data.js';
import {
  clearDemoSession,
  getDemoSession,
  loadDemoData,
  saveDemoData,
} from './demo-seed.js?v=3';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirebase,
  getIdToken,
  handleFirestoreError,
  limit,
  OperationType,
  query,
  serverTimestamp,
  setDoc,
  signInOwnerWithGoogle,
  signOutFirebase,
  slugId,
  subscribeAuth,
  updateDoc,
} from './firebase-client.js';

const OWNER_EMAIL = 'usfcoded@gmail.com';
const ROLE_BADGE_MAP = {
  'Controlador Geral': 'pill-blue',
  Administrador: 'pill-blue',
  Designer: 'pill-sky',
  IT: 'pill-green',
  'IT / Software': 'pill-green',
  Técnicos: 'pill-orange',
  Técnico: 'pill-orange',
  Secretaria: 'pill-gray',
  Tesouraria: 'pill-green',
};

const ROLE_TO_CARGO_CODE = {
  'Controlador Geral': 'owner',
  Administrador: 'admin',
  Designer: 'designer',
  IT: 'it',
  'IT / Software': 'it',
  Técnicos: 'tecnico',
  Técnico: 'tecnico',
  Secretaria: 'secretaria',
  Tesouraria: 'tesouraria',
};

const PT_MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const state = {
  user: null,
  demoMode: false,
  services: [],
  gallery: [],
  notifications: [],
  staff: [],
  cargos: [],
  adminCanais: [],
  adminTestemunhas: [],
  adminMetricas: {
    projetos_entregues: '120+',
    indice_retencao: '98%',
    anos_em_ti: '12 anos',
    clientes_atendidos: '45+',
  },
  activities: [],
  company: {
    ...COMPANY,
    announcementTitle: 'Operação GSTech 2026 em curso',
    announcementBody: 'Publique novos serviços manualmente, organize fotos por ano na Galeria e acompanhe todos os pedidos enviados pelo site em tempo real.',
  },
  svcCategory: 'Todos',
  svcSubTab: 'main',
  svcSubParentFilter: 'Todos',
  svcValSubFilter: 'Todos',
  svcRemovePhoto: false,
  subRemovePhoto: false,
  subservices: [],
  valores: [],
  galYear: 'Todos',
  prjFilter: 'Todos',
  prjRemovePhoto: false,
  projects: [],
  notifFilter: 'all',
  toastTimer: null,
};

const $ = (id) => document.getElementById(id);

function escapeHTML(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (s.startsWith('blob:')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {
    return '';
  }
  return '';
}

function getInitials(name) {
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => (p[0] ? p[0].toUpperCase() : ''))
    .join('') || 'GS';
}

function formatDateLabel(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(isoDate || '');
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  return `${day} ${PT_MONTHS[monthIdx] || ''} ${m[1]}`.trim();
}

function formatTimestamp(ts) {
  if (!ts) return 'Agora';
  const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Recente';
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return 'Agora mesmo';
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `Há ${diffH}h`;
  return date.toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' });
}

function showToast(message, isError = false) {
  const toast = $('db-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.classList.add('is-visible');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3400);
}

function openModal(title, bodyHTML, footHTML = '') {
  $('db-modal-title').textContent = title;
  $('db-modal-body').innerHTML = bodyHTML;
  $('db-modal-foot').innerHTML = footHTML;
  $('db-modal-backdrop').classList.add('is-open');
}

function closeModal() {
  $('db-modal-backdrop').classList.remove('is-open');
}

function setRing(circleId, textId, pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  const circumference = 201;
  const offset = circumference - (clamped / 100) * circumference;
  const circle = $(circleId);
  const text = $(textId);
  if (circle) circle.setAttribute('stroke-dashoffset', String(offset));
  if (text) text.textContent = `${clamped}%`;
}

function persistDemoState() {
  if (!state.demoMode) return;
  saveDemoData({
    services: state.services,
    gallery: state.gallery,
    notifications: state.notifications,
    staff: state.staff,
    activities: state.activities,
    company: state.company,
  });
}

async function logActivity(action, category) {
  const actorName = state.user ? (state.user.displayName || state.user.name || 'Controlador Geral') : 'Controlador Geral';
  if (state.demoMode) {
    state.activities.unshift({
      id: slugId('act', category),
      actorName,
      actorRole: 'Controlador Geral',
      action: String(action).slice(0, 240),
      category,
      createdAt: new Date().toISOString(),
    });
    state.activities = state.activities.slice(0, 20);
    persistDemoState();
    return;
  }
  if (!state.user) return;
  try {
    const { db } = await getFirebase();
    const id = slugId('act', category);
    await setDoc(doc(db, 'activities', id), {
      actorName,
      actorRole: 'Controlador Geral',
      action: String(action).slice(0, 240),
      category,
      ownerId: state.user.uid,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Activity log skipped:', err && err.message ? err.message : err);
  }
}

async function uploadImageFile(file) {
  if (!file) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Selecione apenas ficheiros JPG, PNG ou WEBP.');
  }
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('A imagem deve ter no máximo 4 MB.');
  }

  if (state.demoMode) {
    return URL.createObjectURL(file);
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(file);
  });

  const token = await getIdToken();
  if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');

  const res = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ dataUrl, filename: file.name }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Falha ao enviar a imagem.');
  }
  return data.url;
}

async function hashPasswordOnServer(plainPassword) {
  if (state.demoMode) return null;
  const token = await getIdToken();
  if (!token) throw new Error('Sessão expirada. Inicie sessão novamente.');
  const res = await fetch('/api/staff/hash-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ password: plainPassword }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Não foi possível proteger a palavra-passe.');
  }
  return data.passwordHash;
}

function switchView(viewName) {
  document.querySelectorAll('.db-nav-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.db-view').forEach((sec) => {
    sec.classList.toggle('is-active', sec.id === `view-${viewName}`);
  });
  const contentEl = document.querySelector('.db-content');
  if (contentEl) contentEl.scrollTop = 0;
  $('db-sidebar').classList.remove('is-open');
  $('notif-popover').classList.remove('is-open');
  $('bell-btn').setAttribute('aria-expanded', 'false');
}

function updateProfileUI(profile) {
  const name = profile.displayName || profile.name || 'Controlador Geral';
  const role = profile.role || 'Controlador Geral';
  const email = profile.email || profile.identifier || '';
  const initials = getInitials(name);
  const avatarHTML = profile.photoURL
    ? `<img src="${escapeHTML(safeUrl(profile.photoURL))}" alt="${escapeHTML(name)}" referrerpolicy="no-referrer" />`
    : escapeHTML(initials);

  $('side-avatar').innerHTML = avatarHTML;
  $('side-name').textContent = name;
  $('side-role').textContent = role;
  $('top-greeting-name').textContent = name;
  $('ov-profile-avatar').innerHTML = avatarHTML;
  $('ov-profile-name').textContent = name;
  $('ov-profile-role').textContent = email ? `${email} · ${role}` : role;
  $('demo-mode-pill').hidden = !state.demoMode || Boolean(state.pgAuth);
}

async function loadCargosFromDb() {
  try {
    const res = await fetch('/api/auth/cargos', { credentials: 'include' });
    if (!res.ok) return;
    const payload = await res.json();
    if (payload && payload.ok && Array.isArray(payload.cargos)) {
      state.cargos = payload.cargos;
    }
  } catch {
    // Leave state.cargos unchanged on transient failure
  }
}

function isAccountManagerUser() {
  if (!state.pgAuth) return true;
  const cargo = state.pgCurrentUser && state.pgCurrentUser.cargo;
  if (!cargo) return false;
  const code = String(cargo.codigo || '').toLowerCase();
  return code === 'owner' || code === 'admin' || code === 'it' || Number(cargo.nivel_acesso || 0) >= 60;
}

function getCallerPrivilegeLevel() {
  if (!state.pgAuth) return 100;
  const cargo = state.pgCurrentUser && state.pgCurrentUser.cargo;
  return cargo ? Number(cargo.nivel_acesso || 0) : 0;
}

function renderCargosUI() {
  const grid = $('role-grid');
  const select = $('stf-role');
  const newBtn = $('new-staff-btn');
  const canManage = isAccountManagerUser();
  const callerNivel = getCallerPrivilegeLevel();

  if (newBtn) {
    newBtn.hidden = !canManage;
  }
  const pwTabBtn = document.querySelector('#settings-tabs [data-stab="passwords"]');
  if (pwTabBtn) {
    pwTabBtn.hidden = !canManage;
  }

  if (grid) {
    if (state.cargos.length === 0) {
      grid.innerHTML = `<div class="role-card"><h3>Sem cargos carregados</h3><p>Verifique a ligação com a base de dados para carregar os cargos.</p></div>`;
    } else {
      grid.innerHTML = state.cargos
        .map(
          (c) => `
            <div class="role-card">
              <h3>${escapeHTML(c.nome)}</h3>
              <p>${escapeHTML(c.descricao || 'Perfil configurado na base de dados.')}</p>
            </div>
          `
        )
        .join('');
    }
  }

  if (select) {
    const previous = select.value;
    const allowedCargos = canManage
      ? state.cargos.filter((c) => Number(c.nivel_acesso || 0) <= callerNivel)
      : state.cargos;
    if (allowedCargos.length === 0) {
      select.innerHTML = `<option value="">Sem cargos disponíveis</option>`;
    } else {
      select.innerHTML = allowedCargos
        .map((c) => `<option value="${escapeHTML(c.codigo)}">${escapeHTML(c.nome)}</option>`)
        .join('');
      if (previous && allowedCargos.some((c) => c.codigo === previous)) {
        select.value = previous;
      }
    }
  }
}

function mapPgUserToStaffItem(u) {
  const ent = u.entidade || {};
  return {
    id: u.id,
    firstName: ent.nome || '',
    surname: ent.apelido || '',
    name: ent.nome_completo || u.email,
    email: u.email,
    phone: ent.telemovel || '',
    nationality: ent.nacionalidade || '',
    birthDate: ent.d_nascimento ? String(ent.d_nascimento).slice(0, 10) : '',
    admissionDate: ent.d_admissao ? String(ent.d_admissao).slice(0, 10) : '',
    experienceYears: Number(ent.anos_de_experiencia || 0),
    educationLevel: ent.nivel_escolar || '',
    photoURL: ent.foto_url || '',
    cargoCode: (u.cargo && u.cargo.codigo) || 'it',
    cargoLevel: (u.cargo && Number(u.cargo.nivel_acesso || 0)) || 0,
    role: (u.cargo && u.cargo.nome) || 'IT',
    status: u.ativo ? 'Ativo' : 'Inativo',
    pendingPassword: Boolean(u.precisa_definir_senha),
    notes: ent.notas || '',
  };
}

function applyAdminConfigToState(cfg) {
  if (!cfg) return;
  if (cfg.info) {
    const info = cfg.info;
    state.company = {
      ...state.company,
      name: info.nome_empresa || 'GSTech',
      email: info.email_comercial || '',
      phonePrimary: info.telefone_principal || '',
      phoneSecondary: info.telefone_secundario || '',
      address: info.endereco || '',
      city: info.cidade || '',
      country: info.pais || '',
      location: info.location || [info.cidade, info.pais].filter(Boolean).join(', '),
      hours: info.horario || '',
      tagline: info.descricao_slogan || '',
      announcementTitle: info.aviso_titulo || '',
      announcementBody: info.aviso_texto || '',
    };
  }
  if (cfg.metricas) {
    state.adminMetricas = { ...state.adminMetricas, ...cfg.metricas };
  }
  if (Array.isArray(cfg.canais)) {
    state.adminCanais = cfg.canais;
  }
  if (Array.isArray(cfg.testemunhas)) {
    state.adminTestemunhas = cfg.testemunhas;
  }
}

async function loadAdminConfigFromDb() {
  try {
    const endpoint = state.pgAuth ? '/api/admin/config' : '/api/public/site-config';
    const res = await fetch(endpoint, { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.ok) {
      applyAdminConfigToState(data);
    }
  } catch {
    // Keep current state on transient failure
  }
}

async function loadMemoriasFromDb() {
  try {
    const endpoint = state.pgAuth ? '/api/admin/memorias' : '/api/public/memorias';
    const res = await fetch(endpoint, { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.memorias)) {
      state.gallery = data.memorias;
    }
  } catch {
    // Keep current state on transient failure
  }
}

async function loadServicosFromDb() {
  try {
    const endpoint = state.pgAuth ? '/api/admin/servicos' : '/api/public/servicos';
    const res = await fetch(endpoint, { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.servicos)) {
      state.services = data.servicos;
      if (Array.isArray(data.subservicos)) {
        state.subservices = data.subservicos;
      } else {
        state.subservices = data.servicos.flatMap((s) => (Array.isArray(s.subservicos) ? s.subservicos : []));
      }
      if (Array.isArray(data.valores)) {
        state.valores = data.valores;
      } else {
        state.valores = state.subservices.flatMap((sub) => (Array.isArray(sub.valores) ? sub.valores : []));
      }
    }
  } catch {
    // Keep current state on transient failure
  }
}

async function loadProjetosFromDb() {
  try {
    const endpoint = state.pgAuth ? '/api/admin/projetos' : '/api/public/projetos';
    const res = await fetch(endpoint, { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.projetos)) {
      state.projects = data.projetos;
    }
  } catch {
    // Keep current state on transient failure
  }
}

function populateYearSelectElement(selectId, selectedYear) {
  const select = $(selectId);
  if (!select) return;
  const currentYear = new Date().getFullYear();
  const minYear = currentYear - 10;
  const maxYear = currentYear + 10;
  const years = [];
  for (let y = maxYear; y >= minYear; y--) {
    years.push(String(y));
  }
  const target = selectedYear ? String(selectedYear) : String(currentYear);
  if (/^\d{4}$/.test(target) && !years.includes(target)) {
    years.push(target);
    years.sort((a, b) => Number(b) - Number(a));
  }
  select.innerHTML = years
    .map((y) => `<option value="${escapeHTML(y)}">${escapeHTML(y)}</option>`)
    .join('');
  select.value = years.includes(target) ? target : String(currentYear);
}

function populateGalleryYearSelect(selectedYear) {
  populateYearSelectElement('gal-year', selectedYear);
}

function populateProjectYearSelect(selectedYear) {
  populateYearSelectElement('prj-year', selectedYear);
}

async function loadAllData() {
  if (state.demoMode) {
    const data = loadDemoData();
    state.services = data.services || [];
    state.gallery = data.gallery || [];
    state.notifications = data.notifications || [];
    state.activities = data.activities || [];
    state.company = { ...state.company, ...(data.company || {}) };
    if (state.pgAuth) {
      // Never load fake demo staff when authenticated against PostgreSQL
      state.staff = [];
      state.gallery = [];
      state.projects = [];
      state.services = [];
      state.subservices = [];
      state.valores = [];
      await Promise.all([
        loadCargosFromDb(),
        loadAdminConfigFromDb(),
        loadMemoriasFromDb(),
        loadProjetosFromDb(),
        loadServicosFromDb(),
      ]);
      try {
        const res = await fetch('/api/staff/users', { credentials: 'include' });
        const payload = await res.json().catch(() => ({}));
        if (res.ok && payload && payload.ok && Array.isArray(payload.users)) {
          state.staff = payload.users.map(mapPgUserToStaffItem);
        } else if (res.status === 403 && state.pgCurrentUser) {
          state.staff = [mapPgUserToStaffItem(state.pgCurrentUser)];
          showToast(payload.error || 'Apenas Administradores podem ver e gerir toda a equipa.', true);
        } else {
          showToast((payload && payload.error) || 'Não foi possível carregar a equipa da base de dados.', true);
        }
      } catch {
        showToast('Falha de ligação ao carregar a equipa da base de dados.', true);
      }
    } else {
      state.staff = data.staff || [];
      await Promise.all([loadCargosFromDb(), loadAdminConfigFromDb(), loadProjetosFromDb()]);
    }
    renderAll();
    return;
  }

  const { db } = await getFirebase();
  try {
    const [svcSnap, galSnap, ntfSnap, stfSnap, actSnap, cmpSnap] = await Promise.all([
      getDocs(query(collection(db, 'services'), limit(60))),
      getDocs(query(collection(db, 'gallery'), limit(80))),
      getDocs(query(collection(db, 'notifications'), limit(80))),
      getDocs(query(collection(db, 'staff'), limit(80))),
      getDocs(query(collection(db, 'activities'), limit(20))),
      getDoc(doc(db, 'settings', 'company')),
    ]);

    state.services = svcSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true }));

    state.gallery = galSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(b.publishDate || b.year || '').localeCompare(String(a.publishDate || a.year || '')));

    state.notifications = ntfSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const at = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
        const bt = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
        return bt - at;
      });

    state.staff = stfSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

    state.activities = actSnap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const at = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
        const bt = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
        return bt - at;
      });

    if (cmpSnap.exists()) {
      state.company = { ...state.company, ...cmpSnap.data() };
    }

    renderAll();
  } catch (err) {
    const isUnavailable = err && (err.code === 'unavailable' || String(err.message || '').includes('offline'));
    showToast(
      isUnavailable
        ? 'Sem ligação à base de dados neste momento. Verifique a internet e clique em Atualizar.'
        : 'Erro ao carregar dados da base de dados.',
      true
    );
    await handleFirestoreError(err, OperationType.LIST, 'dashboard');
  }
}

function renderAll() {
  renderOverview();
  renderNotificationPopover();
  renderServices();
  renderProjects();
  renderGallery();
  renderNotificationsTable();
  renderCargosUI();
  renderStaffTable();
  renderCompanyForm();
}

// 1. Overview
function renderOverview() {
  const publishedSvc = state.services.filter((s) => s.status === 'Publicado').length;
  const totalSvc = state.services.length;
  const svcPct = totalSvc ? (publishedSvc / totalSvc) * 100 : 0;

  const unreadCount = state.notifications.filter((n) => n.status === 'new').length;
  const totalNotif = state.notifications.length;
  const unreadPct = totalNotif ? (unreadCount / totalNotif) * 100 : 0;

  const publishedGal = state.gallery.filter((g) => g.status === 'Publicado').length;
  const activeStaff = state.staff.filter((m) => m.status === 'Ativo').length;

  $('kpi-services-num').textContent = String(publishedSvc);
  setRing('kpi-services-ring', 'kpi-services-pct', svcPct);

  $('kpi-unread-num').textContent = String(unreadCount);
  setRing('kpi-unread-ring', 'kpi-unread-pct', unreadPct);

  $('kpi-gallery-num').textContent = String(publishedGal);
  const yearsCount = new Set(state.gallery.map((g) => g.year)).size;
  $('kpi-gallery-sub').textContent = yearsCount
    ? `Galeria · ${yearsCount} ${yearsCount === 1 ? 'ano' : 'anos'}`
    : 'Fotos na galeria';

  $('kpi-staff-num').textContent = String(state.staff.length);
  $('kpi-staff-sub').textContent = `Equipa · ${activeStaff} ${activeStaff === 1 ? 'ativo' : 'ativos'}`;

  const navCount = $('nav-notif-count');
  navCount.textContent = String(unreadCount);
  navCount.classList.toggle('is-empty', unreadCount === 0);
  $('bell-dot').classList.toggle('is-visible', unreadCount > 0);
  $('pop-unread-badge').textContent = String(unreadCount);

  $('ov-announcement-title').textContent = state.company.announcementTitle || 'Operação GSTech ativa';
  $('ov-announcement-body').textContent = state.company.announcementBody || '';

  const msgBody = $('ov-messages-body');
  const recentMsgs = state.notifications.slice(0, 5);
  if (recentMsgs.length === 0) {
    msgBody.innerHTML = `<tr><td colspan="4" style="color:var(--db-text-muted);text-align:center;padding:1.5rem;">Nenhuma mensagem recebida ainda.</td></tr>`;
  } else {
    msgBody.innerHTML = recentMsgs
      .map((n) => {
        const pillClass = n.status === 'new' ? 'pill-orange' : n.status === 'replied' ? 'pill-green' : 'pill-blue';
        const label = n.status === 'new' ? 'Por ler' : n.status === 'replied' ? 'Respondida' : 'Lida';
        return `
          <tr class="is-clickable" data-open-notif="${escapeHTML(n.id)}">
            <td><strong>${escapeHTML(n.senderName || (n.type === 'newsletter' ? 'Newsletter' : 'Sistema'))}</strong></td>
            <td>${escapeHTML(n.service || n.title)}</td>
            <td><span class="pill ${pillClass}">${label}</span></td>
            <td style="color:var(--db-text-muted);font-size:0.76rem;">${escapeHTML(formatTimestamp(n.createdAt))}</td>
          </tr>
        `;
      })
      .join('');
    msgBody.querySelectorAll('[data-open-notif]').forEach((row) => {
      row.addEventListener('click', () => openNotificationModal(row.dataset.openNotif));
    });
  }

  const docsBody = $('ov-docs-body');
  const mixed = [
    ...state.services.slice(0, 3).map((s) => ({ title: s.title, section: 'Serviço', status: s.status })),
    ...state.gallery.slice(0, 3).map((g) => ({ title: g.title, section: `Galeria ${g.year}`, status: g.status })),
  ].slice(0, 5);
  if (mixed.length === 0) {
    docsBody.innerHTML = `<tr><td colspan="3" style="color:var(--db-text-muted);text-align:center;padding:1.25rem;">Ainda sem registos publicados.</td></tr>`;
  } else {
    docsBody.innerHTML = mixed
      .map(
        (item) => `
          <tr>
            <td><strong>${escapeHTML(item.title)}</strong></td>
            <td style="color:var(--db-text-secondary);">${escapeHTML(item.section)}</td>
            <td><span class="pill ${item.status === 'Publicado' ? 'pill-green' : 'pill-gray'}">${escapeHTML(item.status)}</span></td>
          </tr>
        `
      )
      .join('');
  }

  const actEl = $('ov-activities');
  if (state.activities.length === 0) {
    actEl.innerHTML = `<p style="font-size:0.82rem;color:var(--db-text-muted);margin:0;">As suas ações no painel aparecerão aqui.</p>`;
  } else {
    actEl.innerHTML = state.activities
      .slice(0, 6)
      .map(
        (act) => `
          <div class="activity-item">
            <span class="activity-icon ${act.category === 'service' || act.category === 'gallery' ? 'is-blue' : ''}" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                <circle cx="12" cy="12" r="4" />
              </svg>
            </span>
            <div>
              <p class="activity-text">${escapeHTML(act.action)}</p>
              <p class="activity-time">${escapeHTML(formatTimestamp(act.createdAt))}</p>
            </div>
          </div>
        `
      )
      .join('');
  }
}

function renderNotificationPopover() {
  const list = $('pop-list');
  const top = state.notifications.slice(0, 6);
  if (top.length === 0) {
    list.innerHTML = `<p style="padding:1.5rem;text-align:center;color:var(--db-text-muted);font-size:0.82rem;margin:0;">Sem notificações.</p>`;
    return;
  }
  list.innerHTML = top
    .map(
      (n) => `
        <button type="button" class="notif-pop-item ${n.status === 'new' ? 'is-unread' : ''}" data-pop-notif="${escapeHTML(n.id)}">
          <span class="notif-pop-dot" aria-hidden="true"></span>
          <span>
            <p class="notif-pop-title">${escapeHTML(n.title)}</p>
            <p class="notif-pop-time">${escapeHTML(formatTimestamp(n.createdAt))}</p>
          </span>
        </button>
      `
    )
    .join('');
  list.querySelectorAll('[data-pop-notif]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('notif-popover').classList.remove('is-open');
      openNotificationModal(btn.dataset.popNotif);
    });
  });
}

// 2. Services (servicos -> servicos_sub -> servicos_valores)
function formatMoneyCFA(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return '0 FCFA';
  return `${Math.round(num).toLocaleString('pt-PT')} FCFA`;
}

function switchServiceSubTab(tab) {
  const next = tab === 'sub' || tab === 'valores' ? tab : 'main';
  state.svcSubTab = next;
  document.querySelectorAll('#svc-subtabs .filter-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.svctab === next);
  });
  const paneMain = $('svc-pane-main');
  const paneSub = $('svc-pane-sub');
  const paneVal = $('svc-pane-valores');
  if (paneMain) paneMain.hidden = next !== 'main';
  if (paneSub) paneSub.hidden = next !== 'sub';
  if (paneVal) paneVal.hidden = next !== 'valores';

  const btnMain = $('new-service-btn');
  const btnSub = $('new-subservice-btn');
  const btnVal = $('new-valor-btn');
  if (btnMain) btnMain.hidden = next !== 'main';
  if (btnSub) btnSub.hidden = next !== 'sub';
  if (btnVal) btnVal.hidden = next !== 'valores';
}

function syncBillingFieldVisibility() {
  const billingEl = $('val-billing');
  const billing = billingEl ? billingEl.value : 'one-time';
  const gOne = $('val-group-onetime');
  const gPer = $('val-group-period');
  const gMon = $('val-group-monthly');
  const gAnn = $('val-group-annual');
  const gCus = $('val-group-custom');
  if (gOne) gOne.hidden = billing !== 'one-time';
  if (gPer) gPer.hidden = billing !== 'one-time';
  if (gMon) gMon.hidden = billing !== 'recurring';
  if (gAnn) gAnn.hidden = billing !== 'recurring';
  if (gCus) gCus.hidden = billing !== 'custom';
}

function populateServiceSelects() {
  const subParentSel = $('sub-parent');
  if (subParentSel) {
    const prev = subParentSel.value;
    subParentSel.innerHTML = state.services
      .map((s) => `<option value="${escapeHTML(String(s.id))}">${escapeHTML(s.numero || s.number || '')}. ${escapeHTML(s.categoria || s.category || s.titulo || s.title)}</option>`)
      .join('');
    if (prev && state.services.some((s) => String(s.id) === String(prev))) {
      subParentSel.value = prev;
    }
  }

  const serviceById = new Map(state.services.map((s) => [String(s.id), s]));
  const subOptionsHTML = state.subservices
    .map((sub) => {
      const parent = serviceById.get(String(sub.servico_id));
      const parentLabel = parent ? (parent.categoria || parent.category || parent.titulo || '') : 'Serviço';
      return `<option value="${escapeHTML(String(sub.id))}">${escapeHTML(parentLabel)} — ${escapeHTML(sub.titulo || sub.title)}</option>`;
    })
    .join('');

  const valSubSel = $('val-sub');
  if (valSubSel) {
    const prev = valSubSel.value;
    valSubSel.innerHTML = subOptionsHTML;
    if (prev && state.subservices.some((sub) => String(sub.id) === String(prev))) {
      valSubSel.value = prev;
    }
  }

  const valFilterSel = $('val-filter-sub');
  if (valFilterSel) {
    const prevFilter = state.svcValSubFilter || 'Todos';
    valFilterSel.innerHTML = `<option value="Todos">Todos os subserviços (${state.valores.length})</option>${subOptionsHTML}`;
    if (prevFilter === 'Todos' || state.subservices.some((sub) => String(sub.id) === String(prevFilter))) {
      valFilterSel.value = prevFilter;
    } else {
      state.svcValSubFilter = 'Todos';
      valFilterSel.value = 'Todos';
    }
  }
}

function renderServices() {
  switchServiceSubTab(state.svcSubTab || 'main');
  populateServiceSelects();
  renderMainServicesList();
  renderSubServicesList();
  renderValoresTable();
}

function renderMainServicesList() {
  const tabsEl = $('svc-filter-tabs');
  const listEl = $('services-list');
  if (!listEl || !tabsEl) return;

  const statuses = ['Todos', 'Publicado', 'Rascunho'];
  const currentCat = state.svcCategory || 'Todos';
  tabsEl.innerHTML = statuses
    .map((st) => `<button type="button" class="filter-chip${currentCat === st ? ' is-active' : ''}" data-sstat="${escapeHTML(st)}">${escapeHTML(st)}</button>`)
    .join('');
  tabsEl.querySelectorAll('[data-sstat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.svcCategory = btn.dataset.sstat;
      renderMainServicesList();
    });
  });

  const q = ($('svc-search')?.value || '').trim().toLowerCase();
  const filtered = state.services.filter((s) => {
    const st = s.estado || s.status || 'Publicado';
    const matchSt = currentCat === 'Todos' || st === currentCat;
    const hay = `${s.titulo || s.title || ''} ${s.categoria || s.category || ''} ${s.resumo_curto || s.shortDesc || ''}`.toLowerCase();
    return matchSt && (!q || hay.includes(q));
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhum serviço principal encontrado.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((s) => {
      const img = safeUrl(s.image || s.foto_url || '');
      const hoverImg = safeUrl(s.hoverImage || '');
      const st = s.estado || s.status || 'Publicado';
      const subCount = state.subservices.filter((sub) => String(sub.servico_id) === String(s.id)).length;
      const planCount = state.valores.filter((v) => {
        const sub = state.subservices.find((x) => String(x.id) === String(v.sub_servico_id));
        return sub && String(sub.servico_id) === String(s.id);
      }).length;
      const delivCount = Array.isArray(s.entregaveis) ? s.entregaveis.length : (Array.isArray(s.deliverables) ? s.deliverables.length : 0);
      return `
        <article class="item-card">
          ${
            img
              ? `<div class="item-card-media">
                   <img src="${escapeHTML(img)}" alt="${escapeHTML(s.foto_alt || s.imageAlt || s.titulo || s.title)}" loading="lazy" />
                   <div class="item-card-badges">
                     <span class="pill pill-gray">${escapeHTML(s.numero || s.number || '')}. ${escapeHTML(s.categoria || s.category || '')}</span>
                     <span class="pill ${st === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(st)}</span>
                   </div>
                 </div>`
              : `<div style="padding:1rem 1.2rem 0;display:flex;justify-content:space-between;gap:0.5rem;">
                   <span class="pill pill-gray">${escapeHTML(s.numero || s.number || '')}. ${escapeHTML(s.categoria || s.category || '')}</span>
                   <span class="pill ${st === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(st)}</span>
                 </div>`
          }
          <div class="item-card-body">
            <h3>${escapeHTML(s.titulo || s.title || '')}</h3>
            <p>${escapeHTML(s.resumo_curto || s.shortDesc || '')}</p>
            <div class="item-card-meta">
              ${subCount} subserviço(s) · ${planCount} plano(s) · ${delivCount} entregável(is)${hoverImg ? ' · 2 fotos na Home' : ''}
            </div>
            <div class="item-card-foot">
              <button type="button" class="btn btn-outline btn-sm" data-svc-edit="${escapeHTML(String(s.id))}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm" data-svc-subs="${escapeHTML(String(s.id))}">Subserviços</button>
              <button type="button" class="btn btn-danger btn-sm" data-svc-del="${escapeHTML(String(s.id))}">Eliminar</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-svc-edit]').forEach((b) => b.addEventListener('click', () => editService(b.dataset.svcEdit)));
  listEl.querySelectorAll('[data-svc-subs]').forEach((b) => {
    b.addEventListener('click', () => {
      state.svcSubParentFilter = b.dataset.svcSubs;
      switchServiceSubTab('sub');
      renderSubServicesList();
    });
  });
  listEl.querySelectorAll('[data-svc-del]').forEach((b) => b.addEventListener('click', () => deleteService(b.dataset.svcDel)));
}

function resetServiceForm() {
  const form = $('service-form');
  if (form) form.reset();
  if ($('svc-id')) $('svc-id').value = '';
  if ($('service-form-title')) $('service-form-title').textContent = 'Novo serviço principal';
  if ($('svc-number')) $('svc-number').value = String(state.services.length + 1).padStart(2, '0');
  if ($('svc-order')) $('svc-order').value = String(state.services.length + 1);
  if ($('svc-status')) $('svc-status').value = 'Publicado';
  if ($('svc-image-file')) $('svc-image-file').value = '';
  if ($('svc-preview')) {
    $('svc-preview').hidden = true;
    $('svc-preview').removeAttribute('src');
  }
  if ($('svc-remove-photo-btn')) $('svc-remove-photo-btn').hidden = true;
  state.svcRemovePhoto = false;
}

function editService(id) {
  const s = state.services.find((item) => String(item.id) === String(id));
  if (!s) return;
  $('service-form-panel').hidden = false;
  $('service-form-title').textContent = 'Editar serviço principal';
  $('svc-id').value = String(s.id);
  $('svc-number').value = s.numero || s.number || '';
  $('svc-category').value = s.categoria || s.category || '';
  $('svc-title').value = s.titulo || s.title || '';
  $('svc-order').value = String(s.ordem ?? 1);
  $('svc-status').value = s.estado || s.status || 'Publicado';
  $('svc-short').value = s.resumo_curto || s.shortDesc || '';
  $('svc-full').value = s.descricao_completa || s.fullDesc || '';
  $('svc-note').value = s.nota_planos || s.note || '';
  const ent = Array.isArray(s.entregaveis) ? s.entregaveis : (Array.isArray(s.deliverables) ? s.deliverables : []);
  $('svc-deliverables').value = ent.join('\n');
  $('svc-wide').checked = Boolean(s.destaque_largo ?? s.featuredWide);
  if ($('svc-image-file')) $('svc-image-file').value = '';
  state.svcRemovePhoto = false;
  const imgUrl = safeUrl(s.foto_url || '');
  if (imgUrl && $('svc-preview')) {
    $('svc-preview').src = imgUrl;
    $('svc-preview').hidden = false;
    if ($('svc-remove-photo-btn')) $('svc-remove-photo-btn').hidden = false;
  } else {
    if ($('svc-preview')) {
      $('svc-preview').hidden = true;
      $('svc-preview').removeAttribute('src');
    }
    if ($('svc-remove-photo-btn')) $('svc-remove-photo-btn').hidden = true;
  }
  $('service-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleServiceSubmit(e) {
  e.preventDefault();
  if (!canManageAccounts()) {
    showToast('Apenas Controlador Geral, Administrador ou IT / Software podem alterar serviços.', true);
    return;
  }
  const btn = $('svc-save-btn');
  const existingId = $('svc-id').value.trim();
  const numero = $('svc-number').value.trim() || '01';
  const categoria = $('svc-category').value.trim();
  const titulo = $('svc-title').value.trim();
  const ordem = $('svc-order').value || '0';
  const estado = $('svc-status').value === 'Rascunho' ? 'Rascunho' : 'Publicado';
  const resumoCurto = $('svc-short').value.trim();
  const descricaoCompleta = $('svc-full').value.trim();
  const notaPlanos = $('svc-note').value.trim();
  const entregaveis = $('svc-deliverables').value;
  const destaqueLargo = $('svc-wide').checked;
  const fileInput = $('svc-image-file');

  if (categoria.length < 2 || titulo.length < 2 || resumoCurto.length < 5) {
    showToast('Preencha categoria, título e resumo curto do serviço.', true);
    return;
  }

  const fd = new FormData();
  fd.append('numero', numero);
  fd.append('categoria', categoria);
  fd.append('titulo', titulo);
  fd.append('ordem', ordem);
  fd.append('estado', estado);
  fd.append('resumo_curto', resumoCurto);
  fd.append('descricao_completa', descricaoCompleta);
  fd.append('nota_planos', notaPlanos);
  fd.append('entregaveis_texto', entregaveis);
  fd.append('destaque_largo', destaqueLargo ? 'true' : 'false');
  if (state.svcRemovePhoto) fd.append('remover_foto', 'true');
  if (fileInput && fileInput.files && fileInput.files[0]) {
    fd.append('foto', fileInput.files[0]);
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';
  try {
    const url = existingId ? `/api/admin/servicos/${encodeURIComponent(existingId)}` : '/api/admin/servicos';
    const method = existingId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: { 'X-Requested-With': 'GSTech' },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Não foi possível guardar o serviço.');
    }
    showToast(existingId ? 'Serviço atualizado com sucesso.' : 'Serviço criado com sucesso.');
    $('service-form-panel').hidden = true;
    resetServiceForm();
    await loadServicosFromDb();
    renderServices();
    renderOverview();
  } catch (err) {
    showToast(err.message || 'Erro ao guardar serviço.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Serviço';
  }
}

function deleteService(id) {
  const s = state.services.find((item) => String(item.id) === String(id));
  if (!s) return;
  const subCount = state.subservices.filter((sub) => String(sub.servico_id) === String(id)).length;
  openModal(
    'Eliminar serviço principal',
    `<p>Tem a certeza de que pretende eliminar <strong>${escapeHTML(s.titulo || s.title)}</strong>${subCount ? ` e os seus <strong>${subCount} subserviço(s)</strong> e planos associados` : ''}?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    try {
      const res = await fetch(`/api/admin/servicos/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível eliminar o serviço.');
      closeModal();
      showToast('Serviço eliminado.');
      await loadServicosFromDb();
      renderServices();
      renderOverview();
    } catch (err) {
      showToast(err.message || 'Erro ao eliminar serviço.', true);
    }
  });
}

function renderSubServicesList() {
  const tabsEl = $('sub-parent-filter-tabs');
  const listEl = $('subservices-list');
  if (!listEl || !tabsEl) return;

  const currentParent = state.svcSubParentFilter || 'Todos';
  tabsEl.innerHTML = [
    `<button type="button" class="filter-chip${currentParent === 'Todos' ? ' is-active' : ''}" data-subpar="Todos">Todos (${state.subservices.length})</button>`,
    ...state.services.map((s) => {
      const count = state.subservices.filter((sub) => String(sub.servico_id) === String(s.id)).length;
      return `<button type="button" class="filter-chip${String(currentParent) === String(s.id) ? ' is-active' : ''}" data-subpar="${escapeHTML(String(s.id))}">${escapeHTML(s.categoria || s.category || s.titulo)} (${count})</button>`;
    }),
  ].join('');
  tabsEl.querySelectorAll('[data-subpar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.svcSubParentFilter = btn.dataset.subpar;
      renderSubServicesList();
    });
  });

  const q = ($('sub-search')?.value || '').trim().toLowerCase();
  const serviceById = new Map(state.services.map((s) => [String(s.id), s]));
  const filtered = state.subservices.filter((sub) => {
    const matchPar = currentParent === 'Todos' || String(sub.servico_id) === String(currentParent);
    const parent = serviceById.get(String(sub.servico_id));
    const hay = `${sub.titulo || sub.title || ''} ${sub.resumo_curto || sub.shortDesc || ''} ${parent?.categoria || ''}`.toLowerCase();
    return matchPar && (!q || hay.includes(q));
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhum subserviço encontrado. Clique em <strong>+ Novo Subserviço</strong> para adicionar.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((sub) => {
      const parent = serviceById.get(String(sub.servico_id));
      const parentName = parent ? (parent.categoria || parent.category || parent.titulo) : 'Serviço';
      const img = safeUrl(sub.foto_url || sub.image || '');
      const st = sub.estado || sub.status || 'Publicado';
      const planCount = state.valores.filter((v) => String(v.sub_servico_id) === String(sub.id)).length;
      return `
        <article class="item-card">
          ${
            img
              ? `<div class="item-card-media">
                   <img src="${escapeHTML(img)}" alt="${escapeHTML(sub.foto_alt || sub.imageAlt || sub.titulo)}" loading="lazy" />
                   <div class="item-card-badges">
                     <span class="pill pill-gray">${escapeHTML(parentName)}</span>
                     <span class="pill ${st === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(st)}</span>
                   </div>
                 </div>`
              : `<div style="padding:1rem 1.2rem 0;display:flex;justify-content:space-between;gap:0.5rem;">
                   <span class="pill pill-gray">${escapeHTML(parentName)}</span>
                   <span class="pill ${st === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(st)}</span>
                 </div>`
          }
          <div class="item-card-body">
            <h3>${escapeHTML(sub.numero || '')} · ${escapeHTML(sub.titulo || sub.title || '')}</h3>
            <p>${escapeHTML(sub.resumo_curto || sub.shortDesc || '')}</p>
            <div class="item-card-meta">
              ${planCount} plano(s) de pagamento${sub.preco_label ? ` · ${escapeHTML(sub.preco_label)}` : ''}
            </div>
            <div class="item-card-foot">
              <button type="button" class="btn btn-outline btn-sm" data-sub-edit="${escapeHTML(String(sub.id))}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm" data-sub-plans="${escapeHTML(String(sub.id))}">Planos (${planCount})</button>
              <button type="button" class="btn btn-danger btn-sm" data-sub-del="${escapeHTML(String(sub.id))}">Eliminar</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-sub-edit]').forEach((b) => b.addEventListener('click', () => editSubService(b.dataset.subEdit)));
  listEl.querySelectorAll('[data-sub-plans]').forEach((b) => {
    b.addEventListener('click', () => {
      state.svcValSubFilter = b.dataset.subPlans;
      switchServiceSubTab('valores');
      populateServiceSelects();
      renderValoresTable();
    });
  });
  listEl.querySelectorAll('[data-sub-del]').forEach((b) => b.addEventListener('click', () => deleteSubService(b.dataset.subDel)));
}

function resetSubServiceForm() {
  const form = $('subservice-form');
  if (form) form.reset();
  populateServiceSelects();
  if ($('sub-id')) $('sub-id').value = '';
  if ($('subservice-form-title')) $('subservice-form-title').textContent = 'Novo subserviço';
  if ($('sub-parent') && state.svcSubParentFilter && state.svcSubParentFilter !== 'Todos') {
    $('sub-parent').value = String(state.svcSubParentFilter);
  }
  if ($('sub-number')) $('sub-number').value = String(state.subservices.length + 1).padStart(2, '0');
  if ($('sub-order')) $('sub-order').value = String(state.subservices.length + 1);
  if ($('sub-status')) $('sub-status').value = 'Publicado';
  if ($('sub-image-file')) $('sub-image-file').value = '';
  if ($('sub-preview')) {
    $('sub-preview').hidden = true;
    $('sub-preview').removeAttribute('src');
  }
  if ($('sub-remove-photo-btn')) $('sub-remove-photo-btn').hidden = true;
  state.subRemovePhoto = false;
}

function editSubService(id) {
  const sub = state.subservices.find((item) => String(item.id) === String(id));
  if (!sub) return;
  populateServiceSelects();
  $('subservice-form-panel').hidden = false;
  $('subservice-form-title').textContent = 'Editar subserviço';
  $('sub-id').value = String(sub.id);
  $('sub-parent').value = String(sub.servico_id || '');
  $('sub-number').value = sub.numero || sub.number || '';
  $('sub-title').value = sub.titulo || sub.title || '';
  $('sub-tag').value = sub.tag_resumo || sub.summaryTag || '';
  $('sub-price-label').value = sub.preco_label || sub.priceLabel || '';
  $('sub-order').value = String(sub.ordem ?? 1);
  $('sub-status').value = sub.estado || sub.status || 'Publicado';
  $('sub-short').value = sub.resumo_curto || sub.shortDesc || '';
  $('sub-full').value = sub.descricao_completa || sub.fullDesc || '';
  const ent = Array.isArray(sub.entregaveis) ? sub.entregaveis : (Array.isArray(sub.deliverables) ? sub.deliverables : []);
  $('sub-deliverables').value = ent.join('\n');
  const exs = Array.isArray(sub.exemplos) ? sub.exemplos : (Array.isArray(sub.examples) ? sub.examples : []);
  $('sub-examples').value = exs
    .map((ex) => {
      if (typeof ex === 'string') return ex;
      return [ex.name || '', ex.meta || '', ex.url || '', ex.cta || ''].join(' | ').replace(/(\s*\|\s*)+$/, '');
    })
    .filter(Boolean)
    .join('\n');
  $('sub-alt').value = sub.foto_alt || sub.imageAlt || '';
  if ($('sub-image-file')) $('sub-image-file').value = '';
  state.subRemovePhoto = false;
  const imgUrl = safeUrl(sub.foto_url || sub.image || '');
  if (imgUrl && $('sub-preview')) {
    $('sub-preview').src = imgUrl;
    $('sub-preview').hidden = false;
    if ($('sub-remove-photo-btn')) $('sub-remove-photo-btn').hidden = false;
  } else {
    if ($('sub-preview')) {
      $('sub-preview').hidden = true;
      $('sub-preview').removeAttribute('src');
    }
    if ($('sub-remove-photo-btn')) $('sub-remove-photo-btn').hidden = true;
  }
  $('subservice-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleSubServiceSubmit(e) {
  e.preventDefault();
  if (!canManageAccounts()) {
    showToast('Apenas Controlador Geral, Administrador ou IT / Software podem alterar subserviços.', true);
    return;
  }
  const btn = $('sub-save-btn');
  const existingId = $('sub-id').value.trim();
  const servicoId = $('sub-parent').value.trim();
  const titulo = $('sub-title').value.trim();
  const resumoCurto = $('sub-short').value.trim();

  if (!servicoId || titulo.length < 2 || resumoCurto.length < 5) {
    showToast('Selecione o serviço principal e preencha o título e resumo curto.', true);
    return;
  }

  const fd = new FormData();
  fd.append('servico_id', servicoId);
  fd.append('numero', $('sub-number').value.trim() || '01');
  fd.append('titulo', titulo);
  fd.append('tag_resumo', $('sub-tag').value.trim());
  fd.append('preco_label', $('sub-price-label').value.trim());
  fd.append('ordem', $('sub-order').value || '0');
  fd.append('estado', $('sub-status').value === 'Rascunho' ? 'Rascunho' : 'Publicado');
  fd.append('resumo_curto', resumoCurto);
  fd.append('descricao_completa', $('sub-full').value.trim());
  fd.append('entregaveis_texto', $('sub-deliverables').value);
  fd.append('exemplos_texto', $('sub-examples').value);
  fd.append('foto_alt', $('sub-alt').value.trim());
  if (state.subRemovePhoto) fd.append('remover_foto', 'true');
  const fileInput = $('sub-image-file');
  if (fileInput && fileInput.files && fileInput.files[0]) {
    fd.append('foto', fileInput.files[0]);
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';
  try {
    const url = existingId ? `/api/admin/servicos-sub/${encodeURIComponent(existingId)}` : '/api/admin/servicos-sub';
    const method = existingId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: { 'X-Requested-With': 'GSTech' },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Não foi possível guardar o subserviço.');
    }
    showToast(existingId ? 'Subserviço atualizado com sucesso.' : 'Subserviço criado com sucesso.');
    $('subservice-form-panel').hidden = true;
    resetSubServiceForm();
    await loadServicosFromDb();
    renderServices();
  } catch (err) {
    showToast(err.message || 'Erro ao guardar subserviço.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Subserviço';
  }
}

function deleteSubService(id) {
  const sub = state.subservices.find((item) => String(item.id) === String(id));
  if (!sub) return;
  const planCount = state.valores.filter((v) => String(v.sub_servico_id) === String(id)).length;
  openModal(
    'Eliminar subserviço',
    `<p>Tem a certeza de que pretende eliminar <strong>${escapeHTML(sub.titulo || sub.title)}</strong>${planCount ? ` e os seus <strong>${planCount} plano(s)</strong> associados` : ''}?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    try {
      const res = await fetch(`/api/admin/servicos-sub/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível eliminar o subserviço.');
      closeModal();
      showToast('Subserviço eliminado.');
      await loadServicosFromDb();
      renderServices();
    } catch (err) {
      showToast(err.message || 'Erro ao eliminar subserviço.', true);
    }
  });
}

function renderValoresTable() {
  const tbody = $('valores-table-body');
  if (!tbody) return;

  const subFilter = state.svcValSubFilter || 'Todos';
  const q = ($('val-search')?.value || '').trim().toLowerCase();
  const serviceById = new Map(state.services.map((s) => [String(s.id), s]));
  const subById = new Map(state.subservices.map((sub) => [String(sub.id), sub]));

  const filtered = state.valores.filter((v) => {
    const matchSub = subFilter === 'Todos' || String(v.sub_servico_id) === String(subFilter);
    const sub = subById.get(String(v.sub_servico_id));
    const parent = sub ? serviceById.get(String(sub.servico_id)) : null;
    const hay = `${v.nome || ''} ${v.tag || ''} ${v.subtitulo || ''} ${sub?.titulo || ''} ${parent?.categoria || ''}`.toLowerCase();
    return matchSub && (!q || hay.includes(q));
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:2rem;color:#64748b;">Nenhum plano encontrado para este filtro.</td></tr>`;
    return;
  }

  const billingLabels = {
    'one-time': 'Único',
    recurring: 'Recorrente',
    custom: 'Sob consulta',
  };

  tbody.innerHTML = filtered
    .map((v) => {
      const sub = subById.get(String(v.sub_servico_id));
      const parent = sub ? serviceById.get(String(sub.servico_id)) : null;
      const billing = v.tipo_cobranca || v.billingType || 'one-time';
      let priceHtml = 'Sob consulta';
      if (billing === 'one-time') {
        priceHtml = `${escapeHTML(formatMoneyCFA(v.preco))}${v.periodo_label ? `<br><small style="color:#64748b;">${escapeHTML(v.periodo_label)}</small>` : ''}`;
      } else if (billing === 'recurring') {
        priceHtml = `${escapeHTML(formatMoneyCFA(v.preco_mensal))}/mês${v.preco_anual ? `<br><small style="color:#64748b;">Anual: ${escapeHTML(formatMoneyCFA(v.preco_anual))}/mês</small>` : ''}`;
      } else {
        priceHtml = escapeHTML(v.preco_texto || 'Sob consulta');
      }
      const active = v.ativo !== false;
      return `
        <tr>
          <td>
            <strong>${escapeHTML(v.nome || v.name || '')}</strong>
            ${v.destaque ? ' <span class="pill pill-blue" style="margin-left:4px;">Destaque</span>' : ''}
            ${v.tag ? `<br><small style="color:#64748b;">${escapeHTML(v.tag)}</small>` : ''}
          </td>
          <td>
            ${escapeHTML(parent ? (parent.categoria || parent.titulo) : '—')}<br>
            <small style="color:#64748b;">${escapeHTML(sub ? sub.titulo : '—')}</small>
          </td>
          <td><span class="pill pill-gray">${escapeHTML(billingLabels[billing] || billing)}</span></td>
          <td>${priceHtml}</td>
          <td><span class="pill ${active ? 'pill-green' : 'pill-orange'}">${active ? 'Ativo' : 'Oculto'}</span></td>
          <td>
            <div style="display:flex;gap:0.4rem;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-sm" data-val-edit="${escapeHTML(String(v.id))}">Editar</button>
              <button type="button" class="btn btn-danger btn-sm" data-val-del="${escapeHTML(String(v.id))}">Eliminar</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-val-edit]').forEach((b) => b.addEventListener('click', () => editValor(b.dataset.valEdit)));
  tbody.querySelectorAll('[data-val-del]').forEach((b) => b.addEventListener('click', () => deleteValor(b.dataset.valDel)));
}

function resetValorForm() {
  const form = $('valor-form');
  if (form) form.reset();
  populateServiceSelects();
  if ($('val-id')) $('val-id').value = '';
  if ($('valor-form-title')) $('valor-form-title').textContent = 'Novo plano / valor';
  if ($('val-sub') && state.svcValSubFilter && state.svcValSubFilter !== 'Todos') {
    $('val-sub').value = String(state.svcValSubFilter);
  }
  if ($('val-billing')) $('val-billing').value = 'one-time';
  if ($('val-price')) $('val-price').value = '0';
  if ($('val-monthly')) $('val-monthly').value = '0';
  if ($('val-annual')) $('val-annual').value = '0';
  if ($('val-order')) $('val-order').value = '1';
  if ($('val-active')) $('val-active').checked = true;
  if ($('val-featured')) $('val-featured').checked = false;
  syncBillingFieldVisibility();
}

function editValor(id) {
  const v = state.valores.find((item) => String(item.id) === String(id));
  if (!v) return;
  populateServiceSelects();
  $('valor-form-panel').hidden = false;
  $('valor-form-title').textContent = 'Editar plano / valor';
  $('val-id').value = String(v.id);
  $('val-sub').value = String(v.sub_servico_id || '');
  $('val-billing').value = v.tipo_cobranca || v.billingType || 'one-time';
  $('val-name').value = v.nome || v.name || '';
  $('val-tag').value = v.tag || '';
  $('val-subtitle').value = v.subtitulo || v.subtitle || '';
  $('val-price').value = String(v.preco ?? 0);
  $('val-period').value = v.periodo_label || v.periodLabel || '';
  $('val-monthly').value = String(v.preco_mensal ?? 0);
  $('val-annual').value = String(v.preco_anual ?? 0);
  $('val-price-text').value = v.preco_texto || v.priceLabel || '';
  $('val-cta').value = v.cta_texto || v.ctaLabel || '';
  $('val-order').value = String(v.ordem ?? 1);
  const funcs = Array.isArray(v.funcionalidades) ? v.funcionalidades : (Array.isArray(v.features) ? v.features : []);
  $('val-features').value = funcs.join('\n');
  $('val-featured').checked = Boolean(v.destaque ?? v.featured);
  $('val-active').checked = v.ativo !== false;
  syncBillingFieldVisibility();
  $('valor-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleValorSubmit(e) {
  e.preventDefault();
  if (!canManageAccounts()) {
    showToast('Apenas Controlador Geral, Administrador ou IT / Software podem alterar planos.', true);
    return;
  }
  const btn = $('val-save-btn');
  const existingId = $('val-id').value.trim();
  const payload = {
    sub_servico_id: $('val-sub').value.trim(),
    tipo_cobranca: $('val-billing').value,
    nome: $('val-name').value.trim(),
    tag: $('val-tag').value.trim(),
    subtitulo: $('val-subtitle').value.trim(),
    preco: Number($('val-price').value || 0),
    periodo_label: $('val-period').value.trim(),
    preco_mensal: Number($('val-monthly').value || 0),
    preco_anual: Number($('val-annual').value || 0),
    preco_texto: $('val-price-text').value.trim(),
    cta_texto: $('val-cta').value.trim() || 'Pedir proposta',
    ordem: Number($('val-order').value || 0),
    funcionalidades_texto: $('val-features').value,
    destaque: $('val-featured').checked,
    ativo: $('val-active').checked,
  };

  if (!payload.sub_servico_id || payload.nome.length < 2) {
    showToast('Selecione o subserviço e informe o nome do plano.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';
  try {
    const url = existingId ? `/api/admin/servicos-valores/${encodeURIComponent(existingId)}` : '/api/admin/servicos-valores';
    const method = existingId ? 'PATCH' : 'POST';
    const res = await fetch(url, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'GSTech',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Não foi possível guardar o plano.');
    }
    showToast(existingId ? 'Plano atualizado com sucesso.' : 'Plano criado com sucesso.');
    $('valor-form-panel').hidden = true;
    resetValorForm();
    await loadServicosFromDb();
    renderServices();
  } catch (err) {
    showToast(err.message || 'Erro ao guardar plano.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Plano';
  }
}

function deleteValor(id) {
  const v = state.valores.find((item) => String(item.id) === String(id));
  if (!v) return;
  openModal(
    'Eliminar plano',
    `<p>Tem a certeza de que pretende eliminar o plano <strong>${escapeHTML(v.nome || v.name)}</strong>?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    try {
      const res = await fetch(`/api/admin/servicos-valores/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível eliminar o plano.');
      closeModal();
      showToast('Plano eliminado.');
      await loadServicosFromDb();
      renderServices();
    } catch (err) {
      showToast(err.message || 'Erro ao eliminar plano.', true);
    }
  });
}

// 2B. Projects (projetos table in PostgreSQL)
function renderProjects() {
  const listEl = $('projects-list');
  const tabsEl = $('prj-filter-tabs');
  if (!listEl || !tabsEl) return;

  const canManage = isAccountManagerUser();
  if ($('new-project-btn')) $('new-project-btn').hidden = state.pgAuth && !canManage;

  const statuses = ['Todos', 'Publicado', 'Em curso', 'Rascunho'];
  if (!statuses.includes(state.prjFilter)) state.prjFilter = 'Todos';

  tabsEl.innerHTML = statuses
    .map(
      (st) => `<button type="button" class="filter-chip${state.prjFilter === st ? ' is-active' : ''}" data-pstatus="${escapeHTML(st)}">${escapeHTML(st)}</button>`
    )
    .join('');
  tabsEl.querySelectorAll('[data-pstatus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.prjFilter = btn.dataset.pstatus;
      renderProjects();
    });
  });

  const q = (($('prj-search') && $('prj-search').value) || '').trim().toLowerCase();
  const filtered = state.projects.filter((p) => {
    const matchStatus = state.prjFilter === 'Todos' || p.status === state.prjFilter;
    const matchQ = !q || `${p.nome} ${p.title} ${p.category} ${p.client} ${p.summary}`.toLowerCase().includes(q);
    return matchStatus && matchQ;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhum projeto encontrado para este filtro. Clique em <strong>+ Novo Projeto</strong>.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((p) => {
      const img = safeUrl(p.image);
      const extUrl = safeUrl(p.url);
      const badgeClass = p.status === 'Publicado' ? 'pill-green' : (p.status === 'Em curso' ? 'pill-blue' : 'pill-orange');
      return `
        <article class="item-card">
          <div class="item-card-media">
            ${img ? `<img src="${escapeHTML(img)}" alt="${escapeHTML(p.imageAlt || p.title)}" loading="lazy" />` : ''}
            <div class="item-card-badges">
              <span class="pill ${badgeClass}">${escapeHTML(p.status)}</span>
              <span class="pill pill-blue">${escapeHTML(String(p.year || p.ano))}</span>
            </div>
          </div>
          <div class="item-card-body">
            <div class="item-card-meta">${escapeHTML(p.category)}${p.client ? ` · ${escapeHTML(p.client)}` : ''}</div>
            <h3>${escapeHTML(p.nome || p.metric)}</h3>
            <p style="font-weight:600;color:#111827;margin-bottom:0.25rem;">${escapeHTML(p.title)}</p>
            <p>${escapeHTML(p.summary || '')}</p>
            <div class="item-card-foot">
              ${extUrl ? `<a class="btn btn-outline btn-sm" href="${escapeHTML(extUrl)}" target="_blank" rel="noopener noreferrer">${escapeHTML(p.urlLabel || 'Abrir link')}</a>` : ''}
              ${!state.pgAuth || canManage ? `<button type="button" class="btn btn-outline btn-sm" data-prj-edit="${escapeHTML(p.id)}">Editar</button>` : ''}
              ${!state.pgAuth || canManage ? `<button type="button" class="btn btn-danger btn-sm" data-prj-del="${escapeHTML(p.id)}">Eliminar</button>` : ''}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-prj-edit]').forEach((b) => b.addEventListener('click', () => editProjectItem(b.dataset.prjEdit)));
  listEl.querySelectorAll('[data-prj-del]').forEach((b) => b.addEventListener('click', () => deleteProjectItem(b.dataset.prjDel)));
}

function resetProjectForm() {
  if (!$('project-form')) return;
  $('project-form').reset();
  $('prj-id').value = '';
  $('prj-order').value = String(state.projects.length + 1);
  $('project-form-title').textContent = 'Novo projeto';
  populateProjectYearSelect(new Date().getFullYear());
  state.prjRemovePhoto = false;
  if ($('prj-image-file')) $('prj-image-file').value = '';
  if ($('prj-preview')) {
    $('prj-preview').hidden = true;
    $('prj-preview').removeAttribute('src');
  }
  if ($('prj-remove-photo-btn')) $('prj-remove-photo-btn').hidden = true;
}

function editProjectItem(id) {
  const p = state.projects.find((item) => item.id === id);
  if (!p) return;
  $('project-form-panel').hidden = false;
  $('project-form-title').textContent = `Editar projeto: ${p.nome || p.metric}`;
  $('prj-id').value = p.id;
  $('prj-name').value = p.nome || p.metric || '';
  $('prj-category').value = p.category || '';
  $('prj-title').value = p.title || '';
  $('prj-client').value = p.client || '';
  populateProjectYearSelect(p.year || p.ano);
  $('prj-status').value = p.status || 'Publicado';
  $('prj-order').value = String(p.ordem ?? 0);
  $('prj-url').value = p.url || '';
  $('prj-url-label').value = p.urlLabel || '';
  $('prj-summary').value = p.summary || '';
  $('prj-challenge').value = p.challenge || '';
  $('prj-solution').value = p.solution || '';
  $('prj-outcomes').value = Array.isArray(p.outcomes) ? p.outcomes.join('\n') : '';
  $('prj-alt').value = p.imageAlt || '';
  state.prjRemovePhoto = false;
  if ($('prj-image-file')) $('prj-image-file').value = '';
  const img = safeUrl(p.image);
  if (img && $('prj-preview')) {
    $('prj-preview').src = img;
    $('prj-preview').hidden = false;
    if ($('prj-remove-photo-btn')) $('prj-remove-photo-btn').hidden = false;
  } else if ($('prj-preview')) {
    $('prj-preview').hidden = true;
    $('prj-preview').removeAttribute('src');
    if ($('prj-remove-photo-btn')) $('prj-remove-photo-btn').hidden = true;
  }
  $('project-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleProjectSubmit(e) {
  e.preventDefault();
  if (!state.pgAuth) {
    showToast('Inicie sessão no painel com a sua conta para gerir projetos.', true);
    return;
  }
  const btn = $('prj-save-btn');
  const existingId = $('prj-id').value.trim();
  const nome = $('prj-name').value.trim();
  const categoria = $('prj-category').value.trim() || 'Software';
  const titulo = $('prj-title').value.trim();
  const cliente = $('prj-client').value.trim();
  const ano = $('prj-year').value.trim();
  const estado = $('prj-status').value;
  const ordem = $('prj-order').value.trim() || '0';
  const linkUrl = $('prj-url').value.trim();
  const linkLabel = $('prj-url-label').value.trim();
  const resumo = $('prj-summary').value.trim();
  const desafio = $('prj-challenge').value.trim();
  const solucao = $('prj-solution').value.trim();
  const resultadosTexto = $('prj-outcomes').value.trim();
  const fotoAlt = $('prj-alt').value.trim();
  const fileInput = $('prj-image-file');
  const photoFile = fileInput && fileInput.files ? fileInput.files[0] : null;

  if (nome.length < 2 || titulo.length < 2) {
    showToast('Preencha o nome e o título do projeto.', true);
    return;
  }
  if (linkUrl && !/^https?:\/\//i.test(linkUrl)) {
    showToast('O link do projeto deve começar com https:// ou http://.', true);
    return;
  }
  if (photoFile) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
      showToast('Selecione apenas imagens JPG, PNG ou WEBP.', true);
      return;
    }
    if (photoFile.size > 10 * 1024 * 1024) {
      showToast('A imagem deve ter no máximo 10 MB antes da compressão.', true);
      return;
    }
  }

  btn.disabled = true;
  btn.textContent = photoFile ? 'A comprimir e enviar...' : 'A guardar...';

  try {
    const fd = new FormData();
    fd.append('nome', nome);
    fd.append('categoria', categoria);
    fd.append('titulo', titulo);
    fd.append('cliente', cliente);
    fd.append('ano', ano);
    fd.append('estado', estado);
    fd.append('ordem', ordem);
    fd.append('link_url', linkUrl);
    fd.append('link_label', linkLabel);
    fd.append('resumo', resumo);
    fd.append('desafio', desafio);
    fd.append('solucao', solucao);
    fd.append('resultados_texto', resultadosTexto);
    fd.append('foto_alt', fotoAlt || titulo);
    if (photoFile) {
      fd.append('foto', photoFile);
    } else if (existingId && state.prjRemovePhoto) {
      fd.append('remover_foto', 'true');
    }

    const res = await fetch(
      existingId ? `/api/admin/projetos/${encodeURIComponent(existingId)}` : '/api/admin/projetos',
      {
        method: existingId ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
        body: fd,
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Não foi possível guardar o projeto na base de dados.');
    }

    await loadProjetosFromDb();
    renderProjects();
    showToast(existingId ? 'Projeto atualizado com sucesso.' : 'Projeto criado com sucesso.');
    $('project-form-panel').hidden = true;
    resetProjectForm();
  } catch (err) {
    showToast(err.message || 'Erro ao guardar o projeto.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Projeto';
  }
}

async function deleteProjectItem(id) {
  const p = state.projects.find((item) => item.id === id);
  if (!p) return;
  if (!state.pgAuth) {
    showToast('Inicie sessão no painel com a sua conta para remover projetos.', true);
    return;
  }
  openModal(
    'Eliminar projeto',
    `<p>Tem a certeza de que pretende eliminar o projeto <strong>${escapeHTML(p.nome || p.title)}</strong>?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    try {
      const res = await fetch(`/api/admin/projetos/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
      });
      const data = await res.json().catch(() => ({}));
      closeModal();
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Não foi possível eliminar o projeto.', true);
        return;
      }
      await loadProjetosFromDb();
      renderProjects();
      showToast('Projeto eliminado.');
    } catch {
      closeModal();
      showToast('Falha de ligação ao eliminar o projeto.', true);
    }
  });
}

// 3. Gallery / Memórias (admin_memorias)
function renderGallery() {
  const canManage = isAccountManagerUser();
  if ($('seed-gallery-btn')) $('seed-gallery-btn').hidden = Boolean(state.pgAuth);
  if ($('new-gallery-btn')) $('new-gallery-btn').hidden = state.pgAuth && !canManage;

  const years = ['Todos', ...[...new Set(state.gallery.map((g) => String(g.year)))].sort((a, b) => Number(b) - Number(a))];
  if (state.galYear !== 'Todos' && !years.includes(state.galYear)) {
    state.galYear = 'Todos';
  }
  const tabsEl = $('gal-filter-tabs');
  tabsEl.innerHTML = years
    .map(
      (y) => `<button type="button" class="filter-chip${state.galYear === y ? ' is-active' : ''}" data-gyear="${escapeHTML(y)}">${escapeHTML(y)}</button>`
    )
    .join('');
  tabsEl.querySelectorAll('[data-gyear]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.galYear = btn.dataset.gyear;
      renderGallery();
    });
  });

  const q = ($('gal-search').value || '').trim().toLowerCase();
  const filtered = state.gallery.filter((g) => {
    const matchYear = state.galYear === 'Todos' || String(g.year) === state.galYear;
    const matchQ = !q || `${g.title} ${g.eventType} ${g.location} ${g.description}`.toLowerCase().includes(q);
    return matchYear && matchQ;
  });

  const listEl = $('gallery-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhuma memória registada para este filtro. Clique em <strong>+ Nova Foto / Evento</strong>.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((g) => {
      const img = safeUrl(g.image);
      return `
        <article class="item-card">
          <div class="item-card-media">
            ${img ? `<img src="${escapeHTML(img)}" alt="${escapeHTML(g.alt || g.title)}" loading="lazy" />` : ''}
            <div class="item-card-badges">
              <span class="pill pill-blue">${escapeHTML(g.year)}</span>
              <span class="pill ${g.status === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(g.status)}</span>
            </div>
          </div>
          <div class="item-card-body">
            <div class="item-card-meta">${escapeHTML(g.dateLabel)} · ${escapeHTML(g.eventType)} · ${escapeHTML(g.location)}</div>
            <h3>${escapeHTML(g.title)}</h3>
            <p>${escapeHTML(g.description)}</p>
            <div class="item-card-foot">
              ${!state.pgAuth || canManage ? `<button type="button" class="btn btn-outline btn-sm" data-gal-edit="${escapeHTML(g.id)}">Editar</button>` : ''}
              ${!state.pgAuth || canManage ? `<button type="button" class="btn btn-outline btn-sm" data-gal-toggle="${escapeHTML(g.id)}">${g.status === 'Publicado' ? 'Ocultar' : 'Publicar'}</button>` : ''}
              ${!state.pgAuth || canManage ? `<button type="button" class="btn btn-danger btn-sm" data-gal-del="${escapeHTML(g.id)}">Eliminar</button>` : ''}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-gal-edit]').forEach((b) => b.addEventListener('click', () => editGalleryItem(b.dataset.galEdit)));
  listEl.querySelectorAll('[data-gal-toggle]').forEach((b) => b.addEventListener('click', () => toggleGalleryStatus(b.dataset.galToggle)));
  listEl.querySelectorAll('[data-gal-del]').forEach((b) => b.addEventListener('click', () => deleteGalleryItem(b.dataset.galDel)));
}

function resetGalleryForm() {
  $('gallery-form').reset();
  $('gal-id').value = '';
  $('gallery-form-title').textContent = 'Publicar foto na galeria';
  const preview = $('gal-preview');
  if (preview) {
    preview.hidden = true;
    preview.removeAttribute('src');
  }
  if ($('gal-image-file')) $('gal-image-file').value = '';
  const today = new Date().toISOString().slice(0, 10);
  $('gal-date').value = today;
  populateGalleryYearSelect(today.slice(0, 4));
  $('gal-location').value = 'Bissau, Guiné-Bissau';
}

function editGalleryItem(id) {
  const g = state.gallery.find((item) => item.id === id);
  if (!g) return;
  $('gallery-form-panel').hidden = false;
  $('gallery-form-title').textContent = 'Editar foto da galeria';
  $('gal-id').value = g.id;
  populateGalleryYearSelect(g.year || (g.publishDate ? String(g.publishDate).slice(0, 4) : ''));
  $('gal-date').value = g.publishDate || '';
  $('gal-title').value = g.title || '';
  $('gal-event-type').value = g.eventType || 'Evento';
  $('gal-location').value = g.location || '';
  $('gal-desc').value = g.description || '';
  $('gal-alt').value = g.alt || '';
  $('gal-status').value = g.status || 'Publicado';
  if ($('gal-image-file')) $('gal-image-file').value = '';
  const preview = $('gal-preview');
  const imgUrl = safeUrl(g.image);
  if (preview) {
    if (imgUrl) {
      preview.src = imgUrl;
      preview.hidden = false;
    } else {
      preview.hidden = true;
      preview.removeAttribute('src');
    }
  }
  $('gallery-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleGallerySubmit(e) {
  e.preventDefault();
  const btn = $('gal-save-btn');
  const existingId = $('gal-id').value.trim();
  const year = $('gal-year').value.trim();
  const publishDate = $('gal-date').value.trim();
  const title = $('gal-title').value.trim();
  const eventType = $('gal-event-type').value;
  const location = $('gal-location').value.trim();
  const description = $('gal-desc').value.trim();
  const alt = $('gal-alt').value.trim();
  const status = $('gal-status').value === 'Rascunho' ? 'Rascunho' : 'Publicado';
  const fileInput = $('gal-image-file');
  const photoFile = fileInput && fileInput.files ? fileInput.files[0] : null;

  if (!/^[0-9]{4}$/.test(year) || !publishDate || title.length < 2 || !location || description.length < 4) {
    showToast('Preencha ano, data, título, localização e descrição.', true);
    return;
  }

  if (photoFile) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
      showToast('Selecione apenas imagens JPG, PNG ou WEBP.', true);
      return;
    }
    if (photoFile.size > 10 * 1024 * 1024) {
      showToast('A imagem deve ter no máximo 10 MB antes da compressão.', true);
      return;
    }
  }

  if (!existingId && !photoFile) {
    showToast('Carregue uma fotografia para registar esta memória.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = photoFile ? 'A comprimir e enviar...' : 'A guardar...';

  try {
    if (state.pgAuth) {
      const fd = new FormData();
      fd.append('ano', year);
      fd.append('data_publicacao', publishDate);
      fd.append('titulo', title);
      fd.append('tipo', eventType);
      fd.append('localizacao', location);
      fd.append('descricao', description);
      fd.append('texto_alternativo', alt || title);
      fd.append('estado', status);
      if (photoFile) fd.append('foto', photoFile);

      const res = await fetch(
        existingId ? `/api/admin/memorias/${encodeURIComponent(existingId)}` : '/api/admin/memorias',
        {
          method: existingId ? 'PATCH' : 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'GSTech' },
          body: fd,
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Não foi possível guardar a memória na base de dados.');
      }
      await loadMemoriasFromDb();
      renderOverview();
      renderGallery();
      showToast(existingId ? 'Memória atualizada com sucesso.' : 'Memória guardada no PostgreSQL e R2.');
      $('gallery-form-panel').hidden = true;
      resetGalleryForm();
      return;
    }

    let image = '';
    if (photoFile) {
      image = await uploadImageFile(photoFile);
    } else if (existingId) {
      const current = state.gallery.find((x) => x.id === existingId);
      image = current ? current.image : '';
    }
    if (!image) {
      showToast('Envie uma fotografia.', true);
      return;
    }

    const id = existingId || slugId('gal', `${year}-${title}`);
    const payload = {
      year,
      publishDate: publishDate.slice(0, 40),
      dateLabel: formatDateLabel(publishDate).slice(0, 60),
      title: title.slice(0, 140),
      eventType: eventType.slice(0, 60),
      location: location.slice(0, 120),
      description: description.slice(0, 2000),
      image: image.slice(0, 500),
      alt: (alt || title).slice(0, 200),
      status,
    };

    if (state.demoMode) {
      if (existingId) {
        const idx = state.gallery.findIndex((x) => x.id === existingId);
        if (idx >= 0) state.gallery[idx] = { ...state.gallery[idx], ...payload };
      } else {
        state.gallery.unshift({ id, ...payload });
      }
      persistDemoState();
      await logActivity(`${existingId ? 'Foto atualizada' : 'Nova foto publicada'} (${year}): ${payload.title}`, 'gallery');
      renderAll();
    } else {
      const { db } = await getFirebase();
      const ref = doc(db, 'gallery', id);
      if (existingId) {
        await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, { ...payload, ownerId: state.user.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      await logActivity(`${existingId ? 'Foto atualizada' : 'Nova foto publicada'} (${year}): ${payload.title}`, 'gallery');
      await loadAllData();
    }

    showToast(existingId ? 'Foto atualizada com sucesso.' : 'Foto publicada na galeria.');
    $('gallery-form-panel').hidden = true;
    resetGalleryForm();
  } catch (err) {
    showToast(err.message || 'Não foi possível guardar a foto.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Foto';
  }
}

async function toggleGalleryStatus(id) {
  const g = state.gallery.find((item) => item.id === id);
  if (!g) return;
  const next = g.status === 'Publicado' ? 'Rascunho' : 'Publicado';
  if (state.pgAuth) {
    try {
      const res = await fetch(`/api/admin/memorias/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GSTech' },
        body: JSON.stringify({ estado: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao alterar estado.');
      await loadMemoriasFromDb();
      renderOverview();
      renderGallery();
      showToast(`Estado alterado para ${next}.`);
    } catch (err) {
      showToast(err.message || 'Erro ao alterar estado.', true);
    }
    return;
  }
  if (state.demoMode) {
    g.status = next;
    persistDemoState();
    await logActivity(`Foto "${g.title}" alterada para ${next}`, 'gallery');
    renderAll();
    showToast(`Estado alterado para ${next}.`);
    return;
  }
  try {
    const { db } = await getFirebase();
    await updateDoc(doc(db, 'gallery', id), { status: next, updatedAt: serverTimestamp() });
    await logActivity(`Foto "${g.title}" alterada para ${next}`, 'gallery');
    showToast(`Estado alterado para ${next}.`);
    await loadAllData();
  } catch (err) {
    await handleFirestoreError(err, OperationType.UPDATE, `gallery/${id}`);
  }
}

async function deleteGalleryItem(id) {
  const g = state.gallery.find((item) => item.id === id);
  if (!g) return;
  openModal(
    'Eliminar foto',
    `<p>Tem a certeza de que pretende eliminar a foto <strong>${escapeHTML(g.title)}</strong>?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    if (state.pgAuth) {
      try {
        const res = await fetch(`/api/admin/memorias/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-Requested-With': 'GSTech' },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          closeModal();
          showToast(data.error || 'Não foi possível eliminar a memória.', true);
          return;
        }
        closeModal();
        await loadMemoriasFromDb();
        renderOverview();
        renderGallery();
        showToast('Memória eliminada.');
      } catch {
        closeModal();
        showToast('Falha de ligação ao eliminar a memória.', true);
      }
      return;
    }
    if (state.demoMode) {
      state.gallery = state.gallery.filter((x) => x.id !== id);
      persistDemoState();
      await logActivity(`Foto eliminada: ${g.title}`, 'gallery');
      closeModal();
      renderAll();
      showToast('Foto eliminada.');
      return;
    }
    try {
      const { db } = await getFirebase();
      await deleteDoc(doc(db, 'gallery', id));
      await logActivity(`Foto eliminada: ${g.title}`, 'gallery');
      closeModal();
      showToast('Foto eliminada.');
      await loadAllData();
    } catch (err) {
      await handleFirestoreError(err, OperationType.DELETE, `gallery/${id}`);
    }
  });
}

async function seedExistingGallery() {
  if (state.demoMode) {
    let added = 0;
    for (const p of GALLERY_PHOTOS) {
      if (state.gallery.some((item) => item.id === p.id)) continue;
      state.gallery.push({
        id: p.id,
        year: p.year,
        publishDate: `${p.year}-06-15`,
        dateLabel: p.date,
        title: p.title,
        eventType: 'Evento',
        location: p.location,
        description: p.description,
        image: p.image,
        alt: p.alt,
        status: 'Publicado',
      });
      added++;
    }
    persistDemoState();
    renderAll();
    showToast(added ? `${added} fotos importadas.` : 'Todas as fotos já existem.');
    return;
  }
  try {
    const { db } = await getFirebase();
    let added = 0;
    for (const p of GALLERY_PHOTOS) {
      if (state.gallery.some((item) => item.id === p.id)) continue;
      await setDoc(doc(db, 'gallery', p.id), {
        year: p.year,
        publishDate: `${p.year}-06-15`,
        dateLabel: p.date,
        title: p.title,
        eventType: 'Evento',
        location: p.location,
        description: p.description,
        image: p.image,
        alt: p.alt,
        status: 'Publicado',
        ownerId: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added++;
    }
    await logActivity(`Galeria inicial importada (${added} fotos)`, 'gallery');
    showToast(added ? `${added} fotos importadas com sucesso.` : 'Todas as fotos já existem.');
    await loadAllData();
  } catch (err) {
    showToast('Erro ao importar a galeria.', true);
    await handleFirestoreError(err, OperationType.WRITE, 'gallery');
  }
}

// 4. Notifications
function renderNotificationsTable() {
  const q = ($('notif-search').value || '').trim().toLowerCase();
  const filtered = state.notifications.filter((n) => {
    const matchFilter =
      state.notifFilter === 'all' ||
      (state.notifFilter === 'new' ? n.status === 'new' : n.type === state.notifFilter);
    const matchQ =
      !q || `${n.title} ${n.senderName || ''} ${n.senderEmail || ''} ${n.message} ${n.service || ''}`.toLowerCase().includes(q);
    return matchFilter && matchQ;
  });

  const body = $('notif-table-body');
  if (filtered.length === 0) {
    body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--db-text-muted);padding:2rem;">Nenhuma notificação encontrada.</td></tr>`;
    return;
  }

  body.innerHTML = filtered
    .map((n) => {
      const typeLabel = n.type === 'contact' ? 'Contacto' : n.type === 'newsletter' ? 'Newsletter' : 'Sistema';
      const typeClass = n.type === 'contact' ? 'pill-blue' : n.type === 'newsletter' ? 'pill-sky' : 'pill-gray';
      const statusClass = n.status === 'new' ? 'pill-orange' : n.status === 'replied' ? 'pill-green' : 'pill-blue';
      const statusLabel = n.status === 'new' ? 'Por ler' : n.status === 'replied' ? 'Respondida' : 'Lida';
      return `
        <tr class="is-clickable" data-ntf-row="${escapeHTML(n.id)}">
          <td><span class="pill ${typeClass}">${typeLabel}</span></td>
          <td>
            <strong>${escapeHTML(n.senderName || n.title)}</strong>
            ${n.senderEmail ? `<div style="font-size:0.74rem;color:var(--db-text-muted);">${escapeHTML(n.senderEmail)}</div>` : ''}
          </td>
          <td style="max-width:260px;">
            <div style="font-weight:600;color:var(--db-text);">${escapeHTML(n.service || n.title)}</div>
            <div style="font-size:0.76rem;color:var(--db-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHTML(n.message)}</div>
          </td>
          <td><span class="pill ${statusClass}">${statusLabel}</span></td>
          <td style="font-size:0.76rem;color:var(--db-text-muted);white-space:nowrap;">${escapeHTML(formatTimestamp(n.createdAt))}</td>
          <td>
            <button type="button" class="btn btn-outline btn-sm" data-ntf-open="${escapeHTML(n.id)}">Abrir</button>
          </td>
        </tr>
      `;
    })
    .join('');

  body.querySelectorAll('[data-ntf-open]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openNotificationModal(btn.dataset.ntfOpen);
    });
  });
  body.querySelectorAll('[data-ntf-row]').forEach((row) => {
    row.addEventListener('click', () => openNotificationModal(row.dataset.ntfRow));
  });
}

async function openNotificationModal(id) {
  const n = state.notifications.find((item) => item.id === id);
  if (!n) return;

  const mailto = n.senderEmail
    ? `mailto:${encodeURIComponent(n.senderEmail)}?subject=${encodeURIComponent(`Re: ${n.service || n.title}`)}`
    : '';

  openModal(
    n.title,
    `
      <p><strong>Origem:</strong> ${escapeHTML(n.senderName || 'Sistema')} ${n.senderEmail ? `(${escapeHTML(n.senderEmail)})` : ''}</p>
      ${n.senderPhone ? `<p><strong>Telefone:</strong> ${escapeHTML(n.senderPhone)}</p>` : ''}
      ${n.company ? `<p><strong>Empresa:</strong> ${escapeHTML(n.company)}</p>` : ''}
      ${n.service ? `<p><strong>Serviço de interesse:</strong> ${escapeHTML(n.service)}</p>` : ''}
      ${n.reference ? `<p><strong>Referência:</strong> ${escapeHTML(n.reference)}</p>` : ''}
      <div style="background:#f8faff;border:1px solid var(--db-border);border-radius:10px;padding:1rem;margin-top:0.5rem;">
        <p style="margin:0;white-space:pre-wrap;color:var(--db-text);">${escapeHTML(n.message)}</p>
      </div>
    `,
    `
      ${mailto ? `<a class="btn btn-outline btn-sm" href="${escapeHTML(mailto)}">Responder E-mail</a>` : ''}
      ${n.status !== 'replied' ? `<button type="button" class="btn btn-primary btn-sm" id="ntf-mark-replied">Marcar Respondida</button>` : ''}
      <button type="button" class="btn btn-danger btn-sm" id="ntf-delete-one">Eliminar</button>
    `
  );

  if (n.status === 'new') {
    n.status = 'read';
    if (state.demoMode) {
      persistDemoState();
      renderOverview();
      renderNotificationPopover();
      renderNotificationsTable();
    } else {
      try {
        const { db } = await getFirebase();
        await updateDoc(doc(db, 'notifications', id), { status: 'read', updatedAt: serverTimestamp() });
        renderOverview();
        renderNotificationPopover();
        renderNotificationsTable();
      } catch (err) {
        await handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
      }
    }
  }

  const replyBtn = $('ntf-mark-replied');
  if (replyBtn) {
    replyBtn.addEventListener('click', async () => {
      n.status = 'replied';
      if (state.demoMode) {
        persistDemoState();
        closeModal();
        renderAll();
        showToast('Marcada como respondida.');
        return;
      }
      try {
        const { db } = await getFirebase();
        await updateDoc(doc(db, 'notifications', id), { status: 'replied', updatedAt: serverTimestamp() });
        closeModal();
        showToast('Marcada como respondida.');
        await loadAllData();
      } catch (err) {
        await handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
      }
    });
  }

  $('ntf-delete-one').addEventListener('click', async () => {
    if (state.demoMode) {
      state.notifications = state.notifications.filter((x) => x.id !== id);
      persistDemoState();
      closeModal();
      renderAll();
      showToast('Notificação eliminada.');
      return;
    }
    try {
      const { db } = await getFirebase();
      await deleteDoc(doc(db, 'notifications', id));
      closeModal();
      showToast('Notificação eliminada.');
      await loadAllData();
    } catch (err) {
      await handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
    }
  });
}

async function markAllNotificationsRead() {
  const unread = state.notifications.filter((n) => n.status === 'new');
  if (unread.length === 0) {
    showToast('Todas as notificações já estão lidas.');
    return;
  }
  if (state.demoMode) {
    unread.forEach((n) => { n.status = 'read'; });
    persistDemoState();
    renderAll();
    showToast(`${unread.length} notificação(ões) marcada(s) como lida(s).`);
    return;
  }
  try {
    const { db } = await getFirebase();
    await Promise.all(
      unread.map((n) => updateDoc(doc(db, 'notifications', n.id), { status: 'read', updatedAt: serverTimestamp() }))
    );
    showToast(`${unread.length} notificação(ões) marcada(s) como lida(s).`);
    await loadAllData();
  } catch (err) {
    showToast('Erro ao atualizar notificações.', true);
    await handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}

async function handleSystemNotifSubmit(e) {
  e.preventDefault();
  const title = $('ntf-title').value.trim();
  const message = $('ntf-message').value.trim();
  if (title.length < 2 || message.length < 2) {
    showToast('Preencha assunto e mensagem do aviso.', true);
    return;
  }
  const id = slugId('sys', title);
  const entry = {
    type: 'system',
    title: title.slice(0, 180),
    senderName: state.user ? (state.user.displayName || state.user.name || 'Controlador Geral') : 'Controlador Geral',
    senderEmail: state.user ? (state.user.email || state.user.identifier || '') : '',
    senderPhone: '',
    company: 'GSTech',
    service: 'Aviso Interno',
    message: message.slice(0, 2500),
    reference: '',
    status: 'new',
  };

  if (state.demoMode) {
    state.notifications.unshift({ id, ...entry, createdAt: new Date().toISOString() });
    persistDemoState();
    await logActivity(`Aviso interno publicado: ${title}`, 'notification');
    $('notif-form').reset();
    $('notif-form-panel').hidden = true;
    renderAll();
    showToast('Aviso interno publicado.');
    return;
  }
  try {
    const { db } = await getFirebase();
    await setDoc(doc(db, 'notifications', id), {
      ...entry,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity(`Aviso interno publicado: ${title}`, 'notification');
    $('notif-form').reset();
    $('notif-form-panel').hidden = true;
    showToast('Aviso interno publicado.');
    await loadAllData();
  } catch (err) {
    showToast('Erro ao publicar aviso.', true);
    await handleFirestoreError(err, OperationType.CREATE, 'notifications');
  }
}

// 5. Settings — Staff, Roles, Passwords, Company Info
function renderStaffTable() {
  const body = $('staff-table-body');
  const pwSelect = $('pw-staff-id');

  if (state.staff.length === 0) {
    body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--db-text-muted);padding:1.75rem;">Nenhum trabalhador registado ainda. Clique em <strong>+ Registar Trabalhador</strong>.</td></tr>`;
    pwSelect.innerHTML = `<option value="">Registe primeiro um trabalhador</option>`;
    return;
  }

  pwSelect.innerHTML = state.staff
    .map((m) => `<option value="${escapeHTML(m.id)}">${escapeHTML(m.name)} — ${escapeHTML(m.role)} (${escapeHTML(m.email)})</option>`)
    .join('');

  const canManage = isAccountManagerUser();
  const callerNivel = getCallerPrivilegeLevel();
  const currentId = state.pgCurrentUser ? String(state.pgCurrentUser.id) : '';

  body.innerHTML = state.staff
    .map((m) => {
      const roleClass = ROLE_BADGE_MAP[m.role] || 'pill-gray';
      const subParts = [m.nationality, m.educationLevel].filter(Boolean);
      const subLine = subParts.length
        ? `<div style="font-size:0.73rem;color:var(--db-text-muted);margin-top:2px;">${escapeHTML(subParts.join(' · '))}</div>`
        : '';
      const expNum = Number(m.experienceYears || 0);
      const expLabel = expNum > 0 ? `${expNum} ${expNum === 1 ? 'ano' : 'anos'}` : '—';
      const admLine = m.admissionDate
        ? `<div style="font-size:0.73rem;color:var(--db-text-muted);margin-top:2px;">Adm.: ${escapeHTML(m.admissionDate)}</div>`
        : '';
      const pendingLine = m.pendingPassword
        ? `<div style="font-size:0.7rem;color:#b45309;margin-top:2px;font-weight:600;">1.º acesso pendente</div>`
        : '';
      const canEditRow = canManage || (currentId && String(m.id) === currentId);
      const canAdminRow = canManage && Number(m.cargoLevel || 0) <= callerNivel;
      const canDeleteRow = canAdminRow && (!currentId || String(m.id) !== currentId);
      const avatarSrc = safeUrl(m.photoURL);
      const avatarThumb = avatarSrc
        ? `<img src="${escapeHTML(avatarSrc)}" alt="" style="width:32px;height:32px;border-radius:999px;object-fit:cover;flex-shrink:0;border:1px solid var(--db-border);" />`
        : `<span style="width:32px;height:32px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;background:#e0ecff;color:#1d4ed8;flex-shrink:0;">${escapeHTML(getInitials(m.name))}</span>`;
      return `
        <tr>
          <td class="db-table-nowrap">
            <div style="display:flex;align-items:center;gap:0.65rem;">
              ${avatarThumb}
              <div><strong>${escapeHTML(m.name)}</strong>${subLine}</div>
            </div>
          </td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(m.email)}</td>
          <td class="db-table-nowrap"><span class="pill ${roleClass}">${escapeHTML(m.role)}</span></td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(m.phone || '—')}</td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(expLabel)}${admLine}</td>
          <td class="db-table-nowrap"><span class="pill ${m.status === 'Ativo' ? 'pill-green' : 'pill-red'}">${escapeHTML(m.status)}</span>${pendingLine}</td>
          <td>
            <div class="db-table-actions">
              ${canEditRow ? `<button type="button" class="btn btn-outline btn-sm" data-stf-edit="${escapeHTML(m.id)}">Editar</button>` : ''}
              ${canAdminRow ? `<button type="button" class="btn btn-outline btn-sm" data-stf-pw="${escapeHTML(m.id)}">Código</button>` : ''}
              ${canDeleteRow ? `<button type="button" class="btn btn-danger btn-sm" data-stf-del="${escapeHTML(m.id)}">Remover</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  body.querySelectorAll('[data-stf-edit]').forEach((b) => b.addEventListener('click', () => editStaffMember(b.dataset.stfEdit)));
  body.querySelectorAll('[data-stf-pw]').forEach((b) =>
    b.addEventListener('click', () => {
      switchSettingsTab('passwords');
      $('pw-staff-id').value = b.dataset.stfPw;
      $('pw-new').focus();
    })
  );
  body.querySelectorAll('[data-stf-del]').forEach((b) => b.addEventListener('click', () => deleteStaffMember(b.dataset.stfDel)));
}

function setStaffFormLockState(limitedSelfEdit) {
  const lockedIds = [
    'stf-name',
    'stf-surname',
    'stf-email',
    'stf-role',
    'stf-status',
    'stf-nationality',
    'stf-birth-date',
    'stf-admission-date',
    'stf-experience',
    'stf-education',
    'stf-photo-file',
    'stf-photo-remove',
  ];
  lockedIds.forEach((id) => {
    const el = $(id);
    if (el) el.disabled = limitedSelfEdit;
  });
  const notice = $('stf-mode-notice');
  if (notice) {
    if (limitedSelfEdit) {
      notice.textContent = 'Todos os seus dados estão visíveis para consulta. No seu cargo pode alterar apenas o número de telemóvel e as notas / especialidade.';
      notice.hidden = false;
    } else {
      notice.hidden = true;
      notice.textContent = '';
    }
  }
}

function resetStaffForm() {
  $('staff-form').reset();
  $('stf-id').value = '';
  $('staff-form-title').textContent = 'Registar novo trabalhador';
  const preview = $('stf-photo-preview');
  if (preview) {
    preview.hidden = true;
    preview.removeAttribute('src');
  }
  const removeWrap = $('stf-photo-remove-wrap');
  if (removeWrap) removeWrap.hidden = true;
  if ($('stf-photo-remove')) $('stf-photo-remove').checked = false;
  if ($('stf-photo-file')) $('stf-photo-file').value = '';
  setStaffFormLockState(false);
  const firstNote = $('stf-first-login-note');
  if (firstNote) firstNote.hidden = false;
}

function editStaffMember(id) {
  const m = state.staff.find((item) => item.id === id);
  if (!m) return;
  const canManage = isAccountManagerUser();
  const isHigherTarget = canManage && Number(m.cargoLevel || 0) > getCallerPrivilegeLevel();
  const limitedSelfEdit = !canManage || isHigherTarget;

  $('staff-form-panel').hidden = false;
  $('staff-form-title').textContent = limitedSelfEdit ? 'Os meus dados' : 'Editar trabalhador';
  $('stf-id').value = m.id;
  $('stf-name').value = m.firstName || m.name || '';
  $('stf-surname').value = m.surname || '';
  $('stf-email').value = m.email || '';
  $('stf-phone').value = m.phone || '';
  const cargoCode = m.cargoCode || ROLE_TO_CARGO_CODE[m.role] || (state.cargos[0] && state.cargos[0].codigo) || 'it';
  const roleSelect = $('stf-role');
  if (limitedSelfEdit && roleSelect && !Array.from(roleSelect.options).some((o) => o.value === cargoCode)) {
    const opt = document.createElement('option');
    opt.value = cargoCode;
    opt.textContent = m.role || cargoCode;
    roleSelect.appendChild(opt);
  }
  roleSelect.value = cargoCode;
  $('stf-status').value = m.status || 'Ativo';
  $('stf-nationality').value = m.nationality || '';
  $('stf-birth-date').value = m.birthDate ? String(m.birthDate).slice(0, 10) : '';
  $('stf-admission-date').value = m.admissionDate ? String(m.admissionDate).slice(0, 10) : '';
  $('stf-experience').value = m.experienceYears !== undefined && m.experienceYears !== null ? String(m.experienceYears) : '';
  $('stf-education').value = m.educationLevel || '';
  $('stf-notes').value = m.notes || '';
  const photoInput = $('stf-photo-file');
  if (photoInput) photoInput.value = '';
  const photoRemove = $('stf-photo-remove');
  if (photoRemove) photoRemove.checked = false;
  const photoPreview = $('stf-photo-preview');
  const photoUrl = safeUrl(m.photoURL);
  if (photoPreview) {
    if (photoUrl) {
      photoPreview.src = photoUrl;
      photoPreview.hidden = false;
    } else {
      photoPreview.hidden = true;
      photoPreview.removeAttribute('src');
    }
  }
  const removeWrap = $('stf-photo-remove-wrap');
  if (removeWrap) removeWrap.hidden = !photoUrl || limitedSelfEdit;
  const firstNote = $('stf-first-login-note');
  if (firstNote) firstNote.hidden = true;
  setStaffFormLockState(limitedSelfEdit);
  $('staff-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleStaffSubmit(e) {
  e.preventDefault();
  const btn = $('stf-save-btn');
  const existingId = $('stf-id').value.trim();
  const canManage = isAccountManagerUser();
  const phone = $('stf-phone').value.trim();
  const notes = $('stf-notes').value.trim();

  // Non-managers can ONLY update their own phone number and notes
  if (state.pgAuth && !canManage) {
    if (!existingId) {
      showToast('Apenas Controlador Geral, Administrador ou IT / Software podem criar contas.', true);
      return;
    }
    btn.disabled = true;
    btn.textContent = 'A guardar...';
    try {
      const res = await fetch(`/api/staff/users/${encodeURIComponent(existingId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'GSTech',
        },
        body: JSON.stringify({
          telemovel: phone.slice(0, 40),
          notas: notes.slice(0, 600),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Não foi possível atualizar os seus dados.', true);
        return;
      }
      if (state.pgCurrentUser && String(state.pgCurrentUser.id) === String(existingId)) {
        state.pgCurrentUser = data.user;
      }
      await loadAllData();
      showToast('Telemóvel e notas atualizados com sucesso.');
      $('staff-form-panel').hidden = true;
      resetStaffForm();
    } catch {
      showToast('Falha de ligação ao guardar os dados.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Guardar Trabalhador';
    }
    return;
  }

  const firstName = $('stf-name').value.trim();
  const surname = $('stf-surname').value.trim();
  const fullName = `${firstName} ${surname}`.trim();
  const email = $('stf-email').value.trim().toLowerCase();
  const selectedCargoCode = $('stf-role').value || 'it';
  const matchedCargo = state.cargos.find((c) => c.codigo === selectedCargoCode);
  const role = matchedCargo ? matchedCargo.nome : selectedCargoCode;
  const status = $('stf-status').value === 'Inativo' ? 'Inativo' : 'Ativo';
  const nationality = $('stf-nationality').value.trim();
  const birthDate = $('stf-birth-date').value.trim();
  const admissionDate = $('stf-admission-date').value.trim();
  const expRaw = $('stf-experience').value.trim();
  const experienceYears = expRaw === '' ? 0 : Math.max(0, Math.min(80, Number.parseInt(expRaw, 10) || 0));
  const educationLevel = $('stf-education').value.trim();

  if (firstName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    showToast('Informe um nome válido e um e-mail institucional válido.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';

  try {
    const id = existingId || slugId('stf', fullName);
    const payload = {
      firstName: firstName.slice(0, 120),
      surname: surname.slice(0, 120),
      name: fullName.slice(0, 120),
      email: email.slice(0, 160),
      phone: phone.slice(0, 40),
      nationality: nationality.slice(0, 80),
      birthDate,
      admissionDate,
      experienceYears,
      educationLevel: educationLevel.slice(0, 100),
      cargoCode: selectedCargoCode,
      role,
      status,
      notes: notes.slice(0, 600),
    };

    if (state.pgAuth) {
      const cargo_codigo = selectedCargoCode || ROLE_TO_CARGO_CODE[role] || 'it';
      const photoFile = $('stf-photo-file') && $('stf-photo-file').files ? $('stf-photo-file').files[0] : null;
      if (photoFile) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
          showToast('Selecione apenas imagens JPG, PNG ou WEBP.', true);
          return;
        }
        if (photoFile.size > 10 * 1024 * 1024) {
          showToast('A imagem deve ter no máximo 10 MB antes da compressão.', true);
          return;
        }
      }
      const removePhoto = Boolean($('stf-photo-remove') && $('stf-photo-remove').checked);
      const url = existingId ? `/api/staff/users/${encodeURIComponent(existingId)}` : '/api/staff/users';
      const method = existingId ? 'PATCH' : 'POST';

      const fd = new FormData();
      fd.append('nome', payload.firstName);
      fd.append('apelido', payload.surname);
      fd.append('email', payload.email);
      fd.append('telemovel', payload.phone);
      fd.append('nacionalidade', payload.nationality);
      fd.append('d_nascimento', payload.birthDate || '');
      fd.append('d_admissao', payload.admissionDate || '');
      fd.append('anos_de_experiencia', String(payload.experienceYears));
      fd.append('nivel_escolar', payload.educationLevel);
      fd.append('notas', payload.notes);
      fd.append('cargo_codigo', cargo_codigo);
      fd.append('ativo', status === 'Ativo' ? 'true' : 'false');
      if (photoFile) fd.append('foto', photoFile);
      if (existingId && removePhoto && !photoFile) fd.append('remover_foto', 'true');

      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: {
          'X-Requested-With': 'GSTech',
        },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Não foi possível guardar a conta na base de dados.', true);
        return;
      }
      if (data.user && state.pgCurrentUser && String(state.pgCurrentUser.id) === String(data.user.id)) {
        state.pgCurrentUser = data.user;
        state.user.photoURL = (data.user.entidade && data.user.entidade.foto_url) || '';
        state.user.name = (data.user.entidade && data.user.entidade.nome_completo) || state.user.name;
        state.user.displayName = state.user.name;
        updateProfileUI(state.user);
      }
      await loadAllData();
    } else if (state.demoMode) {
      if (existingId) {
        const idx = state.staff.findIndex((x) => x.id === existingId);
        if (idx >= 0) state.staff[idx] = { ...state.staff[idx], ...payload };
      } else {
        state.staff.push({ id, ...payload });
      }
      persistDemoState();
      await logActivity(`${existingId ? 'Trabalhador atualizado' : 'Novo trabalhador registado'}: ${payload.name} (${payload.role})`, 'staff');
      renderAll();
    } else {
      const { db } = await getFirebase();
      const staffRef = doc(db, 'staff', id);
      if (existingId) {
        await updateDoc(staffRef, { ...payload, updatedAt: serverTimestamp() });
      } else {
        await setDoc(staffRef, { ...payload, ownerId: state.user.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      await logActivity(`${existingId ? 'Trabalhador atualizado' : 'Novo trabalhador registado'}: ${payload.name} (${payload.role})`, 'staff');
      await loadAllData();
    }

    showToast(existingId ? 'Dados do trabalhador atualizados.' : 'Conta criada! No primeiro acesso o utilizador definirá o seu código.');
    $('staff-form-panel').hidden = true;
    resetStaffForm();
  } catch (err) {
    showToast(err.message || 'Erro ao guardar trabalhador.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Trabalhador';
  }
}

async function deleteStaffMember(id) {
  const m = state.staff.find((item) => item.id === id);
  if (!m) return;
  openModal(
    'Remover trabalhador',
    `<p>Tem a certeza de que pretende remover <strong>${escapeHTML(m.name)}</strong> (${escapeHTML(m.role)}) da equipa?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Remover</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    if (state.pgAuth) {
      try {
        const res = await fetch(`/api/staff/users/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-Requested-With': 'GSTech' },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          closeModal();
          showToast(data.error || 'Não foi possível remover a conta.', true);
          return;
        }
        closeModal();
        await loadAllData();
        showToast('Conta removida da base de dados.');
      } catch {
        closeModal();
        showToast('Falha de ligação ao remover a conta.', true);
      }
      return;
    }
    if (state.demoMode) {
      state.staff = state.staff.filter((x) => x.id !== id);
      persistDemoState();
      await logActivity(`Trabalhador removido: ${m.name}`, 'staff');
      closeModal();
      renderAll();
      showToast('Trabalhador removido.');
      return;
    }
    try {
      const { db } = await getFirebase();
      await deleteDoc(doc(db, 'staff', id, 'private', 'auth')).catch(() => {});
      await deleteDoc(doc(db, 'staff', id));
      await logActivity(`Trabalhador removido: ${m.name}`, 'staff');
      closeModal();
      showToast('Trabalhador removido.');
      await loadAllData();
    } catch (err) {
      await handleFirestoreError(err, OperationType.DELETE, `staff/${id}`);
    }
  });
}

async function handlePasswordSubmit(e) {
  e.preventDefault();
  const staffId = $('pw-staff-id').value;
  const pwNew = $('pw-new').value;
  const pwConfirm = $('pw-confirm').value;

  if (!staffId) {
    showToast('Selecione primeiro um trabalhador.', true);
    return;
  }
  if (pwNew.length < 4) {
    showToast('O novo código de acesso deve ter pelo menos 4 caracteres.', true);
    return;
  }
  if (pwNew !== pwConfirm) {
    showToast('A confirmação do código não coincide.', true);
    return;
  }

  const member = state.staff.find((m) => m.id === staffId);
  if (state.demoMode) {
    if (member) member.passwordUpdatedAt = new Date().toISOString();
    persistDemoState();
    await logActivity(`Código de acesso atualizado para ${member ? member.name : 'trabalhador'} (demo)`, 'settings');
    $('password-form').reset();
    renderOverview();
    showToast('Código atualizado no modo demonstração.');
    return;
  }

  if (state.pgAuth) {
    try {
      const res = await fetch(`/api/staff/users/${encodeURIComponent(staffId)}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'GSTech',
        },
        body: JSON.stringify({ password: pwNew }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Erro ao atualizar o código de acesso.');
      }
      await logActivity(`Código de acesso atualizado para ${member ? member.name : 'trabalhador'}`, 'settings');
      $('password-form').reset();
      showToast('Código de acesso atualizado e encriptado com segurança.');
    } catch (err) {
      showToast(err.message || 'Erro ao atualizar o código de acesso.', true);
    }
    return;
  }

  try {
    const passwordHash = await hashPasswordOnServer(pwNew);
    const { db } = await getFirebase();
    await setDoc(doc(db, 'staff', staffId, 'private', 'auth'), {
      passwordHash,
      updatedBy: state.user.uid,
      passwordUpdatedAt: serverTimestamp(),
    });
    await logActivity(`Código de acesso atualizado para ${member ? member.name : 'trabalhador'}`, 'settings');
    $('password-form').reset();
    showToast('Código de acesso atualizado e encriptado com segurança.');
  } catch (err) {
    showToast(err.message || 'Erro ao atualizar o código de acesso.', true);
  }
}

function renderCompanyForm() {
  const canManage = isAccountManagerUser();

  if ($('mtr-projetos')) {
    $('mtr-projetos').value = state.adminMetricas.projetos_entregues || '';
    $('mtr-retencao').value = state.adminMetricas.indice_retencao || '';
    $('mtr-anos').value = state.adminMetricas.anos_em_ti || '';
    $('mtr-clientes').value = state.adminMetricas.clientes_atendidos || '';
    ['mtr-projetos', 'mtr-retencao', 'mtr-anos', 'mtr-clientes', 'mtr-save-btn'].forEach((id) => {
      if ($(id)) $(id).disabled = !canManage;
    });
  }

  $('cmp-name').value = state.company.name || 'GSTech';
  $('cmp-email').value = state.company.email || '';
  $('cmp-phone1').value = state.company.phonePrimary || '';
  $('cmp-phone2').value = state.company.phoneSecondary || '';
  if ($('cmp-city')) $('cmp-city').value = state.company.city || '';
  if ($('cmp-country')) $('cmp-country').value = state.company.country || '';
  $('cmp-hours').value = state.company.hours || '';
  $('cmp-address').value = state.company.address || '';
  $('cmp-tagline').value = state.company.tagline || '';
  $('cmp-ann-title').value = state.company.announcementTitle || '';
  $('cmp-ann-body').value = state.company.announcementBody || '';
  ['cmp-name', 'cmp-email', 'cmp-phone1', 'cmp-phone2', 'cmp-city', 'cmp-country', 'cmp-hours', 'cmp-address', 'cmp-tagline', 'cmp-ann-title', 'cmp-ann-body', 'cmp-save-btn'].forEach((id) => {
    if ($(id)) $(id).disabled = !canManage;
  });

  renderCanaisTable();
  renderTestimonialsAdminTable();
}

async function handleMetricsSubmit(e) {
  e.preventDefault();
  const btn = $('mtr-save-btn');
  const body = {
    projetos_entregues: $('mtr-projetos').value.trim(),
    indice_retencao: $('mtr-retencao').value.trim(),
    anos_em_ti: $('mtr-anos').value.trim(),
    clientes_atendidos: $('mtr-clientes').value.trim(),
  };
  btn.disabled = true;
  btn.textContent = 'A guardar...';
  try {
    const res = await fetch('/api/admin/metricas', {
      method: 'PUT',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GSTech' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao guardar métricas.');
    state.adminMetricas = data.metricas;
    showToast('Métricas atualizadas na base de dados!');
  } catch (err) {
    showToast(err.message || 'Erro ao guardar métricas.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Métricas';
  }
}

async function handleCompanySubmit(e) {
  e.preventDefault();
  const city = $('cmp-city') ? $('cmp-city').value.trim().slice(0, 100) : '';
  const country = $('cmp-country') ? $('cmp-country').value.trim().slice(0, 100) : '';
  const payload = {
    name: ($('cmp-name').value.trim() || 'GSTech').slice(0, 120),
    email: $('cmp-email').value.trim().slice(0, 160),
    phonePrimary: $('cmp-phone1').value.trim().slice(0, 50),
    phoneSecondary: $('cmp-phone2').value.trim().slice(0, 50),
    city,
    country,
    location: [city, country].filter(Boolean).join(', '),
    hours: $('cmp-hours').value.trim().slice(0, 140),
    address: $('cmp-address').value.trim().slice(0, 220),
    tagline: $('cmp-tagline').value.trim().slice(0, 260),
    announcementTitle: $('cmp-ann-title').value.trim().slice(0, 180),
    announcementBody: $('cmp-ann-body').value.trim().slice(0, 1000),
  };

  if (state.pgAuth) {
    const btn = $('cmp-save-btn');
    btn.disabled = true;
    btn.textContent = 'A guardar...';
    try {
      const res = await fetch('/api/admin/info', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GSTech' },
        body: JSON.stringify({
          nome_empresa: payload.name,
          email_comercial: payload.email,
          telefone_principal: payload.phonePrimary,
          telefone_secundario: payload.phoneSecondary,
          cidade: payload.city,
          pais: payload.country,
          endereco: payload.address,
          horario: payload.hours,
          descricao_slogan: payload.tagline,
          aviso_titulo: payload.announcementTitle,
          aviso_texto: payload.announcementBody,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível guardar os dados da empresa.');
      applyAdminConfigToState({ info: data.info });
      renderOverview();
      showToast('Dados da empresa guardados na base de dados!');
    } catch (err) {
      showToast(err.message || 'Erro ao guardar definições.', true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Guardar Dados da Empresa';
    }
    return;
  }

  if (state.demoMode) {
    state.company = { ...state.company, ...payload };
    persistDemoState();
    await logActivity('Dados da empresa e aviso do Overview atualizados', 'settings');
    renderOverview();
    showToast('Definições guardadas com sucesso.');
    return;
  }

  try {
    const { db } = await getFirebase();
    await setDoc(doc(db, 'settings', 'company'), {
      ...payload,
      ownerId: state.user.uid,
      updatedAt: serverTimestamp(),
    });
    state.company = { ...state.company, ...payload };
    await logActivity('Dados da empresa e aviso do Overview atualizados', 'settings');
    renderOverview();
    showToast('Definições guardadas com sucesso.');
  } catch (err) {
    showToast('Erro ao guardar definições.', true);
    await handleFirestoreError(err, OperationType.WRITE, 'settings/company');
  }
}

function renderCanaisTable() {
  const body = $('canais-table-body');
  if (!body) return;
  const canManage = isAccountManagerUser();
  if ($('canal-form')) {
    Array.from($('canal-form').elements).forEach((el) => { el.disabled = !canManage; });
  }
  if (!state.adminCanais.length) {
    body.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--db-text-muted);padding:1.25rem;">Nenhum canal registado.</td></tr>`;
    return;
  }
  body.innerHTML = state.adminCanais
    .map(
      (c) => `
        <tr>
          <td class="db-table-nowrap"><span class="pill pill-blue">${escapeHTML(c.tipo)}</span></td>
          <td class="db-table-nowrap"><strong>${escapeHTML(c.nome)}</strong></td>
          <td style="color:var(--db-text-secondary);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHTML(c.valor)}</td>
          <td class="db-table-nowrap"><span class="pill ${c.ativo ? 'pill-green' : 'pill-red'}">${c.ativo ? 'Ativo' : 'Inativo'}</span></td>
          <td>
            <div class="db-table-actions">
              ${canManage ? `<button type="button" class="btn btn-outline btn-sm" data-cnl-edit="${escapeHTML(c.id)}">Editar</button>` : ''}
              ${canManage ? `<button type="button" class="btn btn-danger btn-sm" data-cnl-del="${escapeHTML(c.id)}">Remover</button>` : ''}
            </div>
          </td>
        </tr>
      `
    )
    .join('');

  body.querySelectorAll('[data-cnl-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const c = state.adminCanais.find((x) => x.id === b.dataset.cnlEdit);
      if (!c) return;
      $('cnl-id').value = c.id;
      $('cnl-tipo').value = c.tipo || 'outro';
      $('cnl-nome').value = c.nome || '';
      $('cnl-valor').value = c.valor || '';
      $('cnl-ordem').value = String(c.ordem || 0);
      $('cnl-ativo').value = c.ativo ? 'true' : 'false';
      $('cnl-save-btn').textContent = 'Atualizar Canal';
      $('canal-form-title').textContent = 'Editar canal';
      $('canal-reset-btn').hidden = false;
    })
  );
  body.querySelectorAll('[data-cnl-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const res = await fetch(`/api/admin/canais/${encodeURIComponent(b.dataset.cnlDel)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-Requested-With': 'GSTech' },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao remover canal.');
        state.adminCanais = state.adminCanais.filter((x) => x.id !== b.dataset.cnlDel);
        renderCanaisTable();
        showToast('Canal removido.');
      } catch (err) {
        showToast(err.message || 'Erro ao remover canal.', true);
      }
    })
  );
}

function resetCanalForm() {
  if (!$('canal-form')) return;
  $('canal-form').reset();
  $('cnl-id').value = '';
  $('cnl-ordem').value = String(state.adminCanais.length + 1);
  $('cnl-save-btn').textContent = 'Adicionar Canal';
  $('canal-form-title').textContent = 'Canais de Contacto e Redes';
  $('canal-reset-btn').hidden = true;
}

async function handleCanalSubmit(e) {
  e.preventDefault();
  const id = $('cnl-id').value.trim();
  const body = {
    tipo: $('cnl-tipo').value,
    nome: $('cnl-nome').value.trim(),
    valor: $('cnl-valor').value.trim(),
    ordem: Number.parseInt($('cnl-ordem').value || '0', 10) || 0,
    ativo: $('cnl-ativo').value === 'true',
  };
  try {
    const res = await fetch(id ? `/api/admin/canais/${encodeURIComponent(id)}` : '/api/admin/canais', {
      method: id ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'GSTech' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível guardar o canal.');
    await loadAdminConfigFromDb();
    renderCanaisTable();
    resetCanalForm();
    showToast(id ? 'Canal atualizado!' : 'Canal adicionado!');
  } catch (err) {
    showToast(err.message || 'Erro ao guardar canal.', true);
  }
}

function renderTestimonialsAdminTable() {
  const body = $('testimonials-table-body');
  if (!body) return;
  const canManage = isAccountManagerUser();
  if ($('testimonial-form')) {
    Array.from($('testimonial-form').elements).forEach((el) => { el.disabled = !canManage; });
  }
  if (!state.adminTestemunhas.length) {
    body.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--db-text-muted);padding:1.5rem;">Nenhum testemunho registado ainda.</td></tr>`;
    return;
  }
  body.innerHTML = state.adminTestemunhas
    .map((t) => {
      const imgUrl = safeUrl(t.foto_url);
      const avatarThumb = imgUrl
        ? `<img src="${escapeHTML(imgUrl)}" alt="" style="width:32px;height:32px;border-radius:999px;object-fit:cover;flex-shrink:0;border:1px solid var(--db-border);" />`
        : `<span style="width:32px;height:32px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;background:#e0ecff;color:#1d4ed8;flex-shrink:0;">${escapeHTML(t.initials || getInitials(t.autor_nome))}</span>`;
      return `
        <tr>
          <td class="db-table-nowrap">
            <div style="display:flex;align-items:center;gap:0.65rem;">
              ${avatarThumb}
              <div><strong>${escapeHTML(t.autor_nome)}</strong><div style="font-size:0.73rem;color:var(--db-text-muted);">${escapeHTML(t.autor_cargo || '')}</div></div>
            </div>
          </td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(t.empresa || '—')}</td>
          <td class="db-table-nowrap">${'★'.repeat(Math.max(1, Math.min(5, Number(t.avaliacao || 5))))}</td>
          <td class="db-table-nowrap"><span class="pill ${t.ativo ? 'pill-green' : 'pill-red'}">${t.ativo ? 'Ativo' : 'Inativo'}</span></td>
          <td>
            <div class="db-table-actions">
              ${canManage ? `<button type="button" class="btn btn-outline btn-sm" data-tst-edit="${escapeHTML(t.id)}">Editar</button>` : ''}
              ${canManage ? `<button type="button" class="btn btn-danger btn-sm" data-tst-del="${escapeHTML(t.id)}">Remover</button>` : ''}
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  body.querySelectorAll('[data-tst-edit]').forEach((b) =>
    b.addEventListener('click', () => {
      const t = state.adminTestemunhas.find((x) => x.id === b.dataset.tstEdit);
      if (!t) return;
      $('tst-id').value = t.id;
      $('tst-nome').value = t.autor_nome || '';
      $('tst-cargo').value = t.autor_cargo || '';
      $('tst-empresa').value = t.empresa || '';
      $('tst-local').value = t.localizacao || '';
      $('tst-avaliacao').value = String(t.avaliacao || 5);
      $('tst-ordem').value = String(t.ordem || 0);
      $('tst-ativo').value = t.ativo ? 'true' : 'false';
      $('tst-texto').value = t.texto || '';
      if ($('tst-photo-file')) $('tst-photo-file').value = '';
      if ($('tst-photo-remove')) $('tst-photo-remove').checked = false;
      const preview = $('tst-photo-preview');
      const imgUrl = safeUrl(t.foto_url);
      if (preview) {
        if (imgUrl) {
          preview.src = imgUrl;
          preview.hidden = false;
        } else {
          preview.hidden = true;
          preview.removeAttribute('src');
        }
      }
      if ($('tst-photo-remove-wrap')) $('tst-photo-remove-wrap').hidden = !imgUrl;
      $('tst-save-btn').textContent = 'Atualizar Testemunho';
      $('testimonial-form-title').textContent = 'Editar Testemunho';
      $('tst-reset-btn').hidden = false;
      $('testimonial-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
    })
  );
  body.querySelectorAll('[data-tst-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const res = await fetch(`/api/admin/testemunhas/${encodeURIComponent(b.dataset.tstDel)}`, {
          method: 'DELETE',
          credentials: 'include',
          headers: { 'X-Requested-With': 'GSTech' },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || 'Erro ao remover testemunho.');
        state.adminTestemunhas = state.adminTestemunhas.filter((x) => x.id !== b.dataset.tstDel);
        renderTestimonialsAdminTable();
        showToast('Testemunho removido.');
      } catch (err) {
        showToast(err.message || 'Erro ao remover testemunho.', true);
      }
    })
  );
}

function resetTestimonialForm() {
  if (!$('testimonial-form')) return;
  $('testimonial-form').reset();
  $('tst-id').value = '';
  $('tst-avaliacao').value = '5';
  $('tst-ordem').value = String(state.adminTestemunhas.length + 1);
  $('tst-local').value = 'Bissau, Guiné-Bissau';
  if ($('tst-photo-file')) $('tst-photo-file').value = '';
  if ($('tst-photo-remove')) $('tst-photo-remove').checked = false;
  const preview = $('tst-photo-preview');
  if (preview) {
    preview.hidden = true;
    preview.removeAttribute('src');
  }
  if ($('tst-photo-remove-wrap')) $('tst-photo-remove-wrap').hidden = true;
  $('tst-save-btn').textContent = 'Guardar Testemunho';
  $('testimonial-form-title').textContent = 'Adicionar Testemunho';
  $('tst-reset-btn').hidden = true;
}

async function handleTestimonialSubmit(e) {
  e.preventDefault();
  const btn = $('tst-save-btn');
  const id = $('tst-id').value.trim();
  const photoFile = $('tst-photo-file') && $('tst-photo-file').files ? $('tst-photo-file').files[0] : null;
  if (photoFile) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
      showToast('Selecione apenas imagens JPG, PNG ou WEBP.', true);
      return;
    }
    if (photoFile.size > 10 * 1024 * 1024) {
      showToast('A imagem deve ter no máximo 10 MB antes da compressão.', true);
      return;
    }
  }
  const removePhoto = Boolean($('tst-photo-remove') && $('tst-photo-remove').checked);

  const fd = new FormData();
  fd.append('autor_nome', $('tst-nome').value.trim());
  fd.append('autor_cargo', $('tst-cargo').value.trim());
  fd.append('empresa', $('tst-empresa').value.trim());
  fd.append('localizacao', $('tst-local').value.trim());
  fd.append('avaliacao', String(Number.parseInt($('tst-avaliacao').value || '5', 10) || 5));
  fd.append('ordem', String(Number.parseInt($('tst-ordem').value || '0', 10) || 0));
  fd.append('ativo', $('tst-ativo').value === 'true' ? 'true' : 'false');
  fd.append('texto', $('tst-texto').value.trim());
  if (photoFile) fd.append('foto', photoFile);
  if (id && removePhoto && !photoFile) fd.append('remover_foto', 'true');

  if (btn) {
    btn.disabled = true;
    btn.textContent = photoFile ? 'A comprimir e enviar...' : 'A guardar...';
  }
  try {
    const res = await fetch(id ? `/api/admin/testemunhas/${encodeURIComponent(id)}` : '/api/admin/testemunhas', {
      method: id ? 'PATCH' : 'POST',
      credentials: 'include',
      headers: { 'X-Requested-With': 'GSTech' },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'Não foi possível guardar o testemunho.');
    await loadAdminConfigFromDb();
    renderTestimonialsAdminTable();
    resetTestimonialForm();
    showToast(id ? 'Testemunho atualizado!' : 'Testemunho adicionado!');
  } catch (err) {
    showToast(err.message || 'Erro ao guardar testemunho.', true);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = id ? 'Atualizar Testemunho' : 'Guardar Testemunho';
    }
  }
}

function switchSettingsTab(tab) {
  document.querySelectorAll('#settings-tabs .filter-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.stab === tab);
  });
  $('stab-staff').hidden = tab !== 'staff';
  $('stab-passwords').hidden = tab !== 'passwords';
  $('stab-company').hidden = tab !== 'company';
  if ($('stab-testimonials')) $('stab-testimonials').hidden = tab !== 'testimonials';
}

function bindEvents() {
  $('owner-google-btn').addEventListener('click', async () => {
    const errEl = $('auth-gate-error');
    errEl.classList.remove('is-visible');
    try {
      await signInOwnerWithGoogle();
    } catch {
      errEl.textContent = 'Não foi possível concluir o login Google. Verifique a janela popup.';
      errEl.classList.add('is-visible');
    }
  });

  $('logout-btn').addEventListener('click', async () => {
    clearDemoSession();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'GSTech' },
      });
    } catch {
      // Ignore network errors during logout
    }
    try {
      await signOutFirebase();
    } catch {
      // Ignore if in demo mode only
    }
    window.location.href = '/login';
  });

  const menuBtn = $('db-menu-btn');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => {
      $('db-sidebar').classList.toggle('is-open');
    });
  }

  document.querySelectorAll('.db-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-goto]').forEach((el) => {
    el.addEventListener('click', () => switchView(el.dataset.goto));
    if (el.getAttribute('role') === 'button') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          switchView(el.dataset.goto);
        }
      });
    }
  });

  $('quick-refresh-btn').addEventListener('click', async () => {
    await loadAllData();
    showToast('Dados atualizados.');
  });

  $('bell-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const pop = $('notif-popover');
    const isOpen = pop.classList.toggle('is-open');
    $('bell-btn').setAttribute('aria-expanded', String(isOpen));
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#notif-popover') && !e.target.closest('#bell-btn')) {
      $('notif-popover').classList.remove('is-open');
      $('bell-btn').setAttribute('aria-expanded', 'false');
    }
  });
  $('pop-mark-all').addEventListener('click', markAllNotificationsRead);
  $('pop-view-all').addEventListener('click', () => switchView('notifications'));

  // Services 3-tab manager
  document.querySelectorAll('#svc-subtabs .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchServiceSubTab(btn.dataset.svctab);
      renderServices();
    });
  });
  if ($('new-service-btn')) {
    $('new-service-btn').addEventListener('click', () => {
      resetServiceForm();
      $('service-form-panel').hidden = false;
    });
  }
  if ($('cancel-service-btn')) $('cancel-service-btn').addEventListener('click', () => { $('service-form-panel').hidden = true; });
  if ($('svc-reset-btn')) $('svc-reset-btn').addEventListener('click', () => { $('service-form-panel').hidden = true; resetServiceForm(); });
  if ($('service-form')) $('service-form').addEventListener('submit', handleServiceSubmit);
  if ($('svc-search')) $('svc-search').addEventListener('input', renderMainServicesList);
  if ($('svc-image-file')) {
    $('svc-image-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      state.svcRemovePhoto = false;
      $('svc-preview').src = URL.createObjectURL(file);
      $('svc-preview').hidden = false;
      if ($('svc-remove-photo-btn')) $('svc-remove-photo-btn').hidden = false;
    });
  }
  if ($('svc-remove-photo-btn')) {
    $('svc-remove-photo-btn').addEventListener('click', () => {
      state.svcRemovePhoto = true;
      if ($('svc-image-file')) $('svc-image-file').value = '';
      if ($('svc-preview')) { $('svc-preview').hidden = true; $('svc-preview').removeAttribute('src'); }
      $('svc-remove-photo-btn').hidden = true;
    });
  }

  // Subservices
  if ($('new-subservice-btn')) {
    $('new-subservice-btn').addEventListener('click', () => {
      resetSubServiceForm();
      $('subservice-form-panel').hidden = false;
    });
  }
  if ($('cancel-subservice-btn')) $('cancel-subservice-btn').addEventListener('click', () => { $('subservice-form-panel').hidden = true; });
  if ($('sub-reset-btn')) $('sub-reset-btn').addEventListener('click', () => { $('subservice-form-panel').hidden = true; resetSubServiceForm(); });
  if ($('subservice-form')) $('subservice-form').addEventListener('submit', handleSubServiceSubmit);
  if ($('sub-search')) $('sub-search').addEventListener('input', renderSubServicesList);
  if ($('sub-image-file')) {
    $('sub-image-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      state.subRemovePhoto = false;
      $('sub-preview').src = URL.createObjectURL(file);
      $('sub-preview').hidden = false;
      if ($('sub-remove-photo-btn')) $('sub-remove-photo-btn').hidden = false;
    });
  }
  if ($('sub-remove-photo-btn')) {
    $('sub-remove-photo-btn').addEventListener('click', () => {
      state.subRemovePhoto = true;
      if ($('sub-image-file')) $('sub-image-file').value = '';
      if ($('sub-preview')) { $('sub-preview').hidden = true; $('sub-preview').removeAttribute('src'); }
      $('sub-remove-photo-btn').hidden = true;
    });
  }

  // Valores / Planos
  if ($('new-valor-btn')) {
    $('new-valor-btn').addEventListener('click', () => {
      resetValorForm();
      $('valor-form-panel').hidden = false;
    });
  }
  if ($('cancel-valor-btn')) $('cancel-valor-btn').addEventListener('click', () => { $('valor-form-panel').hidden = true; });
  if ($('val-reset-btn')) $('val-reset-btn').addEventListener('click', () => { $('valor-form-panel').hidden = true; resetValorForm(); });
  if ($('valor-form')) $('valor-form').addEventListener('submit', handleValorSubmit);
  if ($('val-billing')) $('val-billing').addEventListener('change', syncBillingFieldVisibility);
  if ($('val-filter-sub')) {
    $('val-filter-sub').addEventListener('change', (e) => {
      state.svcValSubFilter = e.target.value;
      renderValoresTable();
    });
  }
  if ($('val-search')) $('val-search').addEventListener('input', renderValoresTable);

  // Projects
  if ($('new-project-btn')) {
    $('new-project-btn').addEventListener('click', () => {
      resetProjectForm();
      $('project-form-panel').hidden = false;
    });
  }
  if ($('cancel-project-btn')) $('cancel-project-btn').addEventListener('click', () => { $('project-form-panel').hidden = true; });
  if ($('prj-reset-btn')) $('prj-reset-btn').addEventListener('click', () => { $('project-form-panel').hidden = true; resetProjectForm(); });
  if ($('project-form')) $('project-form').addEventListener('submit', handleProjectSubmit);
  if ($('prj-search')) $('prj-search').addEventListener('input', renderProjects);
  if ($('prj-image-file')) {
    $('prj-image-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      state.prjRemovePhoto = false;
      $('prj-preview').src = URL.createObjectURL(file);
      $('prj-preview').hidden = false;
      if ($('prj-remove-photo-btn')) $('prj-remove-photo-btn').hidden = false;
    });
  }
  if ($('prj-remove-photo-btn')) {
    $('prj-remove-photo-btn').addEventListener('click', () => {
      state.prjRemovePhoto = true;
      if ($('prj-image-file')) $('prj-image-file').value = '';
      if ($('prj-preview')) {
        $('prj-preview').hidden = true;
        $('prj-preview').removeAttribute('src');
      }
      $('prj-remove-photo-btn').hidden = true;
    });
  }

  // Gallery
  $('new-gallery-btn').addEventListener('click', () => {
    resetGalleryForm();
    $('gallery-form-panel').hidden = false;
  });
  $('cancel-gallery-btn').addEventListener('click', () => { $('gallery-form-panel').hidden = true; });
  $('gal-reset-btn').addEventListener('click', () => { $('gallery-form-panel').hidden = true; resetGalleryForm(); });
  $('gallery-form').addEventListener('submit', handleGallerySubmit);
  $('gal-search').addEventListener('input', renderGallery);
  $('seed-gallery-btn').addEventListener('click', seedExistingGallery);
  $('gal-date').addEventListener('change', (e) => {
    const val = e.target.value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) populateGalleryYearSelect(val.slice(0, 4));
  });
  $('gal-image-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    $('gal-preview').src = URL.createObjectURL(file);
    $('gal-preview').hidden = false;
  });

  // Notifications
  $('mark-all-read-btn').addEventListener('click', markAllNotificationsRead);
  $('new-system-notif-btn').addEventListener('click', () => { $('notif-form-panel').hidden = false; });
  $('cancel-notif-btn').addEventListener('click', () => { $('notif-form-panel').hidden = true; });
  $('ntf-reset-btn').addEventListener('click', () => { $('notif-form-panel').hidden = true; });
  $('notif-form').addEventListener('submit', handleSystemNotifSubmit);
  $('notif-search').addEventListener('input', renderNotificationsTable);
  document.querySelectorAll('#notif-filter-tabs .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#notif-filter-tabs .filter-chip').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.notifFilter = btn.dataset.nfilter;
      renderNotificationsTable();
    });
  });

  // Settings
  document.querySelectorAll('#settings-tabs .filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.stab));
  });
  $('new-staff-btn').addEventListener('click', () => {
    switchSettingsTab('staff');
    resetStaffForm();
    $('staff-form-panel').hidden = false;
  });
  $('cancel-staff-btn').addEventListener('click', () => { $('staff-form-panel').hidden = true; });
  $('stf-reset-btn').addEventListener('click', () => { $('staff-form-panel').hidden = true; resetStaffForm(); });
  $('staff-form').addEventListener('submit', handleStaffSubmit);
  $('password-form').addEventListener('submit', handlePasswordSubmit);
  if ($('metrics-form')) $('metrics-form').addEventListener('submit', handleMetricsSubmit);
  $('company-form').addEventListener('submit', handleCompanySubmit);
  if ($('canal-form')) $('canal-form').addEventListener('submit', handleCanalSubmit);
  if ($('canal-reset-btn')) $('canal-reset-btn').addEventListener('click', resetCanalForm);
  if ($('testimonial-form')) $('testimonial-form').addEventListener('submit', handleTestimonialSubmit);
  if ($('tst-reset-btn')) $('tst-reset-btn').addEventListener('click', resetTestimonialForm);
  if ($('stf-photo-file')) {
    $('stf-photo-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('stf-photo-preview').src = URL.createObjectURL(file);
      $('stf-photo-preview').hidden = false;
      if ($('stf-photo-remove')) $('stf-photo-remove').checked = false;
    });
  }
  if ($('tst-photo-file')) {
    $('tst-photo-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      $('tst-photo-preview').src = URL.createObjectURL(file);
      $('tst-photo-preview').hidden = false;
      if ($('tst-photo-remove')) $('tst-photo-remove').checked = false;
    });
  }

  // Modal
  $('db-modal-close').addEventListener('click', closeModal);
  $('db-modal-backdrop').addEventListener('click', (e) => {
    if (e.target === $('db-modal-backdrop')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

// Boot: check Neon PostgreSQL session first, then demo session, otherwise require verified Google Owner session
async function boot() {
  bindEvents();

  try {
    const pgRes = await fetch('/api/auth/me', { credentials: 'include' });
    if (pgRes.ok) {
      const pgData = await pgRes.json();
      if (pgData && pgData.ok && pgData.user) {
        const pgUser = pgData.user;
        const fullName =
          (pgUser.entidade && pgUser.entidade.nome_completo) ||
          pgUser.email;
        const cargoNome =
          (pgUser.cargo && pgUser.cargo.nome) ||
          'Utilizador';
        // Use local demo data store for dashboard widgets until services/projects tables are migrated to PG
        state.demoMode = true;
        state.pgAuth = true;
        state.pgCurrentUser = pgUser;
        state.user = {
          id: pgUser.id,
          name: fullName,
          displayName: fullName,
          email: pgUser.email,
          role: cargoNome,
          photoURL: (pgUser.entidade && pgUser.entidade.foto_url) || '',
        };
        $('auth-gate').style.display = 'none';
        $('db-shell').classList.add('is-ready');
        updateProfileUI(state.user);
        await loadAllData();
        return;
      }
    }
  } catch {
    // Continue to demo / Firebase session checks
  }

  const demoSession = getDemoSession();
  if (demoSession) {
    state.demoMode = true;
    state.user = {
      name: demoSession.name,
      displayName: demoSession.name,
      email: demoSession.identifier,
      role: demoSession.role || 'Controlador Geral (Demo)',
    };
    $('auth-gate').style.display = 'none';
    $('db-shell').classList.add('is-ready');
    updateProfileUI(state.user);
    await loadAllData();
    return;
  }

  try {
    await subscribeAuth(async (user) => {
      const errEl = $('auth-gate-error');
      if (!user) {
        state.user = null;
        $('auth-gate').style.display = 'flex';
        $('db-shell').classList.remove('is-ready');
        return;
      }

      const email = String(user.email || '').toLowerCase();
      if (!user.emailVerified || email !== OWNER_EMAIL) {
        let allowed = false;
        try {
          const { db } = await getFirebase();
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          allowed = adminSnap.exists();
        } catch {
          allowed = false;
        }
        if (!allowed) {
          errEl.textContent = `A conta ${user.email || ''} não tem permissão de Controlador Geral.`;
          errEl.classList.add('is-visible');
          await signOutFirebase();
          return;
        }
      }

      state.demoMode = false;
      state.user = user;
      errEl.classList.remove('is-visible');
      $('auth-gate').style.display = 'none';
      $('db-shell').classList.add('is-ready');
      updateProfileUI(user);
      await loadAllData();
    });
  } catch (err) {
    console.error('Auth init error:', err);
    $('auth-gate-error').textContent = 'Erro ao iniciar ligação com a base de dados.';
    $('auth-gate-error').classList.add('is-visible');
  }
}

boot();
