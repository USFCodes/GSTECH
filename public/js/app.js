// Controlador principal GSTech — renderização dinâmica e interatividade por página

import {
  ARTICLES,
  COMPANY,
  FAQS,
  GALLERY_PHOTOS,
  PLANS,
  PROCESS_STEPS,
  PROJECTS,
  PROOF_STATS,
  SERVICE_CATALOG,
  SERVICE_PLANS,
  SERVICE_PRICES,
  SERVICES,
  TEAM,
  TESTIMONIALS,
} from './data.js';
import { mountLayout } from './layout.js';
import { bindImageFallbacks, escapeHTML, formatCFA, ICONS, openModal } from './ui.js';
import {
  fetchPublishedGallery,
  fetchPublishedServices,
  submitPublicNotification,
} from './firebase-client.js';

const activePage = document.body.dataset.page || 'home';
mountLayout(activePage);
bindImageFallbacks(document);

let liveServices = SERVICES;
let liveGallery = GALLERY_PHOTOS;

// Helpers de modais reutilizáveis
function openServiceModal(serviceId, trigger) {
  const service = liveServices.find((s) => s.id === serviceId);
  if (!service) return;

  const deliverablesHTML = (Array.isArray(service.deliverables) ? service.deliverables : [])
    .map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`)
    .join('');

  const metaBits = [
    service.timeline ? `Prazo: ${escapeHTML(service.timeline)}` : '',
    service.priceHint ? `Investimento: ${escapeHTML(service.priceHint)}` : '',
  ].filter(Boolean);

  openModal(
    {
      kicker: `${service.number}. ${service.category}`,
      title: service.title,
      bodyHTML: `
        <p>${escapeHTML(service.fullDesc)}</p>
        ${metaBits.length ? `<p style="font-size:0.86rem;color:var(--color-accent);font-weight:600;">${metaBits.join(' · ')}</p>` : ''}
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">O que está incluído</h4>
          <ul class="modal-list">${deliverablesHTML}</ul>
        </div>
        <div class="modal-footer">
          <a class="btn btn-outline-light" href="/planos#${encodeURIComponent(service.planGroup || 'software')}">Ver preços</a>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(service.title)}">
            Pedir Orçamento ${ICONS.arrowRight}
          </a>
        </div>
      `,
    },
    trigger
  );
}

function openCatalogItemModal(itemId, trigger) {
  const item = SERVICE_CATALOG.find((s) => s.id === itemId);
  if (!item) return;

  const externalIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';

  const examplesHTML = Array.isArray(item.examples) && item.examples.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.7rem;">Exemplos e trabalhos realizados</h4>
        <div class="modal-examples">
          ${item.examples
            .map((ex) => {
              const hasUrl = Boolean(ex.url);
              const linkHTML = hasUrl
                ? `<a class="modal-example-link" href="${escapeHTML(ex.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(ex.cta || 'Abrir')} ${externalIcon}</a>`
                : '';
              return `
                <div class="modal-example-row">
                  <div>
                    <div class="modal-example-name">${escapeHTML(ex.name)}</div>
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

  const galleryHTML = Array.isArray(item.gallery) && item.gallery.length
    ? `
      <div>
        <h4 style="font-size:0.95rem;margin-bottom:0.7rem;">Exemplos visuais</h4>
        <div class="modal-photo-grid">
          ${item.gallery
            .map(
              (photo) => `
                <figure class="modal-photo-item">
                  <div class="media-frame" style="aspect-ratio:4/3;">
                    <img src="${escapeHTML(photo.src)}" alt="${escapeHTML(photo.caption)}" style="filter:none;" loading="lazy" />
                  </div>
                  <figcaption>${escapeHTML(photo.caption)}</figcaption>
                </figure>
              `
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  const deliverablesHTML = (Array.isArray(item.deliverables) ? item.deliverables : [])
    .map((line) => `<li>${ICONS.check}<span>${escapeHTML(line)}</span></li>`)
    .join('');

  openModal(
    {
      kicker: `${item.category} · ${item.priceLabel || 'Sob consulta'}`,
      title: item.title,
      bodyHTML: `
        ${
          item.image
            ? `<div class="media-frame" style="aspect-ratio:16/9;">
                 <img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.imageAlt || item.title)}" style="filter:none;" />
               </div>`
            : ''
        }
        <p>${escapeHTML(item.fullDesc)}</p>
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
          <a class="btn btn-outline-light" href="/planos#${encodeURIComponent(item.planGroup || 'software')}">Ver preços</a>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(item.title)}">
            Razoa connosco ${ICONS.arrowRight}
          </a>
        </div>
      `,
    },
    trigger
  );
}

