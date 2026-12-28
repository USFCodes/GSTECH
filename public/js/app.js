// Controlador principal GSTech — renderização dinâmica e interatividade por página

import {
  ARTICLES,
  COMPANY,
  FAQS,
  GALLERY_PHOTOS,
  PLANS,
  PROCESS_STEPS,
  PROOF_STATS,
  TESTIMONIALS,
} from './data.js';
import { fetchPublicSiteConfig, mountLayout, sanitizePublicHref } from './layout.js';
import { bindImageFallbacks, escapeHTML, formatCFA, ICONS, openModal } from './ui.js';
import {
  fetchPublishedGallery,
  submitPublicNotification,
} from './firebase-client.js';

const activePage = document.body.dataset.page || 'home';
mountLayout(activePage);
bindImageFallbacks(document);

let liveServices = [];
let liveServicosTree = [];
let liveServicosPromise = null;
let liveGallery = GALLERY_PHOTOS;
let liveProjects = [];

function fetchPublicServicosTree() {
  if (liveServicosPromise) return liveServicosPromise;
  liveServicosPromise = fetch('/api/public/servicos', {
    headers: { Accept: 'application/json' },
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.ok && Array.isArray(data.servicos)) {
        liveServicosTree = data.servicos;
        liveServices = data.servicos;
        return liveServicosTree;
      }
      return [];
    })
    .catch(() => []);
  return liveServicosPromise;
}

function formatPlanPricePair(plan, cycle = 'monthly') {
  const billing = plan.billingType || plan.tipo_cobranca || 'one-time';
  if (billing === 'custom') {
    return {
      amountText: plan.priceLabel || plan.preco_texto || 'Sob consulta',
      periodLabel: plan.periodLabel || plan.periodo_label || '',
      isCustom: true,
      isRecurring: false,
    };
  }
  if (billing === 'recurring') {
    const monthly = Number(plan.monthlyPrice ?? plan.preco_mensal ?? 0);
    const annual = Number(plan.annualPrice ?? plan.preco_anual ?? monthly);
    const price = cycle === 'annual' ? annual : monthly;
    return {
      amountText: formatCFA(price),
      periodLabel: cycle === 'annual' ? '/mês (anual)' : '/mês',
      isCustom: false,
      isRecurring: true,
    };
  }
  const oneTime = Number(plan.price ?? plan.preco ?? 0);
  return {
    amountText: oneTime > 0 ? formatCFA(oneTime) : (plan.priceLabel || plan.preco_texto || 'Sob consulta'),
    periodLabel: plan.periodLabel || plan.periodo_label || '',
    isCustom: oneTime <= 0,
    isRecurring: false,
  };
}

function findSubserviceInTree(subId) {
  const target = String(subId || '');
  for (const svc of liveServicosTree) {
    const subs = Array.isArray(svc.subservices) ? svc.subservices : (Array.isArray(svc.subservicos) ? svc.subservicos : []);
    const found = subs.find((s) => String(s.id) === target || s.slug === target);
    if (found) return { service: svc, sub: found };
  }
  return null;
}

