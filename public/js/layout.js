// Header compartilhado (estilo industrial minimalista), menu mobile e footer

import { COMPANY } from './data.js';
import { escapeHTML, ICONS } from './ui.js';

const LOGO_SRC = '/assets/aistudio/WhatsApp-Image-2026-12-21-at-10-30-30-removebg-preview_ab466dbb.png';

const NAV_ITEMS = [
  { href: '/servicos', key: 'servicos', label: 'Serviços' },
  { href: '/projetos', key: 'projetos', label: 'Projetos' },
  { href: '/planos', key: 'planos', label: 'Planos' },
  { href: '/sobre', key: 'sobre', label: 'Sobre' },
  { href: '/galerias', key: 'galerias', label: 'Galerias' },
];

let publicSiteConfigPromise = null;

export function sanitizePublicHref(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  if (/^(mailto:|tel:)/i.test(s)) return s;
  if (/^https?:/i.test(s)) {
    try {
      const parsed = new URL(s);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
    } catch {
      return '';
    }
  }
  return '';
}

export function fetchPublicSiteConfig() {
  if (publicSiteConfigPromise) return publicSiteConfigPromise;
  publicSiteConfigPromise = fetch('/api/public/site-config', {
    headers: { Accept: 'application/json' },
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = await res.json();
      return data && data.ok ? data : null;
    })
    .catch(() => null);
  return publicSiteConfigPromise;
}

function getPreferredWhatsappHref(info, canais) {
  const list = Array.isArray(canais) ? canais : [];
  const wa = list.find((c) => c.ativo !== false && String(c.tipo).toLowerCase() === 'whatsapp' && sanitizePublicHref(c.valor));
  if (wa) return sanitizePublicHref(wa.valor);
  return sanitizePublicHref(info?.whatsappHref || COMPANY.whatsappHref);
}

function applyLiveSiteConfigToLayout(config) {
  if (!config) return;
  const info = config.info || {};
  const canais = Array.isArray(config.canais) ? config.canais.filter((c) => c.ativo !== false) : [];
  const companyName = info.nome_empresa || COMPANY.name;
  const location = info.location || [info.cidade, info.pais].filter(Boolean).join(', ') || COMPANY.location;
  const tagline = info.descricao_slogan || COMPANY.tagline;
  const phonePrimary = info.telefone_principal || COMPANY.phonePrimary;
  const phonePrimaryHref = sanitizePublicHref(info.phonePrimaryHref || COMPANY.phonePrimaryHref);
  const phoneSecondary = info.telefone_secundario || COMPANY.phoneSecondary;
  const phoneSecondaryHref = sanitizePublicHref(info.phoneSecondaryHref || COMPANY.phoneSecondaryHref);
  const email = info.email_comercial || COMPANY.email;
  const emailHref = sanitizePublicHref(info.emailHref || COMPANY.emailHref);
  const waHref = getPreferredWhatsappHref(info, canais);

  const brandAria = document.querySelector('.site-header .brand');
  if (brandAria) brandAria.setAttribute('aria-label', `${companyName} — Página inicial`);

  const drawerWa = document.querySelector('[data-company-whatsapp]');
  if (drawerWa && waHref) drawerWa.setAttribute('href', waHref);

  const footerDesc = document.querySelector('[data-company-desc]');
  if (footerDesc) {
    footerDesc.textContent = `${tagline}. Atendimento presencial em ${location} e remoto.`;
  }

  const footerContacts = document.querySelector('[data-company-contacts]');
  if (footerContacts) {
    const items = [];
    if (phonePrimary && phonePrimaryHref) {
      items.push(`<li><a href="${escapeHTML(phonePrimaryHref)}">${escapeHTML(phonePrimary)}</a></li>`);
    }
    if (phoneSecondary && phoneSecondaryHref) {
      items.push(`<li><a href="${escapeHTML(phoneSecondaryHref)}">${escapeHTML(phoneSecondary)}</a></li>`);
    }
    if (email && emailHref) {
      items.push(`<li><a href="${escapeHTML(emailHref)}">${escapeHTML(email)}</a></li>`);
    }
    items.push('<li><a href="/faq">Perguntas Frequentes</a></li>');
    items.push('<li><a href="/contato">Fale Conosco</a></li>');
    footerContacts.innerHTML = items.join('');
  }

  const footerCopy = document.querySelector('[data-company-copyright]');
  if (footerCopy) {
    const year = new Date().getFullYear();
    footerCopy.textContent = `© ${year} ${companyName} · ${location}`;
  }

  const footerBottomLinks = document.querySelector('[data-company-canais]');
  if (footerBottomLinks) {
    const baseLinks = [
      '<a href="/faq">Ajuda</a>',
      '<a href="/contato">Suporte</a>',
    ];
    const channelLinks = canais
      .filter((c) => {
        const t = String(c.tipo || '').toLowerCase();
        return t !== 'email' && t !== 'telefone';
      })
      .map((c) => {
        const href = sanitizePublicHref(c.valor);
        if (!href) return '';
        const isExternal = /^https?:/i.test(href);
        const relAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escapeHTML(href)}"${relAttr}>${escapeHTML(c.nome || c.tipo)}</a>`;
      })
      .filter(Boolean);
    if (!channelLinks.length && waHref) {
      channelLinks.push(`<a href="${escapeHTML(waHref)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>`);
    }
    footerBottomLinks.innerHTML = [...baseLinks, ...channelLinks].join('');
  }

  const heroStamp = document.querySelector('.hero-stamp');
  if (heroStamp && (info.cidade || info.pais)) {
    const cityEl = heroStamp.querySelector('strong');
    const countryEl = heroStamp.querySelector('.hero-stamp-block span');
    if (cityEl && info.cidade) cityEl.textContent = info.cidade;
    if (countryEl && info.pais) countryEl.textContent = info.pais;
    heroStamp.setAttribute('aria-label', `Sede em ${location}`);
  }

  const aboutBrand = document.querySelector('[data-company-about-link]');
  if (aboutBrand) aboutBrand.textContent = `Sobre a ${companyName}`;
}

