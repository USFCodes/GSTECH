// Controlador do Painel do Owner GSTech — suporta Modo Nuvem (Google/Firestore) e Modo Demonstração (via /login)

import { COMPANY, GALLERY_PHOTOS, SERVICES } from './data.js';
import {
  clearDemoSession,
  getDemoSession,
  loadDemoData,
  saveDemoData,
} from './demo-seed.js';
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
  Designer: 'pill-sky',
  IT: 'pill-green',
  Técnicos: 'pill-orange',
  Secretaria: 'pill-gray',
  Tesouraria: 'pill-green',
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
  activities: [],
  company: {
    ...COMPANY,
    announcementTitle: 'Operação GSTech 2026 em curso',
    announcementBody: 'Publique novos serviços manualmente, organize fotos por ano na Galeria e acompanhe todos os pedidos enviados pelo site em tempo real.',
  },
  svcCategory: 'Todos',
  galYear: 'Todos',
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
  $('demo-mode-pill').hidden = !state.demoMode;
}

async function loadAllData() {
  if (state.demoMode) {
    const data = loadDemoData();
    state.services = data.services || [];
    state.gallery = data.gallery || [];
    state.notifications = data.notifications || [];
    state.staff = data.staff || [];
    state.activities = data.activities || [];
    state.company = { ...state.company, ...(data.company || {}) };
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
  renderGallery();
  renderNotificationsTable();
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

// 2. Services
function renderServices() {
  const cats = ['Todos', ...new Set(state.services.map((s) => s.category))];
  const tabsEl = $('svc-filter-tabs');
  tabsEl.innerHTML = cats
    .map(
      (c) => `<button type="button" class="filter-chip${state.svcCategory === c ? ' is-active' : ''}" data-scat="${escapeHTML(c)}">${escapeHTML(c)}</button>`
    )
    .join('');
  tabsEl.querySelectorAll('[data-scat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.svcCategory = btn.dataset.scat;
      renderServices();
    });
  });

  const q = ($('svc-search').value || '').trim().toLowerCase();
  const filtered = state.services.filter((s) => {
    const matchCat = state.svcCategory === 'Todos' || s.category === state.svcCategory;
    const matchQ = !q || `${s.title} ${s.category} ${s.shortDesc}`.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  const listEl = $('services-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhum serviço encontrado. Clique em <strong>+ Novo Serviço</strong> para publicar manualmente.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((s) => {
      const img = safeUrl(s.image);
      const delivCount = Array.isArray(s.deliverables) ? s.deliverables.length : 0;
      return `
        <article class="item-card">
          ${
            img
              ? `<div class="item-card-media">
                   <img src="${escapeHTML(img)}" alt="${escapeHTML(s.imageAlt || s.title)}" loading="lazy" />
                   <div class="item-card-badges">
                     <span class="pill pill-gray">${escapeHTML(s.number)}. ${escapeHTML(s.category)}</span>
                     <span class="pill ${s.status === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(s.status)}</span>
                   </div>
                 </div>`
              : `<div style="padding:1rem 1.2rem 0;display:flex;justify-content:space-between;gap:0.5rem;">
                   <span class="pill pill-gray">${escapeHTML(s.number)}. ${escapeHTML(s.category)}</span>
                   <span class="pill ${s.status === 'Publicado' ? 'pill-green' : 'pill-orange'}">${escapeHTML(s.status)}</span>
                 </div>`
          }
          <div class="item-card-body">
            <h3>${escapeHTML(s.title)}</h3>
            <p>${escapeHTML(s.shortDesc)}</p>
            <div class="item-card-meta">
              ${s.timeline ? `Prazo: ${escapeHTML(s.timeline)} · ` : ''}${s.priceHint ? `${escapeHTML(s.priceHint)} · ` : ''}${delivCount} entregável(is)
            </div>
            <div class="item-card-foot">
              <button type="button" class="btn btn-outline btn-sm" data-svc-edit="${escapeHTML(s.id)}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm" data-svc-toggle="${escapeHTML(s.id)}">${s.status === 'Publicado' ? 'Ocultar' : 'Publicar'}</button>
              <button type="button" class="btn btn-danger btn-sm" data-svc-del="${escapeHTML(s.id)}">Eliminar</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('[data-svc-edit]').forEach((b) => b.addEventListener('click', () => editService(b.dataset.svcEdit)));
  listEl.querySelectorAll('[data-svc-toggle]').forEach((b) => b.addEventListener('click', () => toggleServiceStatus(b.dataset.svcToggle)));
  listEl.querySelectorAll('[data-svc-del]').forEach((b) => b.addEventListener('click', () => deleteService(b.dataset.svcDel)));
}

function resetServiceForm() {
  $('service-form').reset();
  $('svc-id').value = '';
  $('service-form-title').textContent = 'Publicar novo serviço';
  $('svc-preview').hidden = true;
  $('svc-number').value = String(state.services.length + 1).padStart(2, '0');
}

function editService(id) {
  const s = state.services.find((item) => item.id === id);
  if (!s) return;
  $('service-form-panel').hidden = false;
  $('service-form-title').textContent = 'Editar serviço';
  $('svc-id').value = s.id;
  $('svc-number').value = s.number || '';
  $('svc-category').value = s.category || 'Software';
  $('svc-title').value = s.title || '';
  $('svc-timeline').value = s.timeline || '';
  $('svc-price').value = s.priceHint || '';
  $('svc-short').value = s.shortDesc || '';
  $('svc-full').value = s.fullDesc || '';
  $('svc-deliverables').value = Array.isArray(s.deliverables) ? s.deliverables.join('\n') : '';
  $('svc-image').value = s.image || '';
  $('svc-image-alt').value = s.imageAlt || '';
  $('svc-status').value = s.status || 'Publicado';
  $('svc-wide').checked = Boolean(s.featuredWide);
  const preview = $('svc-preview');
  const imgUrl = safeUrl(s.image);
  if (imgUrl) {
    preview.src = imgUrl;
    preview.hidden = false;
  } else {
    preview.hidden = true;
  }
  $('service-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleServiceSubmit(e) {
  e.preventDefault();
  const btn = $('svc-save-btn');
  const existingId = $('svc-id').value.trim();
  const number = $('svc-number').value.trim();
  const category = $('svc-category').value;
  const title = $('svc-title').value.trim();
  const timeline = $('svc-timeline').value.trim();
  const priceHint = $('svc-price').value.trim();
  const shortDesc = $('svc-short').value.trim();
  const fullDesc = $('svc-full').value.trim();
  const deliverables = $('svc-deliverables').value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 20);
  let image = $('svc-image').value.trim();
  const imageAlt = $('svc-image-alt').value.trim();
  const status = $('svc-status').value === 'Rascunho' ? 'Rascunho' : 'Publicado';
  const featuredWide = $('svc-wide').checked;

  if (!number || title.length < 2 || shortDesc.length < 10 || fullDesc.length < 10 || deliverables.length === 0) {
    showToast('Preencha número, título, resumo, descrição completa e pelo menos 1 entregável.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';

  try {
    const fileInput = $('svc-image-file');
    if (fileInput.files && fileInput.files[0]) {
      image = await uploadImageFile(fileInput.files[0]);
      $('svc-image').value = image;
    }

    const id = existingId || slugId('svc', title);
    const payload = {
      number: number.slice(0, 10),
      title: title.slice(0, 140),
      category: category.slice(0, 50),
      shortDesc: shortDesc.slice(0, 400),
      fullDesc: fullDesc.slice(0, 3000),
      deliverables,
      timeline: timeline.slice(0, 80),
      priceHint: priceHint.slice(0, 80),
      image: image.slice(0, 500),
      imageAlt: imageAlt.slice(0, 200),
      featuredWide,
      status,
    };

    if (state.demoMode) {
      if (existingId) {
        const idx = state.services.findIndex((x) => x.id === existingId);
        if (idx >= 0) state.services[idx] = { ...state.services[idx], ...payload };
      } else {
        state.services.push({ id, ...payload });
      }
      state.services.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
      persistDemoState();
      await logActivity(`${existingId ? 'Serviço atualizado' : 'Novo serviço publicado'}: ${payload.title}`, 'service');
      renderAll();
    } else {
      const { db } = await getFirebase();
      const ref = doc(db, 'services', id);
      if (existingId) {
        await updateDoc(ref, { ...payload, updatedAt: serverTimestamp() });
      } else {
        await setDoc(ref, { ...payload, ownerId: state.user.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      await logActivity(`${existingId ? 'Serviço atualizado' : 'Novo serviço publicado'}: ${payload.title}`, 'service');
      await loadAllData();
    }

    showToast(existingId ? 'Serviço atualizado com sucesso.' : 'Serviço guardado com sucesso.');
    $('service-form-panel').hidden = true;
    resetServiceForm();
  } catch (err) {
    showToast(err.message || 'Não foi possível guardar o serviço.', true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Serviço';
  }
}

async function toggleServiceStatus(id) {
  const s = state.services.find((item) => item.id === id);
  if (!s) return;
  const next = s.status === 'Publicado' ? 'Rascunho' : 'Publicado';
  if (state.demoMode) {
    s.status = next;
    persistDemoState();
    await logActivity(`Serviço "${s.title}" alterado para ${next}`, 'service');
    renderAll();
    showToast(`Estado alterado para ${next}.`);
    return;
  }
  try {
    const { db } = await getFirebase();
    await updateDoc(doc(db, 'services', id), { status: next, updatedAt: serverTimestamp() });
    await logActivity(`Serviço "${s.title}" alterado para ${next}`, 'service');
    showToast(`Estado alterado para ${next}.`);
    await loadAllData();
  } catch (err) {
    await handleFirestoreError(err, OperationType.UPDATE, `services/${id}`);
  }
}

async function deleteService(id) {
  const s = state.services.find((item) => item.id === id);
  if (!s) return;
  openModal(
    'Eliminar serviço',
    `<p>Tem a certeza de que pretende eliminar permanentemente o serviço <strong>${escapeHTML(s.title)}</strong>?</p>`,
    `
      <button type="button" class="btn btn-outline btn-sm" id="modal-cancel">Cancelar</button>
      <button type="button" class="btn btn-danger btn-sm" id="modal-confirm">Eliminar</button>
    `
  );
  $('modal-cancel').addEventListener('click', closeModal);
  $('modal-confirm').addEventListener('click', async () => {
    if (state.demoMode) {
      state.services = state.services.filter((x) => x.id !== id);
      persistDemoState();
      await logActivity(`Serviço eliminado: ${s.title}`, 'service');
      closeModal();
      renderAll();
      showToast('Serviço eliminado.');
      return;
    }
    try {
      const { db } = await getFirebase();
      await deleteDoc(doc(db, 'services', id));
      await logActivity(`Serviço eliminado: ${s.title}`, 'service');
      closeModal();
      showToast('Serviço eliminado.');
      await loadAllData();
    } catch (err) {
      await handleFirestoreError(err, OperationType.DELETE, `services/${id}`);
    }
  });
}

async function seedExistingServices() {
  if (state.demoMode) {
    let added = 0;
    for (const s of SERVICES) {
      if (state.services.some((x) => x.id === s.id)) continue;
      state.services.push({ ...s, timeline: '2 a 6 semanas', priceHint: 'Sob orçamento', status: 'Publicado' });
      added++;
    }
    persistDemoState();
    renderAll();
    showToast(added ? `${added} serviços importados.` : 'Todos os serviços já existem.');
    return;
  }
  try {
    const { db } = await getFirebase();
    let added = 0;
    for (const s of SERVICES) {
      if (state.services.some((item) => item.id === s.id)) continue;
      await setDoc(doc(db, 'services', s.id), {
        number: s.number,
        title: s.title,
        category: s.category,
        shortDesc: s.shortDesc,
        fullDesc: s.fullDesc,
        deliverables: s.deliverables,
        timeline: '2 a 6 semanas',
        priceHint: 'Sob orçamento',
        image: s.image || '',
        imageAlt: s.imageAlt || '',
        featuredWide: Boolean(s.featuredWide),
        status: 'Publicado',
        ownerId: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added++;
    }
    await logActivity(`Catálogo inicial importado (${added} serviços)`, 'service');
    showToast(added ? `${added} serviços importados para a base de dados.` : 'Todos os serviços já existem.');
    await loadAllData();
  } catch (err) {
    showToast('Não foi possível importar os serviços.', true);
    await handleFirestoreError(err, OperationType.WRITE, 'services');
  }
}

// 3. Gallery
function renderGallery() {
  const years = ['Todos', ...[...new Set(state.gallery.map((g) => g.year))].sort((a, b) => b.localeCompare(a))];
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
    const matchYear = state.galYear === 'Todos' || g.year === state.galYear;
    const matchQ = !q || `${g.title} ${g.eventType} ${g.location} ${g.description}`.toLowerCase().includes(q);
    return matchYear && matchQ;
  });

  const listEl = $('gallery-list');
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="empty-box" style="grid-column:1/-1;">Nenhuma foto registada para este filtro. Clique em <strong>+ Nova Foto / Evento</strong>.</div>`;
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
              <button type="button" class="btn btn-outline btn-sm" data-gal-edit="${escapeHTML(g.id)}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm" data-gal-toggle="${escapeHTML(g.id)}">${g.status === 'Publicado' ? 'Ocultar' : 'Publicar'}</button>
              <button type="button" class="btn btn-danger btn-sm" data-gal-del="${escapeHTML(g.id)}">Eliminar</button>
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
  $('gal-preview').hidden = true;
  const today = new Date().toISOString().slice(0, 10);
  $('gal-date').value = today;
  $('gal-year').value = today.slice(0, 4);
  $('gal-location').value = 'Bissau, Guiné-Bissau';
}

function editGalleryItem(id) {
  const g = state.gallery.find((item) => item.id === id);
  if (!g) return;
  $('gallery-form-panel').hidden = false;
  $('gallery-form-title').textContent = 'Editar foto da galeria';
  $('gal-id').value = g.id;
  $('gal-year').value = g.year || '';
  $('gal-date').value = g.publishDate || '';
  $('gal-title').value = g.title || '';
  $('gal-event-type').value = g.eventType || 'Evento';
  $('gal-location').value = g.location || '';
  $('gal-desc').value = g.description || '';
  $('gal-image').value = g.image || '';
  $('gal-alt').value = g.alt || '';
  $('gal-status').value = g.status || 'Publicado';
  const preview = $('gal-preview');
  const imgUrl = safeUrl(g.image);
  if (imgUrl) {
    preview.src = imgUrl;
    preview.hidden = false;
  } else {
    preview.hidden = true;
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
  let image = $('gal-image').value.trim();
  const alt = $('gal-alt').value.trim();
  const status = $('gal-status').value === 'Rascunho' ? 'Rascunho' : 'Publicado';

  if (!/^[0-9]{4}$/.test(year) || !publishDate || title.length < 2 || !location || description.length < 4) {
    showToast('Preencha ano (4 dígitos), data, título, localização e descrição.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';

  try {
    const fileInput = $('gal-image-file');
    if (fileInput.files && fileInput.files[0]) {
      image = await uploadImageFile(fileInput.files[0]);
      $('gal-image').value = image;
    }

    if (!image) {
      showToast('Envie uma fotografia ou indique o URL da imagem.', true);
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
    body.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--db-text-muted);padding:1.75rem;">Nenhum trabalhador registado ainda. Clique em <strong>+ Registar Trabalhador</strong>.</td></tr>`;
    pwSelect.innerHTML = `<option value="">Registe primeiro um trabalhador</option>`;
    return;
  }

  pwSelect.innerHTML = state.staff
    .map((m) => `<option value="${escapeHTML(m.id)}">${escapeHTML(m.name)} — ${escapeHTML(m.role)} (${escapeHTML(m.email)})</option>`)
    .join('');

  body.innerHTML = state.staff
    .map((m) => {
      const roleClass = ROLE_BADGE_MAP[m.role] || 'pill-gray';
      return `
        <tr>
          <td class="db-table-nowrap"><strong>${escapeHTML(m.name)}</strong></td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(m.email)}</td>
          <td class="db-table-nowrap"><span class="pill ${roleClass}">${escapeHTML(m.role)}</span></td>
          <td class="db-table-nowrap" style="color:var(--db-text-secondary);">${escapeHTML(m.phone || '—')}</td>
          <td class="db-table-nowrap"><span class="pill ${m.status === 'Ativo' ? 'pill-green' : 'pill-red'}">${escapeHTML(m.status)}</span></td>
          <td>
            <div class="db-table-actions">
              <button type="button" class="btn btn-outline btn-sm" data-stf-edit="${escapeHTML(m.id)}">Editar</button>
              <button type="button" class="btn btn-outline btn-sm" data-stf-pw="${escapeHTML(m.id)}">Senha</button>
              <button type="button" class="btn btn-danger btn-sm" data-stf-del="${escapeHTML(m.id)}">Remover</button>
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

function resetStaffForm() {
  $('staff-form').reset();
  $('stf-id').value = '';
  $('staff-form-title').textContent = 'Registar novo trabalhador';
  $('stf-pw-group').hidden = false;
}

function editStaffMember(id) {
  const m = state.staff.find((item) => item.id === id);
  if (!m) return;
  $('staff-form-panel').hidden = false;
  $('staff-form-title').textContent = 'Editar trabalhador';
  $('stf-id').value = m.id;
  $('stf-name').value = m.name || '';
  $('stf-email').value = m.email || '';
  $('stf-phone').value = m.phone || '';
  $('stf-role').value = m.role || 'IT';
  $('stf-status').value = m.status || 'Ativo';
  $('stf-notes').value = m.notes || '';
  $('stf-pw-group').hidden = true;
  $('staff-form-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function handleStaffSubmit(e) {
  e.preventDefault();
  const btn = $('stf-save-btn');
  const existingId = $('stf-id').value.trim();
  const name = $('stf-name').value.trim();
  const email = $('stf-email').value.trim().toLowerCase();
  const phone = $('stf-phone').value.trim();
  const role = $('stf-role').value;
  const status = $('stf-status').value === 'Inativo' ? 'Inativo' : 'Ativo';
  const notes = $('stf-notes').value.trim();
  const initialPassword = $('stf-password').value;

  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    showToast('Informe um nome válido e um e-mail profissional válido.', true);
    return;
  }

  if (!existingId && initialPassword && initialPassword.length < 6) {
    showToast('A palavra-passe inicial deve ter pelo menos 6 caracteres.', true);
    return;
  }

  btn.disabled = true;
  btn.textContent = 'A guardar...';

  try {
    const id = existingId || slugId('stf', name);
    const payload = {
      name: name.slice(0, 120),
      email: email.slice(0, 160),
      phone: phone.slice(0, 40),
      role,
      status,
      notes: notes.slice(0, 600),
    };

    if (state.demoMode) {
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
        if (initialPassword) {
          const passwordHash = await hashPasswordOnServer(initialPassword);
          await setDoc(doc(db, 'staff', id, 'private', 'auth'), {
            passwordHash,
            updatedBy: state.user.uid,
            passwordUpdatedAt: serverTimestamp(),
          });
        }
      }
      await logActivity(`${existingId ? 'Trabalhador atualizado' : 'Novo trabalhador registado'}: ${payload.name} (${payload.role})`, 'staff');
      await loadAllData();
    }

    showToast(existingId ? 'Dados do trabalhador atualizados.' : 'Trabalhador registado com sucesso.');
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
  if (pwNew.length < 6) {
    showToast('A nova palavra-passe deve ter pelo menos 6 caracteres.', true);
    return;
  }
  if (pwNew !== pwConfirm) {
    showToast('A confirmação da palavra-passe não coincide.', true);
    return;
  }

  const member = state.staff.find((m) => m.id === staffId);
  if (state.demoMode) {
    if (member) member.passwordUpdatedAt = new Date().toISOString();
    persistDemoState();
    await logActivity(`Palavra-passe atualizada para ${member ? member.name : 'trabalhador'} (demo)`, 'settings');
    $('password-form').reset();
    renderOverview();
    showToast('Palavra-passe atualizada no modo demonstração.');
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
    await logActivity(`Palavra-passe atualizada para ${member ? member.name : 'trabalhador'}`, 'settings');
    $('password-form').reset();
    showToast('Palavra-passe atualizada e encriptada com segurança.');
  } catch (err) {
    showToast(err.message || 'Erro ao atualizar a palavra-passe.', true);
  }
}

function renderCompanyForm() {
  $('cmp-name').value = state.company.name || 'GSTech';
  $('cmp-email').value = state.company.email || '';
  $('cmp-phone1').value = state.company.phonePrimary || '';
  $('cmp-phone2').value = state.company.phoneSecondary || '';
  $('cmp-location').value = state.company.location || '';
  $('cmp-hours').value = state.company.hours || '';
  $('cmp-address').value = state.company.address || '';
  $('cmp-tagline').value = state.company.tagline || '';
  $('cmp-ann-title').value = state.company.announcementTitle || '';
  $('cmp-ann-body').value = state.company.announcementBody || '';
}

async function handleCompanySubmit(e) {
  e.preventDefault();
  const payload = {
    name: ($('cmp-name').value.trim() || 'GSTech').slice(0, 100),
    email: $('cmp-email').value.trim().slice(0, 160),
    phonePrimary: $('cmp-phone1').value.trim().slice(0, 40),
    phoneSecondary: $('cmp-phone2').value.trim().slice(0, 40),
    location: $('cmp-location').value.trim().slice(0, 120),
    hours: $('cmp-hours').value.trim().slice(0, 120),
    address: $('cmp-address').value.trim().slice(0, 200),
    tagline: $('cmp-tagline').value.trim().slice(0, 240),
    announcementTitle: $('cmp-ann-title').value.trim().slice(0, 160),
    announcementBody: $('cmp-ann-body').value.trim().slice(0, 600),
  };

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

function switchSettingsTab(tab) {
  document.querySelectorAll('#settings-tabs .filter-chip').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.stab === tab);
  });
  $('stab-staff').hidden = tab !== 'staff';
  $('stab-passwords').hidden = tab !== 'passwords';
  $('stab-company').hidden = tab !== 'company';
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

  // Services
  $('new-service-btn').addEventListener('click', () => {
    resetServiceForm();
    $('service-form-panel').hidden = false;
  });
  $('cancel-service-btn').addEventListener('click', () => { $('service-form-panel').hidden = true; });
  $('svc-reset-btn').addEventListener('click', () => { $('service-form-panel').hidden = true; resetServiceForm(); });
  $('service-form').addEventListener('submit', handleServiceSubmit);
  $('svc-search').addEventListener('input', renderServices);
  $('seed-services-btn').addEventListener('click', seedExistingServices);
  $('svc-image-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    $('svc-preview').src = URL.createObjectURL(file);
    $('svc-preview').hidden = false;
  });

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
    if (/^\d{4}-\d{2}-\d{2}$/.test(val)) $('gal-year').value = val.slice(0, 4);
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
  $('company-form').addEventListener('submit', handleCompanySubmit);

  // Modal
  $('db-modal-close').addEventListener('click', closeModal);
  $('db-modal-backdrop').addEventListener('click', (e) => {
    if (e.target === $('db-modal-backdrop')) closeModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });
}

// Boot: check demo session first (from /login admin@gstech.com), otherwise require verified Google Owner session
async function boot() {
  bindEvents();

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