// Helpers de modais reutilizáveis
function openServiceModal(serviceId, trigger) {
  const target = String(serviceId || '');
  const service = liveServicosTree.find((s) => String(s.id) === target || s.slug === target);
  if (!service) return;

  const deliverables = Array.isArray(service.deliverables) ? service.deliverables : (Array.isArray(service.entregaveis) ? service.entregaveis : []);
  const deliverablesHTML = deliverables
    .map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`)
    .join('');

  const subs = Array.isArray(service.subservices) ? service.subservices : (Array.isArray(service.subservicos) ? service.subservicos : []);
  const subsHTML = subs.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">Subserviços incluídos (${subs.length})</h4>
        <div class="modal-examples">
          ${subs
            .map((sub) => {
              const planCount = Array.isArray(sub.plans) ? sub.plans.length : (Array.isArray(sub.valores) ? sub.valores.length : 0);
              const href = `/planos#${encodeURIComponent(service.planGroup || service.slug)}/${encodeURIComponent(sub.slug || sub.id)}`;
              return `
                <div class="modal-example-row">
                  <div>
                    <div class="modal-example-name">${escapeHTML(sub.number || sub.numero || '')}. ${escapeHTML(sub.title || sub.titulo || '')}</div>
                    ${sub.shortDesc || sub.resumo_curto ? `<div class="modal-example-meta">${escapeHTML(sub.shortDesc || sub.resumo_curto)}</div>` : ''}
                  </div>
                  <a class="modal-example-link" href="${href}">${planCount} plano(s)</a>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  openModal(
    {
      kicker: `${service.number || service.numero}. ${service.category || service.categoria}`,
      title: service.title || service.titulo,
      bodyHTML: `
        <p>${escapeHTML(service.fullDesc || service.descricao_completa || service.shortDesc || service.resumo_curto)}</p>
        ${
          deliverablesHTML
            ? `<div>
                 <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">O que está incluído</h4>
                 <ul class="modal-list">${deliverablesHTML}</ul>
               </div>`
            : ''
        }
        ${subsHTML}
        <div class="modal-footer">
          <a class="btn btn-outline-light" href="/planos#${encodeURIComponent(service.planGroup || service.slug)}">Ver preços</a>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(service.title || service.titulo)}">
            Pedir Orçamento ${ICONS.arrowRight}
          </a>
        </div>
      `,
    },
    trigger
  );
}

function openCatalogItemModal(itemId, trigger) {
  const match = findSubserviceInTree(itemId);
  if (!match) return;
  const { service, sub: item } = match;

  const externalIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

  const rawExamples = Array.isArray(item.examples) ? item.examples : (Array.isArray(item.exemplos) ? item.exemplos : []);
  const examplesHTML = rawExamples.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.7rem;">Exemplos e trabalhos realizados</h4>
        <div class="modal-examples">
          ${rawExamples
            .map((ex) => {
              if (typeof ex === 'string') {
                return `<div class="modal-example-row"><div><div class="modal-example-name">${escapeHTML(ex)}</div></div></div>`;
              }
              const safeHref = ex.url ? sanitizePublicHref(ex.url) : '';
              const linkHTML = safeHref
                ? `<a class="modal-example-link" href="${escapeHTML(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHTML(ex.cta || 'Abrir')} ${externalIcon}</a>`
                : '';
              return `
                <div class="modal-example-row">
                  <div>
                    <div class="modal-example-name">${escapeHTML(ex.name || '')}</div>
                    ${ex.meta ? `<div class="modal-example-meta">${escapeHTML(ex.meta)}</div>` : ''}
                  </div>
                  ${linkHTML}
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  const plans = Array.isArray(item.plans) ? item.plans : (Array.isArray(item.valores) ? item.valores : []);
  const plansHTML = plans.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.7rem;">Planos de pagamento (${plans.length})</h4>
        <div class="modal-plans-grid">
          ${plans
            .map((plan) => {
              const info = formatPlanPricePair(plan, 'monthly');
              return `
                <div class="modal-plan-card${plan.featured || plan.destaque ? ' is-featured' : ''}">
                  ${plan.tag ? `<span class="modal-plan-tag">${escapeHTML(plan.tag)}</span>` : ''}
                  <span class="modal-plan-name">${escapeHTML(plan.name || plan.nome || '')}</span>
                  <span class="modal-plan-price">${escapeHTML(info.amountText)}</span>
                  ${info.periodLabel ? `<span class="modal-plan-period">${escapeHTML(info.periodLabel)}</span>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `
    : '';

  const gallery = Array.isArray(item.gallery) ? item.gallery : (Array.isArray(item.galeria) ? item.galeria : []);
  const galleryHTML = gallery.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.7rem;">Exemplos visuais</h4>
        <div class="modal-photo-grid">
          ${gallery
            .map(
              (photo) => `
                <figure class="modal-photo-item">
                  <div class="media-frame" style="aspect-ratio:4/3;">
                    <img src="${escapeHTML(photo.src)}" alt="${escapeHTML(photo.caption || '')}" style="filter:none;" loading="lazy" />
                  </div>
                  <figcaption>${escapeHTML(photo.caption || '')}</figcaption>
                </figure>
              `
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  const deliverables = Array.isArray(item.deliverables) ? item.deliverables : (Array.isArray(item.entregaveis) ? item.entregaveis : []);
  const deliverablesHTML = deliverables
    .map((line) => `<li>${ICONS.check}<span>${escapeHTML(line)}</span></li>`)
    .join('');

  const planHref = `/planos#${encodeURIComponent(service.planGroup || service.slug)}/${encodeURIComponent(item.slug || item.id)}`;

  openModal(
    {
      kicker: `${service.category || service.categoria} · ${item.priceLabel || item.preco_label || 'Sob consulta'}`,
      title: item.title || item.titulo,
      bodyHTML: `
        ${
          item.image || item.foto_url
            ? `<div class="media-frame" style="aspect-ratio:16/9;">
                 <img src="${escapeHTML(item.image || item.foto_url)}" alt="${escapeHTML(item.imageAlt || item.foto_alt || item.title || item.titulo)}" style="filter:none;" />
               </div>`
            : ''
        }
        <p>${escapeHTML(item.fullDesc || item.descricao_completa || item.shortDesc || item.resumo_curto)}</p>
        ${plansHTML}
        ${examplesHTML}
        ${galleryHTML}
        ${
          deliverablesHTML
            ? `<div>
                 <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">O que está incluído</h4>
                 <ul class="modal-list">${deliverablesHTML}</ul>
               </div>`
            : ''
        }
        <div class="modal-footer">
          <a class="btn btn-outline-light" href="${planHref}">Comparar planos</a>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(`${service.category || service.categoria} — ${item.title || item.titulo}`)}">
            Falar connosco ${ICONS.arrowRight}
          </a>
        </div>
      `,
    },
    trigger
  );
}

function openProjectModal(projectId, trigger) {
  const project = liveProjects.find((p) => p.id === projectId);
  if (!project) return;

  const outcomesHTML = (Array.isArray(project.outcomes) ? project.outcomes : [])
    .map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`)
    .join('');

  const safeImg = project.image ? sanitizePublicHref(project.image) : '';
  const mediaHTML = safeImg
    ? `<div class="media-frame" style="aspect-ratio:16/9;">
         <img src="${escapeHTML(safeImg)}" alt="${escapeHTML(project.imageAlt || project.title)}" style="filter:none;" />
       </div>`
    : '';

  const safeLink = project.url ? sanitizePublicHref(project.url) : '';
  const linkBtnHTML = safeLink && !safeLink.startsWith('mailto:') && !safeLink.startsWith('tel:')
    ? `<a class="btn btn-outline-light" href="${escapeHTML(safeLink)}" target="_blank" rel="noopener noreferrer">${escapeHTML(project.urlLabel || 'Abrir projeto')}</a>`
    : `<button type="button" class="btn btn-outline-light" data-modal-close>Fechar</button>`;

  openModal(
    {
      kicker: `${project.category}${project.status ? ` · ${project.status}` : ''} · ${project.year} · ${project.client}`,
      title: project.title,
      bodyHTML: `
        ${mediaHTML}
        <p style="font-family:var(--font-display);font-size:1.35rem;font-weight:600;color:var(--color-accent);">${escapeHTML(
          project.metric
        )}</p>
        ${project.summary ? `<p>${escapeHTML(project.summary)}</p>` : ''}
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.35rem;">O desafio</h4>
          <p>${escapeHTML(project.challenge)}</p>
        </div>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.35rem;">A solução GSTech</h4>
          <p>${escapeHTML(project.solution)}</p>
        </div>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">Impacto e funcionalidades</h4>
          <ul class="modal-list">${outcomesHTML}</ul>
        </div>
        <div class="modal-footer">
          ${linkBtnHTML}
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(project.metric)}">
            Saber mais ${ICONS.arrowRight}
          </a>
        </div>
      `,
    },
    trigger
  );
}

function openArticleModal(articleId, trigger) {
  const article = ARTICLES.find((a) => a.id === articleId);
  if (!article) return;

  const paragraphsHTML = article.content.map((p) => `<p>${escapeHTML(p)}</p>`).join('');

  openModal(
    {
      kicker: `${article.category} · ${article.date} · ${article.readTime}`,
      title: article.title,
      bodyHTML: `
        ${paragraphsHTML}
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-light" data-modal-close>Fechar</button>
          <a class="btn btn-accent" href="/contato">Falar com um consultor ${ICONS.arrowRight}</a>
        </div>
      `,
    },
    trigger
  );
}

// Slider de fundo do Hero (2 fotos deslizando suavemente a cada 5s)
function initHeroSlider() {
  const slider = document.getElementById('hero-bg-slider');
  if (!slider) return;

  const slides = Array.from(slider.querySelectorAll('.hero-bg-slide'));
  if (slides.length < 2) return;

  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  let current = 0;
  let timer = null;

  const advance = () => {
    if (document.hidden) return;
    const prevIdx = current;
    const nextIdx = (current + 1) % slides.length;
    const prevSlide = slides[prevIdx];
    const nextSlide = slides[nextIdx];

    // Reposiciona o próximo slide à direita sem transição antes de deslizar
    nextSlide.style.transition = 'none';
    nextSlide.classList.remove('is-leaving', 'is-active');
    void nextSlide.offsetWidth;
    nextSlide.style.transition = '';

    prevSlide.classList.remove('is-active');
    prevSlide.classList.add('is-leaving');
    nextSlide.classList.add('is-active');

    window.setTimeout(() => {
      prevSlide.classList.remove('is-leaving');
    }, 1250);

    current = nextIdx;
  };

  const start = () => {
    if (timer) window.clearInterval(timer);
    timer = window.setInterval(advance, 5000);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer) {
      window.clearInterval(timer);
      timer = null;
    } else if (!document.hidden) {
      start();
    }
  });

  start();
}

// Renderizadores de secções
function renderProofStrip(overrideStats) {
  const el = document.getElementById('proof-strip');
  if (!el) return;
  const stats = Array.isArray(overrideStats) && overrideStats.length ? overrideStats : PROOF_STATS;

  el.innerHTML = stats.map((item) => {
    const raw = String(item.value || '');
    const match = raw.match(/^(\D*)(\d+)(.*)$/);
    const attrs = match
      ? `data-count-prefix="${escapeHTML(match[1])}" data-count-target="${escapeHTML(match[2])}" data-count-suffix="${escapeHTML(match[3])}"`
      : '';
    return `
      <div class="proof-stat">
        <span class="proof-value" aria-label="${escapeHTML(raw)}" ${attrs}>${escapeHTML(raw)}</span>
        <span class="proof-label">${escapeHTML(item.label)}</span>
      </div>
    `;
  }).join('');

  const counters = Array.from(el.querySelectorAll('.proof-value[data-count-target]'));
  if (!counters.length) return;

  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  let hasAnimated = false;

  const runCountUp = () => {
    if (hasAnimated) return;
    hasAnimated = true;

    const duration = 1600;
    counters.forEach((node, idx) => {
      const target = Number(node.dataset.countTarget);
      const prefix = node.dataset.countPrefix || '';
      const suffix = node.dataset.countSuffix || '';
      const delay = idx * 90;

      node.textContent = `${prefix}0${suffix}`;

      const startAt = performance.now() + delay;
      const tick = (now) => {
        if (now < startAt) {
          window.requestAnimationFrame(tick);
          return;
        }
        const progress = Math.min((now - startAt) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        const current = Math.round(target * eased);
        node.textContent = `${prefix}${current}${suffix}`;
        if (progress < 1) {
          window.requestAnimationFrame(tick);
        } else {
          node.textContent = `${prefix}${target}${suffix}`;
        }
      };

      window.requestAnimationFrame(tick);
    });
  };

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          runCountUp();
        }
      },
      { threshold: 0.25 }
    );
    observer.observe(el);
  } else {
    runCountUp();
  }
}

function renderServicesBento(status = 'ready') {
  const el = document.getElementById('services-bento');
  if (!el) return;

  if (status === 'loading' && liveServicosTree.length === 0) {
    el.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">A carregar serviços...</div>`;
    return;
  }

  if (liveServicosTree.length === 0) {
    el.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum serviço publicado no momento.</div>`;
    return;
  }

  el.innerHTML = liveServicosTree.map((service) => {
    const frontImg = service.image || '';
    const hoverImg = service.hoverImage || '';
    const hasMedia = Boolean(frontImg);
    const canFlip = hasMedia && Boolean(hoverImg) && hoverImg !== frontImg;
    const title = service.title || service.titulo || '';

    const classes = [
      'bento-card',
      service.featuredWide || service.destaque_largo ? 'bento-card-wide' : '',
      !hasMedia ? 'bento-card-no-media' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return `
      <article class="${classes}" data-service-id="${escapeHTML(String(service.id))}" role="button" tabindex="0" aria-label="Ver detalhes de ${escapeHTML(title)}">
        ${
          hasMedia
            ? canFlip
              ? `<div class="media-frame bento-media bento-media-flip">
                   <div class="bento-flip-inner">
                     <div class="bento-flip-face bento-flip-front">
                       <img src="${escapeHTML(frontImg)}" alt="${escapeHTML(service.imageAlt || title)}" data-fallback="${escapeHTML(title)}" loading="lazy" />
                     </div>
                     <div class="bento-flip-face bento-flip-back" aria-hidden="true">
                       <img src="${escapeHTML(hoverImg)}" alt="${escapeHTML(service.hoverImageAlt || title)}" data-fallback="${escapeHTML(title)}" loading="lazy" />
                     </div>
                   </div>
                 </div>`
              : `<div class="media-frame bento-media">
                   <img src="${escapeHTML(frontImg)}" alt="${escapeHTML(service.imageAlt || title)}" data-fallback="${escapeHTML(title)}" loading="lazy" />
                 </div>`
            : ''
        }
        <div class="bento-body">
          <div class="meta-line">
            <span class="bento-index">${escapeHTML(service.number || service.numero || '')}.</span>
            <span>${escapeHTML(service.category || service.categoria || '')}</span>
          </div>
          <h3>${escapeHTML(title)}</h3>
          <p>${escapeHTML(service.shortDesc || service.resumo_curto || '')}</p>
          <div class="bento-foot">
            <span class="btn-link">Ver detalhes ${ICONS.arrowRight}</span>
          </div>
        </div>
      </article>
    `;
  }).join('');

  bindImageFallbacks(el);
  bindInteractiveCards(el, 'serviceId', openServiceModal);
}

function renderServicesCatalog(status = 'ready') {
  const listEl = document.getElementById('services-catalog');
  const filterEl = document.getElementById('services-filter');
  const overviewEl = document.getElementById('service-overview');
  if (!listEl) return;

  if (status === 'loading' && liveServicosTree.length === 0) {
    if (overviewEl) overviewEl.innerHTML = '';
    listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">A carregar os serviços...</div>`;
    return;
  }

  if (liveServicosTree.length === 0) {
    if (overviewEl) overviewEl.innerHTML = '';
    listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Nenhum serviço publicado no momento.</div>`;
    return;
  }

  const rawHash = window.location.hash.replace(/^#/, '').trim();
  const initialSvc = liveServicosTree.find((s) => s.planGroup === rawHash || s.slug === rawHash || String(s.id) === rawHash) || liveServicosTree[0];
  let currentId = String(initialSvc.id);

  const labels = liveServicosTree.map((s) => s.category || s.categoria || s.title || s.titulo);
  const labelToId = new Map(liveServicosTree.map((s) => [s.category || s.categoria || s.title || s.titulo, String(s.id)]));

  const draw = () => {
    const activeService = liveServicosTree.find((s) => String(s.id) === currentId) || liveServicosTree[0];
    const subs = Array.isArray(activeService.subservices) ? activeService.subservices : (Array.isArray(activeService.subservicos) ? activeService.subservicos : []);
    const deliverables = Array.isArray(activeService.deliverables) ? activeService.deliverables : (Array.isArray(activeService.entregaveis) ? activeService.entregaveis : []);

    if (overviewEl) {
      overviewEl.innerHTML = `
        <div class="service-overview-bar">
          <div>
            <p class="kicker" style="margin-bottom:0.2rem;">${escapeHTML(activeService.number || activeService.numero || '')}. ${escapeHTML(activeService.category || activeService.categoria || '')}</p>
            <h2>${escapeHTML(activeService.title || activeService.titulo || '')}</h2>
            <p>${escapeHTML(activeService.fullDesc || activeService.descricao_completa || activeService.shortDesc || activeService.resumo_curto || '')}</p>
          </div>
          ${
            deliverables.length
              ? `<ul class="service-overview-list">
                   ${deliverables.slice(0, 6).map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`).join('')}
                 </ul>`
              : ''
          }
        </div>
      `;
    }

    if (subs.length === 0) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Sem subserviços publicados nesta área.</div>`;
      return;
    }

    listEl.innerHTML = subs
      .map((item) => {
        const planCount = Array.isArray(item.plans) ? item.plans.length : (Array.isArray(item.valores) ? item.valores.length : 0);
        const planHref = `/planos#${encodeURIComponent(activeService.planGroup || activeService.slug)}/${encodeURIComponent(item.slug || item.id)}`;
        const img = item.image || item.foto_url || '';
        const title = item.title || item.titulo || '';
        return `
          <article class="catalog-card" data-catalog-id="${escapeHTML(String(item.id))}" role="button" tabindex="0" aria-label="Ver detalhes e planos de ${escapeHTML(title)}">
            ${
              img
                ? `<div class="media-frame catalog-media">
                     <img src="${escapeHTML(img)}" alt="${escapeHTML(item.imageAlt || item.foto_alt || title)}" data-fallback="${escapeHTML(title)}" loading="lazy" />
                   </div>`
                : ''
            }
            <div class="catalog-body">
              <div class="meta-line">
                <span class="bento-index">${escapeHTML(item.number || item.numero || '')}.</span>
                <span>${escapeHTML(activeService.category || activeService.categoria || '')}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${planCount} ${planCount === 1 ? 'plano' : 'planos'}</span>
              </div>
              <h3>${escapeHTML(title)}</h3>
              <p>${escapeHTML(item.shortDesc || item.resumo_curto || '')}</p>
              <div class="catalog-foot">
                <span class="btn-link">Ver detalhes ${ICONS.arrowRight}</span>
                <a class="catalog-price-link" href="${planHref}">Ver planos</a>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    bindImageFallbacks(listEl);
    bindInteractiveCards(listEl, 'catalogId', openCatalogItemModal);
    listEl.querySelectorAll('.catalog-price-link').forEach((link) => {
      link.addEventListener('click', (e) => e.stopPropagation());
    });
  };

  if (filterEl) {
    renderFilterTabs(filterEl, labels, initialSvc.category || initialSvc.categoria || initialSvc.title, (nextLabel) => {
      const nextId = labelToId.get(nextLabel);
      if (nextId) {
        currentId = nextId;
        draw();
      }
    });
  }
  draw();
}

function renderProjects(limit = 0, status = 'ready') {
  const listEl = document.getElementById('projects-grid');
  const filterEl = document.getElementById('projects-filter');
  if (!listEl) return;

  if (status === 'loading') {
    listEl.innerHTML = `<div class="empty-state">A carregar os projetos...</div>`;
    return;
  }

  if (status === 'error') {
    listEl.innerHTML = `<div class="empty-state">Não foi possível carregar os projetos neste momento.</div>`;
    return;
  }

  const statuses = ['Todos', 'Publicado', 'Em curso'];
  let current = 'Todos';

  const draw = () => {
    let items = current === 'Todos' ? liveProjects : liveProjects.filter((p) => p.status === current);
    if (limit > 0) items = items.slice(0, limit);

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Nenhum projeto publicado para este filtro.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (project) => `
          <article class="case-card${project.image ? ' case-card-has-media' : ''}" data-project-id="${escapeHTML(project.id)}" role="button" tabindex="0" aria-label="Ver detalhes do projeto ${escapeHTML(project.metric)}">
            ${
              project.image
                ? `<div class="media-frame case-media">
                     <img src="${escapeHTML(project.image)}" alt="${escapeHTML(project.imageAlt || project.title)}" data-fallback="${escapeHTML(project.metric)}" loading="lazy" />
                   </div>`
                : ''
            }
            <div class="case-card-body">
              <div class="meta-line">
                <span>${escapeHTML(project.category)}</span>
                ${project.status ? `<span class="meta-sep" aria-hidden="true">·</span><span>${escapeHTML(project.status)}</span>` : ''}
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(project.year)}</span>
              </div>
              <div class="case-metric">${escapeHTML(project.metric)}</div>
              <h3>${escapeHTML(project.title)}</h3>
              <div class="case-card-footer">
                <span style="font-size:var(--text-xs);color:var(--color-light-muted);">${escapeHTML(project.client)}</span>
                <span class="btn-link">Detalhes ${ICONS.arrowRight}</span>
              </div>
            </div>
          </article>
        `
      )
      .join('');

    bindImageFallbacks(listEl);
    bindInteractiveCards(listEl, 'projectId', openProjectModal);
  };

  if (filterEl) {
    renderFilterTabs(filterEl, statuses, current, (next) => {
      current = next;
      draw();
    });
  }
  draw();
}

async function syncAndRenderProjects(mode = 'grid', limit = 0) {
  if (mode === 'grid') {
    renderProjects(limit, 'loading');
  }
  try {
    const res = await fetch('/api/public/projetos', { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      if (mode === 'grid') renderProjects(limit, 'error');
      return;
    }
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.projetos)) {
      liveProjects = data.projetos;
      if (mode === 'showcase') {
        renderProjectsShowcase(limit);
      } else {
        renderProjects(limit, 'ready');
      }
      return;
    }
    if (mode === 'grid') renderProjects(limit, 'error');
  } catch {
    if (mode === 'grid') renderProjects(limit, 'error');
  }
}

function renderProjectsShowcase(limit = 3) {
  const el = document.getElementById('projects-showcase');
  if (!el) return;

  const items = limit > 0 ? liveProjects.slice(0, limit) : liveProjects;
  if (!items.length) return;

  const prevIcon = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
  const nextIcon = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

  let active = 0;
  let touchStartX = 0;
  let touchStartY = 0;

  const getOffset = (idx, activeIdx, count) => {
    let diff = idx - activeIdx;
    if (diff > count / 2) diff -= count;
    if (diff < -count / 2) diff += count;
    return diff;
  };

  el.innerHTML = `
    <div class="cf-carousel">
      <button type="button" class="cf-arrow cf-arrow-prev" data-cf-prev aria-label="Projeto anterior">${prevIcon}</button>

      <div class="cf-stage" role="list">
        ${items
          .map((project, idx) => {
            const offset = getOffset(idx, 0, items.length);
            return `
              <article
                class="cf-card"
                role="listitem"
                data-cf-idx="${idx}"
                data-offset="${offset}"
                tabindex="${offset === 0 ? '0' : '-1'}"
                aria-label="${escapeHTML(project.metric)} — ${escapeHTML(project.title)}"
                aria-current="${offset === 0 ? 'true' : 'false'}"
              >
                <img
                  class="cf-img"
                  src="${escapeHTML(project.image || '/images/service-software.jpg')}"
                  alt="${escapeHTML(project.imageAlt || project.title)}"
                  data-fallback="${escapeHTML(project.metric)}"
                  loading="${offset === 0 ? 'eager' : 'lazy'}"
                />
                <div class="cf-scrim" aria-hidden="true"></div>
                <div class="cf-overlay">
                  <div class="cf-copy">
                    <h3 class="cf-title">${escapeHTML(project.metric)}</h3>
                    <p class="cf-subtitle">${escapeHTML(project.title)}</p>
                  </div>
                  <span class="cf-details-cta">Detalhes ${ICONS.arrowRight}</span>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>

      <button type="button" class="cf-arrow cf-arrow-next" data-cf-next aria-label="Próximo projeto">${nextIcon}</button>
    </div>

    <div class="cf-dots" role="tablist" aria-label="Selecionar projeto">
      ${items
        .map(
          (project, idx) => `
            <button
              type="button"
              class="cf-dot${idx === 0 ? ' is-active' : ''}"
              role="tab"
              data-cf-dot="${idx}"
              aria-label="Ir para ${escapeHTML(project.metric)}"
              aria-selected="${idx === 0 ? 'true' : 'false'}"
            ></button>
          `
        )
        .join('')}
    </div>
  `;

  bindImageFallbacks(el);

  const cards = Array.from(el.querySelectorAll('.cf-card'));
  const dots = Array.from(el.querySelectorAll('.cf-dot'));
  const prevBtn = el.querySelector('[data-cf-prev]');
  const nextBtn = el.querySelector('[data-cf-next]');
  const stage = el.querySelector('.cf-stage');

  let isHovered = false;
  let isTouching = false;
  let isFocused = false;
  let autoplayTimer = null;

  const stopAutoplay = () => {
    if (autoplayTimer) {
      window.clearInterval(autoplayTimer);
      autoplayTimer = null;
    }
  };

  const isModalOpen = () =>
    Boolean(document.querySelector('.modal-backdrop.is-open, .modal.is-open, dialog[open]'));

  const startAutoplay = () => {
    stopAutoplay();
    if (items.length < 2) return;
    autoplayTimer = window.setInterval(() => {
      if (isHovered || isTouching || isFocused || document.hidden || isModalOpen()) return;
      goTo(active + 1, false);
    }, 3000);
  };

  const goTo = (nextIdx, resetTimer = true) => {
    const count = items.length;
    active = ((nextIdx % count) + count) % count;

    cards.forEach((card, i) => {
      const offset = getOffset(i, active, count);
      const isCenter = offset === 0;
      const clamped = Math.abs(offset) > 2 ? 'hidden' : String(offset);
      card.setAttribute('data-offset', clamped);
      card.setAttribute('aria-current', String(isCenter));
      card.setAttribute('tabindex', isCenter ? '0' : '-1');
    });

    dots.forEach((dot, i) => {
      const isCurrent = i === active;
      dot.classList.toggle('is-active', isCurrent);
      dot.setAttribute('aria-selected', String(isCurrent));
    });

    if (resetTimer) startAutoplay();
  };

  cards.forEach((card, idx) => {
    const activate = () => {
      if (idx === active) {
        openProjectModal(items[idx].id, card);
      } else {
        goTo(idx);
      }
    };
    card.addEventListener('click', activate);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });

  dots.forEach((dot) => {
    dot.addEventListener('click', () => goTo(Number(dot.dataset.cfDot)));
  });

  if (prevBtn) prevBtn.addEventListener('click', () => goTo(active - 1));
  if (nextBtn) nextBtn.addEventListener('click', () => goTo(active + 1));

  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'touch') isHovered = true;
  });
  el.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'touch') {
      isHovered = false;
      startAutoplay();
    }
  });

  el.addEventListener('focusin', () => {
    isFocused = true;
  });
  el.addEventListener('focusout', (e) => {
    if (!el.contains(e.relatedTarget)) {
      isFocused = false;
      startAutoplay();
    }
  });

  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(active + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(active - 1);
    }
  });

  if (stage) {
    stage.addEventListener(
      'touchstart',
      (e) => {
        isTouching = true;
        if (e.touches.length !== 1) return;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      },
      { passive: true }
    );
    const endTouch = (e) => {
      isTouching = false;
      if (e && e.changedTouches && e.changedTouches.length) {
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          goTo(dx < 0 ? active + 1 : active - 1);
          return;
        }
      }
      startAutoplay();
    };
    stage.addEventListener('touchend', endTouch, { passive: true });
    stage.addEventListener('touchcancel', () => {
      isTouching = false;
      startAutoplay();
    }, { passive: true });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopAutoplay();
    else startAutoplay();
  });

  startAutoplay();
}