export function mountLayout(activePage) {
  const headerMount = document.getElementById('site-header');
  const footerMount = document.getElementById('site-footer');

  if (headerMount) {
    const linksHTML = NAV_ITEMS.map(
      (item) =>
        `<a class="nav-link${item.key === activePage ? ' is-active' : ''}" href="${item.href}"${
          item.key === activePage ? ' aria-current="page"' : ''
        }>${escapeHTML(item.label)}</a>`
    ).join('');

    const drawerLinksHTML = [
      { href: '/', key: 'home', label: 'Início' },
      ...NAV_ITEMS,
      { href: '/faq', key: 'faq', label: 'FAQ' },
    ]
      .map(
        (item) =>
          `<a class="drawer-link${item.key === activePage ? ' is-active' : ''}" href="${item.href}">${escapeHTML(
            item.label
          )}</a>`
      )
      .join('');

    headerMount.outerHTML = `
      <a class="skip-link" href="#main-content">Saltar para o conteúdo</a>
      <header class="site-header" id="site-header">
        <div class="container header-inner">
          <a class="brand" href="/" aria-label="GSTech — Página inicial">
            <span class="brand-logo-wrap"><img class="brand-logo" src="${LOGO_SRC}" alt="Logotipo GSTech" /> <span>Tech</span></span>
            <span class="brand-mark" aria-hidden="true"></span>
          </a>
          <nav class="nav-links" aria-label="Navegação principal">
            ${linksHTML}
          </nav>
          <div class="header-actions">
            <a class="btn btn-white btn-sm header-cta" href="/contato">Fale Conosco</a>
            <button type="button" class="menu-toggle" id="menu-toggle" aria-label="Abrir menu" aria-expanded="false" aria-controls="mobile-drawer">
              ${ICONS.menu}
            </button>
          </div>
        </div>
      </header>
      <div class="drawer-backdrop" id="drawer-backdrop"></div>
      <aside class="mobile-drawer" id="mobile-drawer" aria-hidden="true" aria-label="Menu móvel">
        <div class="drawer-top">
          <a class="brand" href="/">
            <span class="brand-logo-wrap"><img class="brand-logo" src="${LOGO_SRC}" alt="Logotipo GSTech" /></span>
            <span>gstech</span><span class="brand-mark" aria-hidden="true"></span>
          </a>
          <button type="button" class="drawer-close" id="drawer-close" aria-label="Fechar menu">
            ${ICONS.close}
          </button>
        </div>
        <nav class="drawer-nav" aria-label="Links móveis">
          ${drawerLinksHTML}
        </nav>
        <div class="drawer-footer">
          <a class="btn btn-accent btn-block" href="/contato">Fale Conosco</a>
          <a class="btn btn-outline-light btn-block" data-company-whatsapp href="${COMPANY.whatsappHref}" target="_blank" rel="noopener noreferrer">WhatsApp Direto</a>
        </div>
      </aside>
    `;

    bindHeaderBehaviors();
  }

  if (footerMount) {
    const year = new Date().getFullYear();
    footerMount.outerHTML = `
      <footer class="site-footer" id="site-footer">
        <div class="container">
          <div class="footer-grid">
            <div class="footer-col">
              <a class="brand" href="/">
                <span class="brand-logo-wrap"><img class="brand-logo" src="${LOGO_SRC}" alt="Logotipo GSTech" /></span>
                <span>gstech</span><span class="brand-mark" aria-hidden="true"></span>
              </a>
              <p class="footer-desc" data-company-desc>
                ${escapeHTML(COMPANY.tagline)}. Atendimento presencial em ${escapeHTML(COMPANY.location)} e remoto.
              </p>
            </div>
            <div class="footer-col">
              <h4><a class="footer-heading-link" href="/login">Empresa</a></h4>
              <ul class="footer-links">
                <li><a href="/servicos">Serviços</a></li>
                <li><a href="/projetos">Projetos Realizados</a></li>
                <li><a href="/planos">Planos e Preços</a></li>
                <li><a href="/sobre" data-company-about-link>Sobre a GSTech</a></li>
                <li><a href="/galerias">Galerias</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <h4>Contacto</h4>
              <ul class="footer-links" data-company-contacts>
                <li><a href="${COMPANY.phonePrimaryHref}">${escapeHTML(COMPANY.phonePrimary)}</a></li>
                <li><a href="${COMPANY.phoneSecondaryHref}">${escapeHTML(COMPANY.phoneSecondary)}</a></li>
                <li><a href="${COMPANY.emailHref}">${escapeHTML(COMPANY.email)}</a></li>
                <li><a href="/faq">Perguntas Frequentes</a></li>
                <li><a href="/contato">Fale Conosco</a></li>
              </ul>
            </div>
            <div class="footer-col">
              <h4>Novidades</h4>
              <p class="footer-desc">Notas práticas sobre software, redes e segurança digital. Sem spam.</p>
              <form class="footer-newsletter" id="newsletter-form" novalidate>
                <label class="sr-only" for="newsletter-email">O seu e-mail</label>
                <div class="footer-newsletter-row">
                  <input id="newsletter-email" name="email" type="email" class="footer-input" placeholder="nome@empresa.com" autocomplete="email" required />
                  <button type="submit" class="btn btn-accent btn-sm">Enviar</button>
                </div>
                <p class="footer-msg" id="newsletter-msg" role="status" aria-live="polite"></p>
              </form>
            </div>
          </div>
          <div class="footer-bottom">
            <span data-company-copyright>© ${year} ${escapeHTML(COMPANY.name)} · ${escapeHTML(COMPANY.location)}</span>
            <div class="footer-bottom-links" data-company-canais>
              <a href="/faq">Ajuda</a>
              <a href="/contato">Suporte</a>
              <a href="${COMPANY.whatsappHref}" target="_blank" rel="noopener noreferrer">WhatsApp</a>
            </div>
          </div>
        </div>
      </footer>
    `;

    bindNewsletterForm();
  }

  fetchPublicSiteConfig().then(applyLiveSiteConfigToLayout);
}