function openProjectModal(projectId, trigger) {
  const project = PROJECTS.find((p) => p.id === projectId);
  if (!project) return;

  const outcomesHTML = project.outcomes
    .map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`)
    .join('');

  const mediaHTML = project.image
    ? `<div class="media-frame" style="aspect-ratio:16/9;">
         <img src="${escapeHTML(project.image)}" alt="${escapeHTML(project.imageAlt || project.title)}" style="filter:none;" />
       </div>`
    : '';

  const linkBtnHTML = project.url
    ? `<a class="btn btn-outline-light" href="${escapeHTML(project.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(project.urlLabel || 'Abrir projeto')}</a>`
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
function renderProofStrip() {
  const el = document.getElementById('proof-strip');
  if (!el) return;

  el.innerHTML = PROOF_STATS.map((item) => {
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

function renderServicesBento() {
  const el = document.getElementById('services-bento');
  if (!el) return;
  const homeServices = liveServices.filter(
    (s) => s.id !== 'suporte-dados' && String(s.number || '') !== '06' && s.title !== 'Armazenamento, Segurança e Suporte Contínuo'
  );
  const fallbackHoverByNum = {
    '01': '/images/project-pensador.jpg',
    '02': '/images/service-cctv.jpg',
    '03': '/images/service-flyers.jpg',
    '04': '/images/service-screen.jpg',
    '05': '/images/about-team.jpg',
  };

  el.innerHTML = homeServices.map((service) => {
    const hasMedia = Boolean(service.image);
    const localMatch = SERVICES.find(
      (s) => s.id === service.id || String(s.number) === String(service.number)
    );
    const hoverImage =
      service.hoverImage ||
      localMatch?.hoverImage ||
      fallbackHoverByNum[String(service.number)] ||
      '';
    const hoverImageAlt =
      service.hoverImageAlt ||
      localMatch?.hoverImageAlt ||
      service.title;
    const canFlip = hasMedia && Boolean(hoverImage) && hoverImage !== service.image;

    const classes = [
      'bento-card',
      service.featuredWide ? 'bento-card-wide' : '',
      !hasMedia ? 'bento-card-no-media' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return `
      <article class="${classes}" data-service-id="${escapeHTML(service.id)}" role="button" tabindex="0" aria-label="Ver detalhes de ${escapeHTML(service.title)}">
        ${
          hasMedia
            ? canFlip
              ? `<div class="media-frame bento-media bento-media-flip">
                   <div class="bento-flip-inner">
                     <div class="bento-flip-face bento-flip-front">
                       <img src="${escapeHTML(service.image)}" alt="${escapeHTML(service.imageAlt || service.title)}" data-fallback="${escapeHTML(service.title)}" loading="lazy" />
                     </div>
                     <div class="bento-flip-face bento-flip-back" aria-hidden="true">
                       <img src="${escapeHTML(hoverImage)}" alt="${escapeHTML(hoverImageAlt)}" data-fallback="${escapeHTML(service.title)}" loading="lazy" />
                     </div>
                   </div>
                 </div>`
              : `<div class="media-frame bento-media">
                   <img src="${escapeHTML(service.image)}" alt="${escapeHTML(service.imageAlt || service.title)}" data-fallback="${escapeHTML(service.title)}" loading="lazy" />
                 </div>`
            : ''
        }
        <div class="bento-body">
          <div class="meta-line">
            <span class="bento-index">${escapeHTML(service.number)}.</span>
            <span>${escapeHTML(service.category)}</span>
          </div>
          <h3>${escapeHTML(service.title)}</h3>
          <p>${escapeHTML(service.shortDesc)}</p>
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

function renderServicesCatalog() {
  const listEl = document.getElementById('services-catalog');
  const filterEl = document.getElementById('services-filter');
  if (!listEl) return;

  const categories = [...new Set(SERVICE_CATALOG.map((s) => s.category))];
  let current = categories[0] || 'Software';

  const draw = () => {
    const filtered = SERVICE_CATALOG.filter((s) => s.category === current);

    listEl.innerHTML = filtered
      .map(
        (item) => `
          <article class="catalog-card" data-catalog-id="${escapeHTML(item.id)}" role="button" tabindex="0" aria-label="Ver exemplos de ${escapeHTML(item.title)}">
            ${
              item.image
                ? `<div class="media-frame catalog-media">
                     <img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.imageAlt || item.title)}" data-fallback="${escapeHTML(item.title)}" loading="lazy" />
                   </div>`
                : ''
            }
            <div class="catalog-body">
              <div class="meta-line">
                <span class="bento-index">${escapeHTML(item.number)}.</span>
                <span>${escapeHTML(item.category)}</span>
                ${item.summaryTag ? `<span class="meta-sep" aria-hidden="true">·</span><span>${escapeHTML(item.summaryTag)}</span>` : ''}
              </div>
              <h3>${escapeHTML(item.title)}</h3>
              <p>${escapeHTML(item.shortDesc)}</p>
              <div class="catalog-foot">
                <span class="btn-link">Ver exemplos ${ICONS.arrowRight}</span>
                <a class="catalog-price-link" href="/planos#${encodeURIComponent(item.planGroup || 'software')}">Ver preços</a>
              </div>
            </div>
          </article>
        `
      )
      .join('');

    bindImageFallbacks(listEl);
    bindInteractiveCards(listEl, 'catalogId', openCatalogItemModal);
    listEl.querySelectorAll('.catalog-price-link').forEach((link) => {
      link.addEventListener('click', (e) => e.stopPropagation());
    });
  };

  if (filterEl) {
    renderFilterTabs(filterEl, categories, current, (next) => {
      current = next;
      draw();
    });
  }
  draw();
}

function renderProjects(limit = 0) {
  const listEl = document.getElementById('projects-grid');
  const filterEl = document.getElementById('projects-filter');
  if (!listEl) return;

  const statuses = ['Todos', 'Publicado', 'Em curso'];
  let current = 'Todos';

  const draw = () => {
    let items = current === 'Todos' ? PROJECTS : PROJECTS.filter((p) => p.status === current);
    if (limit > 0) items = items.slice(0, limit);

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

function renderProjectsShowcase(limit = 3) {
  const el = document.getElementById('projects-showcase');
  if (!el) return;

  const items = limit > 0 ? PROJECTS.slice(0, limit) : PROJECTS;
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

function renderTestimonials() {
  const el = document.getElementById('testimonials-grid');
  if (!el) return;

  const quoteIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.6 6.2C6.4 7.7 4.4 10.6 4.4 14.2c0 2.5 1.5 4.2 3.8 4.2 2.1 0 3.6-1.5 3.6-3.5 0-1.9-1.3-3.3-3.1-3.4.3-1.6 1.2-2.9 2.7-3.8l-1.8-1.5zm9.2 0c-3.2 1.5-5.2 4.4-5.2 8 0 2.5 1.5 4.2 3.8 4.2 2.1 0 3.6-1.5 3.6-3.5 0-1.9-1.3-3.3-3.1-3.4.3-1.6 1.2-2.9 2.7-3.8l-1.8-1.5z"/></svg>';
  const closeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

  el.innerHTML = `
    <div class="testimonials-heads" role="list">
      ${TESTIMONIALS.map(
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
                  <img
                    src="${escapeHTML(item.avatar)}"
                    alt="${escapeHTML(item.avatarAlt || item.name)}"
                    style="object-position:${escapeHTML(item.avatarPos || '50% 25%')};transform:scale(${escapeHTML(item.avatarScale || '1')});transform-origin:${escapeHTML(item.avatarOrigin || '50% 50%')};"
                    data-fallback="${escapeHTML(item.initials || item.name)}"
                    loading="lazy"
                  />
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
  const arrowPositions = ['16.666%', '50%', '83.333%'];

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
      stage.style.setProperty('--arrow-x', arrowPositions[idx] || '50%');
    }
  };

  const renderState = (idx) => {
    activeIndex = idx;
    const hasActive = idx !== null && TESTIMONIALS[idx];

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
      const item = TESTIMONIALS[idx];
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

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (pinnedIndex !== null || activeIndex !== null)) {
      pinnedIndex = null;
      renderState(null);
    }
  });

  document.addEventListener('click', (e) => {
    if (pinnedIndex !== null && !el.contains(e.target)) {
      pinnedIndex = null;
      renderState(null);
    }
  });

  window.addEventListener('resize', () => {
    if (activeIndex !== null) {
      syncArrow(activeIndex);
    }
  });
}

function renderTeam() {
  const el = document.getElementById('team-grid');
  if (!el) return;
  el.innerHTML = TEAM.map(
    (member) => `
      <article class="team-card">
        <div class="team-monogram" aria-hidden="true">${escapeHTML(member.initials)}</div>
        <h3>${escapeHTML(member.name)}</h3>
        <span class="team-role">${escapeHTML(member.role)}</span>
        <p>${escapeHTML(member.bio)}</p>
      </article>
    `
  ).join('');
}

function renderPricing() {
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

  const rawHash = window.location.hash.replace(/^#/, '').trim();
  const [hashService, hashSub] = rawHash.split('/');
  const matchedService = SERVICE_PLANS.find((s) => s.id === hashService);
  let selectedServiceId = matchedService ? matchedService.id : SERVICE_PLANS[0].id;
  const matchedSub =
    matchedService && hashSub
      ? matchedService.subservices.find((sub) => sub.id === hashSub)
      : null;
  // Default to null so sub-services appear as a clean photo grid until one is chosen
  let selectedSubId = matchedSub ? matchedSub.id : null;
  let cycle = 'monthly';

  const syncHash = () => {
    if (window.history && typeof window.history.replaceState === 'function') {
      const nextHash = selectedSubId
        ? `#${selectedServiceId}/${selectedSubId}`
        : `#${selectedServiceId}`;
      window.history.replaceState(null, '', nextHash);
    }
  };

  if (selectEl) {
    selectEl.innerHTML = SERVICE_PLANS.map(
      (service) =>
        `<option value="${escapeHTML(service.id)}"${service.id === selectedServiceId ? ' selected' : ''}>${escapeHTML(service.label)}</option>`
    ).join('');

    selectEl.addEventListener('change', () => {
      selectedServiceId = selectEl.value;
      selectedSubId = null;
      syncHash();
      draw();
    });
  }

  if (backBtnEl) {
    backBtnEl.addEventListener('click', () => {
      selectedSubId = null;
      syncHash();
      draw();
    });
  }

  const draw = (scrollToWorkspace = false) => {
    const activeService = SERVICE_PLANS.find((s) => s.id === selectedServiceId) || SERVICE_PLANS[0];
    const activeSub = selectedSubId
      ? activeService.subservices.find((sub) => sub.id === selectedSubId) || null
      : null;
    const isExpanded = Boolean(activeSub);

    workspaceEl.classList.toggle('is-expanded', isExpanded);
    if (backBtnEl) backBtnEl.hidden = !isExpanded;
    if (detailPanelEl) detailPanelEl.hidden = !isExpanded;

    if (pickerEl) {
      const subCount = activeService.subservices.length;
      const gridColsClass = subCount === 3 ? 'is-grid-3' : 'is-grid-2';
      pickerEl.className = isExpanded
        ? 'subservice-picker is-list'
        : `subservice-picker ${gridColsClass}`;

      pickerEl.innerHTML = activeService.subservices
        .map((sub) => {
          const isActive = activeSub ? sub.id === activeSub.id : false;
          return `
            <button
              type="button"
              class="subservice-card${isActive ? ' is-active' : ''}"
              role="tab"
              aria-selected="${isActive ? 'true' : 'false'}"
              data-sub-id="${escapeHTML(sub.id)}"
            >
              <div class="subservice-card-media">
                <img src="${escapeHTML(sub.image)}" alt="${escapeHTML(sub.imageAlt)}" loading="lazy" data-fallback="${escapeHTML(sub.title)}" />
              </div>
              <div class="subservice-card-body">
                <span class="subservice-card-num">${escapeHTML(sub.number)}</span>
                <span class="subservice-card-title">${escapeHTML(sub.title)}</span>
                <span class="subservice-card-desc">${escapeHTML(sub.shortDesc)}</span>
                <span class="subservice-card-cta">Ver planos ${ICONS.arrowRight}</span>
              </div>
            </button>
          `;
        })
        .join('');

      pickerEl.querySelectorAll('[data-sub-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextId = btn.getAttribute('data-sub-id');
          if (!nextId) return;
          const wasGrid = selectedSubId === null;
          selectedSubId = nextId;
          syncHash();
          draw(wasGrid);
        });
      });

      bindImageFallbacks(pickerEl);
    }

    if (!activeSub) {
      return;
    }

    if (spotlightEl) {
      const examplesText = Array.isArray(activeSub.examples) && activeSub.examples.length
        ? activeSub.examples.join(' · ')
        : '';
      spotlightEl.innerHTML = `
        <div class="subservice-spotlight-media">
          <img src="${escapeHTML(activeSub.image)}" alt="${escapeHTML(activeSub.imageAlt)}" data-fallback="${escapeHTML(activeSub.title)}" />
        </div>
        <div class="subservice-spotlight-copy">
          <p class="subservice-spotlight-kicker">${escapeHTML(activeService.label)} · ${escapeHTML(activeSub.number)}</p>
          <h2>${escapeHTML(activeSub.title)}</h2>
          <p>${escapeHTML(activeSub.fullDesc)}</p>
          ${examplesText ? `<p class="subservice-spotlight-meta"><span>Destaques:</span> ${escapeHTML(examplesText)}</p>` : ''}
          <a class="pricing-note-link" href="/contato?servico=${encodeURIComponent(`${activeService.label} — ${activeSub.title}`)}">
            Razoa connosco ${ICONS.arrowRight}
          </a>
        </div>
      `;
      bindImageFallbacks(spotlightEl);
    }

    const planCount = activeSub.plans.length;
    gridEl.className = `pricing-grid is-cols-${planCount}`;

    gridEl.innerHTML = activeSub.plans
      .map((plan) => {
        const isRecurring = plan.billingType === 'recurring';
        const isCustom = plan.billingType === 'custom';
        let amountText = '';
        let periodLabel = plan.periodLabel || '';

        if (isCustom) {
          amountText = plan.priceLabel || 'Sob consulta';
        } else if (isRecurring) {
          const price = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
          amountText = formatCFA(price);
          periodLabel = cycle === 'annual' ? '/mês (anual)' : '/mês';
        } else {
          amountText = plan.priceLabel || formatCFA(plan.price);
        }

        const btnClass = plan.featured ? 'btn btn-accent btn-block' : 'btn btn-outline-dark btn-block';
        const cycleSuffix = isRecurring ? ` (${cycle === 'annual' ? 'Anual' : 'Mensal'})` : '';
        const queryValue = `${activeService.label} — ${activeSub.title} — ${plan.name}${cycleSuffix}`;

        return `
          <article class="pricing-card${plan.featured ? ' is-featured' : ''}">
            <div>
              ${plan.tag ? `<span class="pricing-card-tag">${escapeHTML(plan.tag)}</span>` : ''}
              <h3>${escapeHTML(plan.name)}</h3>
              <p style="font-size:var(--text-sm);margin-top:0.35rem;">${escapeHTML(plan.subtitle)}</p>
            </div>
            <div class="pricing-amount-row">
              <span class="pricing-amount${isCustom ? ' is-custom' : ''}">${escapeHTML(amountText)}</span>
              ${periodLabel ? `<span class="pricing-period">${escapeHTML(periodLabel)}</span>` : ''}
            </div>
            <hr class="pricing-divider" />
            <ul class="pricing-features">
              ${plan.features.map((f) => `<li>${ICONS.check}<span>${escapeHTML(f)}</span></li>`).join('')}
            </ul>
            <a class="${btnClass}" href="/contato?plano=${encodeURIComponent(queryValue)}">
              ${escapeHTML(plan.ctaLabel)}
            </a>
          </article>
        `;
      })
      .join('');

    if (noteEl) {
      noteEl.innerHTML = `${escapeHTML(activeService.note)} <a class="pricing-note-link" href="/contato?servico=${encodeURIComponent(`${activeService.label} — ${activeSub.title}`)}">Falar com a equipa ${ICONS.arrowRight}</a>`;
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

function initContactPage() {
  const form = document.getElementById('contact-form');
  if (!form) return;

  const infoEl = document.getElementById('contact-info-list');
  if (infoEl) {
    infoEl.innerHTML = `
      <div class="contact-info-item">
        <span class="contact-info-label">Telefone principal</span>
        <a class="contact-info-value mono-num" href="${COMPANY.phonePrimaryHref}">${escapeHTML(COMPANY.phonePrimary)}</a>
      </div>
      <div class="contact-info-item">
        <span class="contact-info-label">WhatsApp comercial</span>
        <a class="contact-info-value mono-num" href="${COMPANY.whatsappHref}" target="_blank" rel="noopener noreferrer">${escapeHTML(COMPANY.phoneSecondary)}</a>
      </div>
      <div class="contact-info-item">
        <span class="contact-info-label">E-mail</span>
        <a class="contact-info-value" href="${COMPANY.emailHref}">${escapeHTML(COMPANY.email)}</a>
      </div>
      <div class="contact-info-item">
        <span class="contact-info-label">Localização</span>
        <span class="contact-info-value">${escapeHTML(COMPANY.location)}</span>
        <span style="font-size:var(--text-xs);color:var(--color-light-muted);">${escapeHTML(COMPANY.address)}</span>
      </div>
      <div class="contact-info-item" style="border-bottom:0;padding-bottom:0;">
        <span class="contact-info-label">Horário de atendimento</span>
        <span style="font-size:var(--text-sm);color:var(--color-light-secondary);">${escapeHTML(COMPANY.hours)}</span>
      </div>
    `;
  }

  // Pré-selecionar serviço ou plano via URL (?servico= / ?plano=)
  const select = form.querySelector('[name="service"]');
  const params = new URLSearchParams(window.location.search);
  const prefill = params.get('servico') || params.get('plano');
  if (select && prefill) {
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
  renderer();
  const remote = await fetchPublishedServices();
  if (remote && remote.length > 0) {
    liveServices = remote;
    renderer();
  }
}

async function syncAndRenderGallery() {
  renderGallery();
  const remote = await fetchPublishedGallery();
  if (remote && remote.length > 0) {
    liveGallery = remote;
    renderGallery();
  }
}

function renderServicePricing() {
  const el = document.getElementById('service-pricing-list');
  if (!el) return;

  el.innerHTML = SERVICE_PRICES.map(
    (group) => `
      <section class="service-price-group" id="${escapeHTML(group.id)}">
        <div class="service-price-head">
          <p class="kicker" style="margin-bottom:0.35rem;">${escapeHTML(group.category)}</p>
          <h3>${escapeHTML(group.title)}</h3>
          <p>${escapeHTML(group.subtitle)}</p>
        </div>
        <div class="service-price-rows">
          ${group.items
            .map(
              (item) => `
                <div class="service-price-row">
                  <div class="service-price-info">
                    <div class="service-price-name">${escapeHTML(item.name)}</div>
                    <div class="service-price-scope">${escapeHTML(item.scope)}</div>
                  </div>
                  <div class="service-price-value${item.type === 'fixo' ? ' is-fixed' : ''}">
                    ${escapeHTML(item.price)}
                  </div>
                  <a class="service-price-cta" href="/contato?servico=${encodeURIComponent(item.name)}">
                    ${item.type === 'fixo' ? 'Solicitar' : 'Razoa connosco'} ${ICONS.arrowRight}
                  </a>
                </div>
              `
            )
            .join('')}
        </div>
      </section>
    `
  ).join('');

  if (window.location.hash) {
    const target = document.getElementById(window.location.hash.slice(1));
    if (target) {
      window.requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }
}

switch (activePage) {
  case 'home':
    initHeroSlider();
    renderProofStrip();
    syncAndRenderServices(renderServicesBento);
    renderProjectsShowcase(0);
    renderProcess();
    renderTestimonials();
    break;
  case 'sobre':
    renderProofStrip();
    renderTeam();
    break;
  case 'servicos':
    renderServicesCatalog();
    renderProcess();
    break;
  case 'projetos':
    renderProjects(0);
    break;
  case 'planos':
    renderPricing();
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
    break;
  default:
    break;
}