function renderProcess() {
  const el = document.getElementById('process-list');
  if (!el) return;
  el.innerHTML = PROCESS_STEPS.map(
    (step) => `
      <div class="process-step">
        <span class="process-num">${escapeHTML(step.num)}.</span>
        <h3>${escapeHTML(step.title)}</h3>
        <p>${escapeHTML(step.desc)}</p>
      </div>
    `
  ).join('');
}

let testimonialsCleanup = null;

function mapDbTestimonial(row) {
  if (!row) return null;
  const name = row.autor_nome || row.name || 'Cliente';
  const role = row.role_label || [row.autor_cargo, row.empresa].filter(Boolean).join(' · ') || row.role || '';
  const location = row.localizacao || row.location || 'Bissau, Guiné-Bissau';
  const quote = row.texto || row.quote || '';
  const avatar = sanitizePublicHref(row.foto_url || row.avatar || '');
  const initials = row.initials || name
    .replace(/^(Dr\.|Dra\.|Eng\.|Sr\.|Sra\.)\s*/i, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => (p[0] ? p[0].toUpperCase() : ''))
    .join('') || 'GS';
  return { name, role, location, quote, avatar, initials, avaliacao: Number(row.avaliacao || 5) };
}

function renderTestimonials(overrideItems) {
  const el = document.getElementById('testimonials-grid');
  if (!el) return;

  if (typeof testimonialsCleanup === 'function') {
    testimonialsCleanup();
    testimonialsCleanup = null;
  }

  const items = Array.isArray(overrideItems) && overrideItems.length
    ? overrideItems.map(mapDbTestimonial).filter(Boolean)
    : TESTIMONIALS;

  const quoteIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.6 6.2C6.4 7.7 4.4 10.6 4.4 14.2c0 2.5 1.5 4.2 3.8 4.2 2.1 0 3.6-1.5 3.6-3.5 0-1.9-1.3-3.3-3.1-3.4.3-1.6 1.2-2.9 2.7-3.8l-1.8-1.5zm9.2 0c-3.2 1.5-5.2 4.4-5.2 8 0 2.5 1.5 4.2 3.8 4.2 2.1 0 3.6-1.5 3.6-3.5 0-1.9-1.3-3.3-3.1-3.4.3-1.6 1.2-2.9 2.7-3.8l-1.8-1.5z"/></svg>';
  const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

  el.innerHTML = `
    <div class="testimonials-heads" role="list">
      ${items.map(
        (item, idx) => `
          <div class="testimonial-slot" role="listitem">
            <button
              type="button"
              class="testimonial-person"
              data-testimonial-idx="${idx}"
              aria-expanded="false"
              aria-controls="testimonial-stage-panel"
            >
              <span class="testimonial-head">
                <span class="testimonial-head-inner">
                  ${
                    item.avatar
                      ? `<img
                          src="${escapeHTML(item.avatar)}"
                          alt="${escapeHTML(item.avatarAlt || item.name)}"
                          style="object-position:${escapeHTML(item.avatarPos || '50% 25%')};transform:scale(${escapeHTML(item.avatarScale || '1')});transform-origin:${escapeHTML(item.avatarOrigin || '50% 50%')};"
                          data-fallback="${escapeHTML(item.initials || item.name)}"
                          loading="lazy"
                        />`
                      : `<div class="media-fallback">${escapeHTML(item.initials || 'GS')}</div>`
                  }
                </span>
                <span class="testimonial-head-badge" aria-hidden="true">${quoteIcon}</span>
              </span>
              <span class="testimonial-person-name">${escapeHTML(item.name)}</span>
              <span class="testimonial-person-role">${escapeHTML(item.role)}</span>
              <span class="testimonial-person-city">${escapeHTML(item.location || 'Bissau, Guiné-Bissau')}</span>
            </button>
            <div class="testimonial-mobile-quote" data-mobile-quote="${idx}" aria-hidden="true">
              <div class="testimonial-mobile-bubble">
                <p>"${escapeHTML(item.quote)}"</p>
              </div>
            </div>
          </div>
        `
      ).join('')}
    </div>

    <div class="testimonial-stage" id="testimonial-stage-panel" aria-live="polite">
      <p class="testimonial-stage-hint">Passe o cursor ou toque numa pessoa para ler as suas palavras.</p>
      <div class="testimonial-bubble" role="region" aria-label="Testemunho selecionado">
        <span class="testimonial-bubble-arrow" aria-hidden="true"></span>
        <button type="button" class="testimonial-bubble-close" aria-label="Fechar testemunho">${closeIcon}</button>
        <blockquote class="testimonial-bubble-quote"></blockquote>
        <div class="testimonial-bubble-meta"></div>
      </div>
    </div>
  `;

  bindImageFallbacks(el);

  const headsWrap = el.querySelector('.testimonials-heads');
  const buttons = Array.from(el.querySelectorAll('.testimonial-person'));
  const mobileQuotes = Array.from(el.querySelectorAll('[data-mobile-quote]'));
  const stage = el.querySelector('.testimonial-stage');
  const bubbleQuote = el.querySelector('.testimonial-bubble-quote');
  const bubbleMeta = el.querySelector('.testimonial-bubble-meta');
  const closeBtn = el.querySelector('.testimonial-bubble-close');

  let pinnedIndex = null;
  let activeIndex = null;

  const syncArrow = (idx) => {
    if (!stage || idx === null) return;
    const btn = buttons[idx];
    const stageRect = stage.getBoundingClientRect();
    const headEl = btn?.querySelector('.testimonial-head');
    if (headEl && stageRect.width > 0) {
      const headRect = headEl.getBoundingClientRect();
      const centerX = headRect.left + headRect.width / 2 - stageRect.left;
      stage.style.setProperty('--arrow-x', `${Math.round(centerX)}px`);
    } else {
      const pct = items.length > 0 ? ((idx + 0.5) / items.length) * 100 : 50;
      stage.style.setProperty('--arrow-x', `${pct.toFixed(2)}%`);
    }
  };

  const renderState = (idx) => {
    activeIndex = idx;
    const hasActive = idx !== null && items[idx];

    el.classList.toggle('has-active', Boolean(hasActive));
    el.classList.toggle('is-pinned', pinnedIndex !== null);

    buttons.forEach((btn, i) => {
      const isActive = i === idx;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-expanded', String(isActive));
    });

    mobileQuotes.forEach((panel, i) => {
      const isOpen = i === idx;
      panel.classList.toggle('is-open', isOpen);
      panel.setAttribute('aria-hidden', String(!isOpen));
    });

    if (hasActive && bubbleQuote && bubbleMeta) {
      const item = items[idx];
      bubbleQuote.textContent = `"${item.quote}"`;
      bubbleMeta.innerHTML = `<strong>${escapeHTML(item.name)}</strong><span> · ${escapeHTML(item.role)} · ${escapeHTML(item.location || 'Bissau')}</span>`;
      syncArrow(idx);
    }
  };

  buttons.forEach((btn, idx) => {
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      if (pinnedIndex === null) renderState(idx);
    });

    btn.addEventListener('focus', () => {
      if (pinnedIndex === null) renderState(idx);
    });

    btn.addEventListener('click', () => {
      if (pinnedIndex === idx) {
        pinnedIndex = null;
        renderState(null);
      } else {
        pinnedIndex = idx;
        renderState(idx);
      }
    });
  });

  if (headsWrap) {
    headsWrap.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      if (pinnedIndex === null) renderState(null);
    });
  }

  el.addEventListener('focusout', (e) => {
    if (pinnedIndex !== null) return;
    if (!el.contains(e.relatedTarget)) {
      renderState(null);
    }
  });

  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      pinnedIndex = null;
      renderState(null);
    });
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape' && (pinnedIndex !== null || activeIndex !== null)) {
      pinnedIndex = null;
      renderState(null);
    }
  };

  const onDocClick = (e) => {
    if (pinnedIndex !== null && !el.contains(e.target)) {
      pinnedIndex = null;
      renderState(null);
    }
  };

  const onResize = () => {
    if (activeIndex !== null) {
      syncArrow(activeIndex);
    }
  };

  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('click', onDocClick);
  window.addEventListener('resize', onResize);

  testimonialsCleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('click', onDocClick);
    window.removeEventListener('resize', onResize);
  };
}