function mountScrollProgress() {
  if (document.getElementById('scroll-progress-btn')) return null;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'scroll-progress-btn';
  btn.className = 'scroll-progress-btn';
  btn.setAttribute('aria-label', 'Voltar ao topo da página');
  btn.title = 'Voltar ao topo';
  btn.innerHTML = `
    <svg class="scroll-progress-svg" viewBox="0 0 48 48" aria-hidden="true">
      <circle class="scroll-progress-track" cx="24" cy="24" r="20"></circle>
      <circle class="scroll-progress-ring" cx="24" cy="24" r="20"></circle>
    </svg>
    <span class="scroll-progress-pct">0%</span>
    <svg class="scroll-progress-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 19V5"></path>
      <path d="m5 12 7-7 7 7"></path>
    </svg>
  `;
  btn.addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.body.appendChild(btn);
  return btn;
}

function bindHeaderBehaviors() {
  const header = document.getElementById('site-header');
  const toggleBtn = document.getElementById('menu-toggle');
  const closeBtn = document.getElementById('drawer-close');
  const drawer = document.getElementById('mobile-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const progressBtn = mountScrollProgress();
  const progressRing = progressBtn ? progressBtn.querySelector('.scroll-progress-ring') : null;
  const progressPct = progressBtn ? progressBtn.querySelector('.scroll-progress-pct') : null;
  const circumference = 125.66;

  let lastScrollY = window.scrollY;
  let ticking = false;

  const updateOnScroll = () => {
    ticking = false;
    const y = Math.max(0, window.scrollY);
    const drawerOpen = drawer && drawer.classList.contains('is-open');

    if (header) {
      header.classList.toggle('is-scrolled', y > 18);
      if (drawerOpen || y <= 88) {
        header.classList.remove('is-hidden');
      } else {
        const delta = y - lastScrollY;
        if (delta > 6) {
          header.classList.add('is-hidden');
        } else if (delta < -6) {
          header.classList.remove('is-hidden');
        }
      }
    }

    if (progressBtn && progressRing && progressPct) {
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
      const ratio = Math.min(1, Math.max(0, y / maxScroll));
      const pct = Math.round(ratio * 100);
      progressRing.style.strokeDashoffset = String(circumference * (1 - ratio));
      progressPct.textContent = `${pct}%`;
      progressBtn.classList.toggle('is-visible', y > 24);
    }

    lastScrollY = y;
  };

  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(updateOnScroll);
    }
  };

  updateOnScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });

  const setOpen = (open) => {
    if (!drawer || !backdrop || !toggleBtn) return;
    drawer.classList.toggle('is-open', open);
    backdrop.classList.toggle('is-open', open);
    drawer.setAttribute('aria-hidden', String(!open));
    toggleBtn.setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
    if (open && header) header.classList.remove('is-hidden');
    if (open && closeBtn) closeBtn.focus();
    if (!open) toggleBtn.focus();
  };

  if (toggleBtn) toggleBtn.addEventListener('click', () => setOpen(true));
  if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
  if (backdrop) backdrop.addEventListener('click', () => setOpen(false));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && drawer.classList.contains('is-open')) {
      setOpen(false);
    }
  });
}