function renderTeam(members = [], status = 'ready') {
  const el = document.getElementById('team-grid');
  if (!el) return;

  if (status === 'loading') {
    el.innerHTML = `<div class="team-empty">A carregar a equipa...</div>`;
    return;
  }

  if (status === 'error') {
    el.innerHTML = `<div class="team-empty">Não foi possível carregar os membros da equipa neste momento.</div>`;
    return;
  }

  if (!Array.isArray(members) || members.length === 0) {
    el.innerHTML = `<div class="team-empty">Nenhum membro da equipa publicado neste momento.</div>`;
    return;
  }

  el.innerHTML = members
    .map((member) => {
      const safePhoto = member.foto_url ? sanitizePublicHref(member.foto_url) : '';
      const hasPhoto = Boolean(safePhoto && !safePhoto.startsWith('mailto:') && !safePhoto.startsWith('tel:'));
      const initials = escapeHTML(member.initials || 'GS');
      const name = escapeHTML(member.name || 'Membro GSTech');
      const role = escapeHTML(member.role || 'Equipa GSTech');
      const bio = escapeHTML(member.bio || '');

      return `
        <article class="team-card">
          <div class="team-monogram${hasPhoto ? ' has-photo' : ''}"${hasPhoto ? '' : ' aria-hidden="true"'}>
            ${
              hasPhoto
                ? `<img src="${escapeHTML(safePhoto)}" alt="${name}" loading="lazy" data-team-initials="${initials}" />`
                : initials
            }
          </div>
          <h3>${name}</h3>
          <span class="team-role">${role}</span>
          ${bio ? `<p>${bio}</p>` : ''}
        </article>
      `;
    })
    .join('');

  el.querySelectorAll('img[data-team-initials]').forEach((img) => {
    img.addEventListener('error', () => {
      const box = img.closest('.team-monogram');
      if (!box) return;
      box.classList.remove('has-photo');
      box.setAttribute('aria-hidden', 'true');
      box.textContent = img.dataset.teamInitials || 'GS';
    }, { once: true });
  });
}

async function syncAndRenderTeam() {
  const el = document.getElementById('team-grid');
  if (!el) return;
  renderTeam([], 'loading');
  try {
    const res = await fetch('/api/public/equipa', { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      renderTeam([], 'error');
      return;
    }
    const data = await res.json();
    if (data && data.ok && Array.isArray(data.equipa)) {
      renderTeam(data.equipa, 'ready');
      return;
    }
    renderTeam([], 'error');
  } catch {
    renderTeam([], 'error');
  }
}

function renderPricing(status = 'ready') {
  const workspaceEl = document.getElementById('pricing-workspace');
  const gridEl = document.getElementById('pricing-grid');
  const toggleEl = document.getElementById('billing-toggle');
  const selectEl = document.getElementById('plan-service-select');
  const pickerEl = document.getElementById('subservice-picker');
  const detailPanelEl = document.getElementById('pricing-detail-panel');
  const backBtnEl = document.getElementById('subservice-back-btn');
  const spotlightEl = document.getElementById('subservice-spotlight');
  const noteEl = document.getElementById('pricing-service-note');
  if (!gridEl || !workspaceEl) return;

  if (status === 'loading' && liveServicosTree.length === 0) {
    if (pickerEl) pickerEl.innerHTML = `<div class="empty-state">A carregar planos...</div>`;
    return;
  }

  if (liveServicosTree.length === 0) {
    if (pickerEl) pickerEl.innerHTML = `<div class="empty-state">Nenhum plano publicado no momento.</div>`;
    return;
  }

  const getSubs = (svc) => (Array.isArray(svc.subservices) ? svc.subservices : (Array.isArray(svc.subservicos) ? svc.subservicos : []));
  const getPlans = (sub) => (Array.isArray(sub.plans) ? sub.plans : (Array.isArray(sub.valores) ? sub.valores : []));

  const rawHash = window.location.hash.replace(/^#/, '').trim();
  const [hashService, hashSub] = rawHash.split('/');
  const matchedService = liveServicosTree.find(
    (s) => s.planGroup === hashService || s.slug === hashService || String(s.id) === hashService
  );
  let selectedServiceKey = matchedService
    ? (matchedService.planGroup || matchedService.slug || String(matchedService.id))
    : (liveServicosTree[0].planGroup || liveServicosTree[0].slug || String(liveServicosTree[0].id));
  const matchedSub = matchedService && hashSub
    ? getSubs(matchedService).find((sub) => sub.slug === hashSub || String(sub.id) === hashSub)
    : null;
  let selectedSubKey = matchedSub ? (matchedSub.slug || String(matchedSub.id)) : null;
  let cycle = 'monthly';

  const findActiveService = () =>
    liveServicosTree.find(
      (s) => (s.planGroup || s.slug || String(s.id)) === selectedServiceKey
    ) || liveServicosTree[0];

  const syncHash = () => {
    if (window.history && typeof window.history.replaceState === 'function') {
      const nextHash = selectedSubKey
        ? `#${encodeURIComponent(selectedServiceKey)}/${encodeURIComponent(selectedSubKey)}`
        : `#${encodeURIComponent(selectedServiceKey)}`;
      window.history.replaceState(null, '', nextHash);
    }
  };

  if (selectEl) {
    selectEl.innerHTML = liveServicosTree
      .map((service) => {
        const key = service.planGroup || service.slug || String(service.id);
        return `<option value="${escapeHTML(key)}"${key === selectedServiceKey ? ' selected' : ''}>${escapeHTML(service.label || service.category || service.title)}</option>`;
      })
      .join('');

    selectEl.onchange = () => {
      selectedServiceKey = selectEl.value;
      selectedSubKey = null;
      syncHash();
      draw();
    };
  }

  if (backBtnEl) {
    backBtnEl.onclick = () => {
      selectedSubKey = null;
      syncHash();
      draw();
    };
  }

  const draw = (scrollToWorkspace = false) => {
    const activeService = findActiveService();
    const subs = getSubs(activeService);
    const activeSub = selectedSubKey
      ? subs.find((sub) => (sub.slug || String(sub.id)) === selectedSubKey) || null
      : null;
    const isExpanded = Boolean(activeSub);

    workspaceEl.classList.toggle('is-expanded', isExpanded);
    if (backBtnEl) backBtnEl.hidden = !isExpanded;
    if (detailPanelEl) detailPanelEl.hidden = !isExpanded;

    if (pickerEl) {
      const subCount = subs.length;
      const gridColsClass = subCount === 3 ? 'is-grid-3' : 'is-grid-2';
      pickerEl.className = isExpanded
        ? 'subservice-picker is-list'
        : `subservice-picker ${gridColsClass}`;

      pickerEl.innerHTML = subs
        .map((sub) => {
          const subKey = sub.slug || String(sub.id);
          const isActive = activeSub ? (activeSub.slug || String(activeSub.id)) === subKey : false;
          const img = sub.image || sub.foto_url || '';
          const title = sub.title || sub.titulo || '';
          return `
            <button
              type="button"
              class="subservice-card${isActive ? ' is-active' : ''}"
              role="tab"
              aria-selected="${isActive ? 'true' : 'false'}"
              data-sub-key="${escapeHTML(subKey)}"
            >
              <div class="subservice-card-media">
                ${img ? `<img src="${escapeHTML(img)}" alt="${escapeHTML(sub.imageAlt || sub.foto_alt || title)}" loading="lazy" data-fallback="${escapeHTML(title)}" />` : ''}
              </div>
              <div class="subservice-card-body">
                <span class="subservice-card-num">${escapeHTML(sub.number || sub.numero || '')}</span>
                <span class="subservice-card-title">${escapeHTML(title)}</span>
                <span class="subservice-card-desc">${escapeHTML(sub.shortDesc || sub.resumo_curto || '')}</span>
                <span class="subservice-card-cta">Ver planos ${ICONS.arrowRight}</span>
              </div>
            </button>
          `;
        })
        .join('');

      pickerEl.querySelectorAll('[data-sub-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextKey = btn.getAttribute('data-sub-key');
          if (!nextKey) return;
          const wasGrid = selectedSubKey === null;
          selectedSubKey = nextKey;
          syncHash();
          draw(wasGrid);
        });
      });

      bindImageFallbacks(pickerEl);
    }

    if (!activeSub) {
      return;
    }

    const activeServiceLabel = activeService.label || activeService.category || activeService.title;
    const activeSubTitle = activeSub.title || activeSub.titulo || '';
    const plans = getPlans(activeSub);
    const hasRecurring = plans.some((p) => (p.billingType || p.tipo_cobranca) === 'recurring');
    if (toggleEl) {
      const toggleWrap = toggleEl.closest('.pricing-toggle-row') || toggleEl;
      toggleWrap.hidden = !hasRecurring;
    }

    if (spotlightEl) {
      const rawExamples = Array.isArray(activeSub.examples) ? activeSub.examples : (Array.isArray(activeSub.exemplos) ? activeSub.exemplos : []);
      const examplesText = rawExamples
        .map((ex) => (typeof ex === 'string' ? ex : ex?.name || ''))
        .filter(Boolean)
        .join(' · ');
      const subImg = activeSub.image || activeSub.foto_url || '';
      spotlightEl.innerHTML = `
        <div class="subservice-spotlight-media">
          ${subImg ? `<img src="${escapeHTML(subImg)}" alt="${escapeHTML(activeSub.imageAlt || activeSub.foto_alt || activeSubTitle)}" data-fallback="${escapeHTML(activeSubTitle)}" />` : ''}
        </div>
        <div class="subservice-spotlight-copy">
          <p class="subservice-spotlight-kicker">${escapeHTML(activeServiceLabel)} · ${escapeHTML(activeSub.number || activeSub.numero || '')}</p>
          <h2>${escapeHTML(activeSubTitle)}</h2>
          <p>${escapeHTML(activeSub.fullDesc || activeSub.descricao_completa || activeSub.shortDesc || activeSub.resumo_curto || '')}</p>
          ${examplesText ? `<p class="subservice-spotlight-meta"><span>Destaques:</span> ${escapeHTML(examplesText)}</p>` : ''}
          <a class="pricing-note-link" href="/contato?servico=${encodeURIComponent(`${activeServiceLabel} — ${activeSubTitle}`)}">
            Falar connosco ${ICONS.arrowRight}
          </a>
        </div>
      `;
      bindImageFallbacks(spotlightEl);
    }

    const colClass = Math.min(4, Math.max(1, plans.length));
    gridEl.className = `pricing-grid is-cols-${colClass}`;

    if (plans.length === 0) {
      gridEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Os planos para este subserviço estão disponíveis sob consulta.</div>`;
    } else {
      gridEl.innerHTML = plans
        .map((plan) => {
          const info = formatPlanPricePair(plan, cycle);
          const featured = Boolean(plan.featured ?? plan.destaque);
          const btnClass = featured ? 'btn btn-accent btn-block' : 'btn btn-outline-dark btn-block';
          const cycleSuffix = info.isRecurring ? ` (${cycle === 'annual' ? 'Anual' : 'Mensal'})` : '';
          const planName = plan.name || plan.nome || '';
          const queryValue = `${activeServiceLabel} — ${activeSubTitle} — ${planName}${cycleSuffix}`;
          const features = Array.isArray(plan.features) ? plan.features : (Array.isArray(plan.funcionalidades) ? plan.funcionalidades : []);

          return `
            <article class="pricing-card${featured ? ' is-featured' : ''}">
              <div>
                ${plan.tag ? `<span class="pricing-card-tag">${escapeHTML(plan.tag)}</span>` : ''}
                <h3>${escapeHTML(planName)}</h3>
                <p style="font-size:var(--text-sm);margin-top:0.35rem;">${escapeHTML(plan.subtitle || plan.subtitulo || '')}</p>
              </div>
              <div class="pricing-amount-row">
                <span class="pricing-amount${info.isCustom ? ' is-custom' : ''}">${escapeHTML(info.amountText)}</span>
                ${info.periodLabel ? `<span class="pricing-period">${escapeHTML(info.periodLabel)}</span>` : ''}
              </div>
              <hr class="pricing-divider" />
              <ul class="pricing-features">
                ${features.map((f) => `<li>${ICONS.check}<span>${escapeHTML(f)}</span></li>`).join('')}
              </ul>
              <a class="${btnClass}" href="/contato?plano=${encodeURIComponent(queryValue)}">
                ${escapeHTML(plan.ctaLabel || plan.cta_texto || 'Pedir proposta')}
              </a>
            </article>
          `;
        })
        .join('');
    }

    if (noteEl) {
      const noteText = activeService.note || activeService.nota_planos || 'Valores de referência em FCFA.';
      noteEl.innerHTML = `${escapeHTML(noteText)} <a class="pricing-note-link" href="/contato?servico=${encodeURIComponent(`${activeServiceLabel} — ${activeSubTitle}`)}">Falar com a equipa ${ICONS.arrowRight}</a>`;
    }

    if (scrollToWorkspace) {
      const top = workspaceEl.getBoundingClientRect().top + window.scrollY - 110;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  };

  if (toggleEl) {
    renderFilterTabs(
      toggleEl,
      ['Mensal', 'Anual (-15%)'],
      'Mensal',
      (label) => {
        cycle = label.startsWith('Anual') ? 'annual' : 'monthly';
        draw();
      }
    );
  }
  draw();
}

function renderArticles() {
  const listEl = document.getElementById('articles-grid');
  const filterEl = document.getElementById('articles-filter');
  if (!listEl) return;

  const categories = ['Todos', ...new Set(ARTICLES.map((a) => a.category))];
  let current = 'Todos';

  const draw = () => {
    const items = current === 'Todos' ? ARTICLES : ARTICLES.filter((a) => a.category === current);
    listEl.innerHTML = items
      .map(
        (article) => `
          <article class="article-card" data-article-id="${escapeHTML(article.id)}" role="button" tabindex="0">
            <div class="meta-line">
              <span>${escapeHTML(article.category)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${escapeHTML(article.date)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${escapeHTML(article.readTime)}</span>
            </div>
            <h3>${escapeHTML(article.title)}</h3>
            <p>${escapeHTML(article.excerpt)}</p>
            <span class="btn-link">Ler artigo ${ICONS.arrowRight}</span>
          </article>
        `
      )
      .join('');

    bindInteractiveCards(listEl, 'articleId', openArticleModal);
  };

  if (filterEl) {
    renderFilterTabs(filterEl, categories, current, (next) => {
      current = next;
      draw();
    });
  }
  draw();
}

function renderFaqs(searchable = false) {
  const listEl = document.getElementById('faq-list');
  const searchInput = document.getElementById('faq-search');
  if (!listEl) return;

  const draw = (query = '') => {
    const q = query.trim().toLowerCase();
    const items = q
      ? FAQS.filter((f) => f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q))
      : FAQS;

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Nenhuma pergunta encontrada para "<strong>${escapeHTML(query)}</strong>". Fale diretamente connosco em <a class="btn-link" href="/contato">Contato</a>.</div>`;
      return;
    }

    listEl.innerHTML = `<div class="accordion">${items
      .map(
        (item, idx) => `
          <div class="accordion-item">
            <button type="button" class="accordion-trigger" aria-expanded="${idx === 0 ? 'true' : 'false'}" aria-controls="faq-panel-${idx}">
              <span>${escapeHTML(item.q)}</span>
              ${ICONS.plus}
            </button>
            <div class="accordion-panel${idx === 0 ? ' is-open' : ''}" id="faq-panel-${idx}">
              <p>${escapeHTML(item.a)}</p>
            </div>
          </div>
        `
      )
      .join('')}</div>`;

    listEl.querySelectorAll('.accordion-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        const panel = document.getElementById(btn.getAttribute('aria-controls'));
        btn.setAttribute('aria-expanded', String(!expanded));
        if (panel) panel.classList.toggle('is-open', !expanded);
      });
    });
  };

  if (searchable && searchInput) {
    searchInput.addEventListener('input', (e) => draw(e.target.value));
  }
  draw('');
}