function bindNewsletterForm() {
  const form = document.getElementById('newsletter-form');
  const input = document.getElementById('newsletter-email');
  const msg = document.getElementById('newsletter-msg');
  if (!form || !input || !msg) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = input.value.trim();
    const submitBtn = form.querySelector('button[type="submit"]');

    msg.className = 'footer-msg';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      msg.textContent = 'Introduza um endereço de e-mail válido.';
      msg.classList.add('is-err');
      input.focus();
      return;
    }

    submitBtn.disabled = true;
    msg.textContent = 'A registar...';

    try {
      const response = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();

      if (!response.ok || !data.ok) {
        msg.textContent = data.error || 'Não foi possível concluir a inscrição.';
        msg.classList.add('is-err');
      } else {
        msg.textContent = data.message;
        msg.classList.add('is-ok');
        if (!data.duplicate) {
          form.reset();
          import('./firebase-client.js')
            .then(({ submitPublicNotification }) =>
              submitPublicNotification({
                type: 'newsletter',
                title: `Nova inscrição na newsletter: ${email}`,
                senderEmail: email,
                message: `O endereço ${email} subscreveu as novidades da GSTech.`,
              })
            )
            .catch(() => {});
        }
      }
    } catch {
      msg.textContent = 'Erro de ligação. Tente novamente em instantes.';
      msg.classList.add('is-err');
    } finally {
      submitBtn.disabled = false;
    }
  });
}