function renderContactInfoList(config) {
  const infoEl = document.getElementById('contact-info-list');
  if (!infoEl) return;

  const info = config?.info || {};
  const canais = Array.isArray(config?.canais) ? config.canais.filter((c) => c.ativo !== false) : [];
  const phonePrimary = info.telefone_principal || COMPANY.phonePrimary;
  const phonePrimaryHref = sanitizePublicHref(info.phonePrimaryHref || COMPANY.phonePrimaryHref);
  const phoneSecondary = info.telefone_secundario || COMPANY.phoneSecondary;
  const waCanal = canais.find((c) => String(c.tipo).toLowerCase() === 'whatsapp' && sanitizePublicHref(c.valor));
  const whatsappHref = waCanal
    ? sanitizePublicHref(waCanal.valor)
    : sanitizePublicHref(info.whatsappHref || COMPANY.whatsappHref);
  const email = info.email_comercial || COMPANY.email;
  const emailHref = sanitizePublicHref(info.emailHref || COMPANY.emailHref);
  const location = info.location || [info.cidade, info.pais].filter(Boolean).join(', ') || COMPANY.location;
  const address = info.endereco || COMPANY.address;
  const hours = info.horario || COMPANY.hours;

  const extraCanais = canais
    .filter((c) => {
      const t = String(c.tipo || '').toLowerCase();
      return !['whatsapp', 'email', 'telefone'].includes(t) && sanitizePublicHref(c.valor);
    })
    .map((c) => {
      const href = sanitizePublicHref(c.valor);
      const isExt = /^https?:/i.test(href);
      const rel = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<a class="contact-info-value" href="${escapeHTML(href)}"${rel}>${escapeHTML(c.nome || c.tipo)}</a>`;
    });

  infoEl.innerHTML = `
    <div class="contact-info-item">
      <span class="contact-info-label">Telefone principal</span>
      <a class="contact-info-value mono-num" href="${escapeHTML(phonePrimaryHref)}">${escapeHTML(phonePrimary)}</a>
    </div>
    <div class="contact-info-item">
      <span class="contact-info-label">WhatsApp comercial</span>
      <a class="contact-info-value mono-num" href="${escapeHTML(whatsappHref)}" target="_blank" rel="noopener noreferrer">${escapeHTML(phoneSecondary)}</a>
    </div>
    <div class="contact-info-item">
      <span class="contact-info-label">E-mail</span>
      <a class="contact-info-value" href="${escapeHTML(emailHref)}">${escapeHTML(email)}</a>
    </div>
    <div class="contact-info-item">
      <span class="contact-info-label">Localização</span>
      <span class="contact-info-value">${escapeHTML(location)}</span>
      <span style="font-size:var(--text-xs);color:var(--color-light-muted);">${escapeHTML(address)}</span>
    </div>
    ${
      extraCanais.length
        ? `<div class="contact-info-item">
            <span class="contact-info-label">Redes & outros canais</span>
            <div style="display:flex;flex-wrap:wrap;gap:0.75rem;margin-top:0.2rem;">${extraCanais.join('')}</div>
          </div>`
        : ''
    }
    <div class="contact-info-item" style="border-bottom:0;padding-bottom:0;">
      <span class="contact-info-label">Horário de atendimento</span>
      <span style="font-size:var(--text-sm);color:var(--color-light-secondary);">${escapeHTML(hours)}</span>
    </div>
  `;
}

function initContactPage() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  renderContactInfoList(null);

  // Pré-selecionar serviço ou plano via URL (?servico= / ?plano=) e carregar opções do backend
  const select = form.querySelector('[name="service"]');
  const params = new URLSearchParams(window.location.search);
  const prefill = params.get('servico') || params.get('plano');

  const applyPrefillToSelect = () => {
    if (!select || !prefill) return;
    const match = Array.from(select.options).find(
      (opt) => opt.value.toLowerCase() === prefill.toLowerCase() || opt.textContent.toLowerCase().includes(prefill.toLowerCase())
    );
    if (match) {
      select.value = match.value;
    } else {
      const custom = document.createElement('option');
      custom.value = prefill;
      custom.textContent = prefill;
      select.appendChild(custom);
      select.value = prefill;
    }
  };

  applyPrefillToSelect();
  if (select) {
    fetchPublicServicosTree().then((tree) => {
      if (!Array.isArray(tree) || tree.length === 0) return;
      const currentVal = select.value;
      const options = ['<option value="">Selecione uma opção</option>'];
      for (const svc of tree) {
        const svcTitle = svc.title || svc.titulo || '';
        const svcCat = svc.category || svc.categoria || svcTitle;
        if (svcTitle) {
          options.push(`<option value="${escapeHTML(svcTitle)}">${escapeHTML(svcTitle)}</option>`);
        }
        const subs = Array.isArray(svc.subservices) ? svc.subservices : (Array.isArray(svc.subservicos) ? svc.subservicos : []);
        for (const sub of subs) {
          const subTitle = sub.title || sub.titulo || '';
          if (subTitle) {
            const label = `${svcCat} — ${subTitle}`;
            options.push(`<option value="${escapeHTML(label)}">${escapeHTML(label)}</option>`);
          }
        }
      }
      options.push('<option value="Outro assunto">Outro assunto</option>');
      select.innerHTML = options.join('');
      if (currentVal) {
        const existing = Array.from(select.options).find((o) => o.value === currentVal);
        if (existing) select.value = currentVal;
      }
      applyPrefillToSelect();
    });
  }

  const alertEl = document.getElementById('contact-alert');
  const submitBtn = form.querySelector('button[type="submit"]');

  const clearErrors = () => {
    form.querySelectorAll('.is-invalid').forEach((f) => f.classList.remove('is-invalid'));
    form.querySelectorAll('[data-error-for]').forEach((e) => (e.textContent = ''));
    if (alertEl) {
      alertEl.className = 'form-alert';
      alertEl.textContent = '';
    }
  };

  const applyErrors = (errors = {}) => {
    Object.entries(errors).forEach(([field, message]) => {
      const input = form.querySelector(`[name="${field}"]`);
      const errSlot = form.querySelector(`[data-error-for="${field}"]`);
      if (input) input.classList.add('is-invalid');
      if (errSlot) errSlot.textContent = message;
    });
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();

    const payload = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      phone: form.phone.value.trim(),
      company: form.company.value.trim(),
      service: form.service.value,
      message: form.message.value.trim(),
    };

    submitBtn.disabled = true;
    const originalLabel = submitBtn.textContent;
    submitBtn.textContent = 'A enviar pedido...';

    try {
      const response = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();

      if (!response.ok || !data.ok) {
        applyErrors(data.errors);
        if (alertEl) {
          alertEl.textContent = data.error || 'Não foi possível enviar o pedido. Verifique os campos.';
          alertEl.className = 'form-alert form-alert-error is-visible';
        }
        return;
      }

      submitPublicNotification({
        type: 'contact',
        title: `Nova mensagem de ${payload.name} (${payload.service})`,
        senderName: payload.name,
        senderEmail: payload.email,
        senderPhone: payload.phone,
        company: payload.company,
        service: payload.service,
        message: payload.message,
        reference: data.reference || '',
      }).catch(() => {});

      form.reset();
      if (alertEl) {
        alertEl.textContent = data.message;
        alertEl.className = 'form-alert form-alert-success is-visible';
      }
    } catch {
      if (alertEl) {
        alertEl.textContent = 'Erro de ligação ao servidor. Tente novamente ou use o WhatsApp direto.';
        alertEl.className = 'form-alert form-alert-error is-visible';
      }
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });
}

function renderFilterTabs(container, labels, active, onChange) {
  container.innerHTML = labels
    .map(
      (label) =>
        `<button type="button" class="filter-tab${label === active ? ' is-active' : ''}" data-filter="${escapeHTML(
          label
        )}" aria-pressed="${label === active ? 'true' : 'false'}">${escapeHTML(label)}</button>`
    )
    .join('');

  container.querySelectorAll('.filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.filter-tab').forEach((b) => {
        b.classList.remove('is-active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      onChange(btn.dataset.filter);
    });
  });
}

function bindInteractiveCards(root, dataKey, handler) {
  root.querySelectorAll(`[data-${dataKey.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}]`).forEach((card) => {
    const activate = () => handler(card.dataset[dataKey], card);
    card.addEventListener('click', activate);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });
  });
}

function openGalleryModal(photoId, trigger) {
  const photo = liveGallery.find((p) => p.id === photoId);
  if (!photo) return;

  const dateText = photo.dateLabel || photo.date || '';

  openModal(
    {
      kicker: `${photo.year} · ${dateText} · ${photo.location}${photo.eventType ? ` · ${photo.eventType}` : ''}`,
      title: photo.title,
      bodyHTML: `
        <div class="media-frame" style="aspect-ratio:16/10;">
          <img src="${escapeHTML(photo.image)}" alt="${escapeHTML(photo.alt || photo.title)}" style="filter:none;" />
        </div>
        <p>${escapeHTML(photo.description)}</p>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-light" data-modal-close>Fechar</button>
        </div>
      `,
    },
    trigger
  );
}

function renderGallery() {
  const listEl = document.getElementById('gallery-grid');
  const filterEl = document.getElementById('gallery-filter');
  if (!listEl) return;

  const years = ['Todos', ...[...new Set(liveGallery.map((p) => p.year))].sort((a, b) => b.localeCompare(a))];
  let current = 'Todos';

  const draw = () => {
    const items = current === 'Todos'
      ? liveGallery
      : liveGallery.filter((p) => p.year === current);

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Nenhuma foto publicada para o ano ${escapeHTML(current)}.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (photo) => `
          <article class="gallery-card" data-photo-id="${escapeHTML(photo.id)}" role="button" tabindex="0" aria-label="Ver foto ${escapeHTML(photo.title)}">
            <div class="media-frame gallery-media">
              <img src="${escapeHTML(photo.image)}" alt="${escapeHTML(photo.alt || photo.title)}" data-fallback="${escapeHTML(photo.title)}" loading="lazy" />
            </div>
            <div class="gallery-body">
              <div class="meta-line">
                <span class="mono-num">${escapeHTML(photo.year)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(photo.dateLabel || photo.date || '')}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(photo.location)}</span>
              </div>
              <h3>${escapeHTML(photo.title)}</h3>
              <p>${escapeHTML(photo.description)}</p>
            </div>
          </article>
        `
      )
      .join('');

    bindImageFallbacks(listEl);
    bindInteractiveCards(listEl, 'photoId', openGalleryModal);
  };

  if (filterEl) {
    renderFilterTabs(filterEl, years, current, (next) => {
      current = next;
      draw();
    });
  }
  draw();
}

// Arranque por página (com sincronização ao vivo de Serviços e Galeria)
async function syncAndRenderServices(renderer) {
  renderer('loading');
  await fetchPublicServicosTree();
  renderer('ready');
}

async function syncAndRenderGallery() {
  renderGallery();
  try {
    const res = await fetch('/api/public/memorias', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const data = await res.json();
      if (data && data.ok && Array.isArray(data.memorias) && data.memorias.length > 0) {
        liveGallery = data.memorias;
        renderGallery();
        return;
      }
    }
  } catch {
    // Fallback to existing gallery fetch on transient error
  }
  const remote = await fetchPublishedGallery();
  if (remote && remote.length > 0) {
    liveGallery = remote;
    renderGallery();
  }
}

function buildMetricsStats(metricas) {
  if (!metricas) return null;
  return [
    { value: metricas.projetos_entregues || '120+', label: 'Sistemas e projetos entregues' },
    { value: metricas.indice_retencao || '98%', label: 'Índice de retenção de clientes' },
    { value: metricas.anos_em_ti || '12 anos', label: 'Atuação em TI e consultoria' },
    { value: metricas.clientes_atendidos || '45+', label: 'Empresas e instituições atendidas' },
  ];
}

switch (activePage) {
  case 'home':
    initHeroSlider();
    renderProofStrip();
    syncAndRenderServices(renderServicesBento);
    syncAndRenderProjects('showcase', 0);
    renderProcess();
    renderTestimonials();
    fetchPublicSiteConfig().then((cfg) => {
      if (!cfg) return;
      const liveStats = buildMetricsStats(cfg.metricas);
      if (liveStats) renderProofStrip(liveStats);
      if (Array.isArray(cfg.testemunhas) && cfg.testemunhas.length) {
        renderTestimonials(cfg.testemunhas);
      }
    });
    break;
  case 'sobre':
    renderProofStrip();
    syncAndRenderTeam();
    fetchPublicSiteConfig().then((cfg) => {
      if (!cfg) return;
      const liveStats = buildMetricsStats(cfg.metricas);
      if (liveStats) renderProofStrip(liveStats);
    });
    break;
  case 'servicos':
    syncAndRenderServices(renderServicesCatalog);
    renderProcess();
    break;
  case 'projetos':
    syncAndRenderProjects('grid', 0);
    break;
  case 'planos':
    syncAndRenderServices(renderPricing);
    break;
  case 'galerias':
    syncAndRenderGallery();
    break;
  case 'blog':
    renderArticles();
    break;
  case 'faq':
    renderFaqs(true);
    break;
  case 'contato':
    initContactPage();
    fetchPublicSiteConfig().then((cfg) => {
      if (!cfg) return;
      renderContactInfoList(cfg);
    });
    break;
  default:
    break;
}
