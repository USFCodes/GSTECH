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
  SERVICES,
  TEAM,
  TESTIMONIALS,
} from './data.js';
import { mountLayout } from './layout.js';
import { bindImageFallbacks, escapeHTML, formatEuro, ICONS, openModal } from './ui.js';

const activePage = document.body.dataset.page || 'home';
mountLayout(activePage);
bindImageFallbacks(document);

// Helpers de modais reutilizáveis
function openServiceModal(serviceId, trigger) {
  const service = SERVICES.find((s) => s.id === serviceId);
  if (!service) return;

  const deliverablesHTML = service.deliverables
    .map((item) => `<li>${ICONS.check}<span>${escapeHTML(item)}</span></li>`)
    .join('');

  openModal(
    {
      kicker: `${service.number}. ${service.category}`,
      title: service.title,
      bodyHTML: `
        <p>${escapeHTML(service.fullDesc)}</p>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">O que está incluído</h4>
          <ul class="modal-list">${deliverablesHTML}</ul>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-light" data-modal-close>Fechar</button>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(service.title)}">
            Pedir Orçamento ${ICONS.arrowRight}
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

  openModal(
    {
      kicker: `${project.category} · ${project.year} · ${project.client}`,
      title: project.title,
      bodyHTML: `
        <p style="font-family:var(--font-display);font-size:1.35rem;font-weight:600;color:var(--color-accent);">${escapeHTML(
          project.metric
        )}</p>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.35rem;">O desafio</h4>
          <p>${escapeHTML(project.challenge)}</p>
        </div>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.35rem;">A solução GSTech</h4>
          <p>${escapeHTML(project.solution)}</p>
        </div>
        <div>
          <h4 style="font-size:0.95rem;margin-bottom:0.65rem;">Resultados medidos</h4>
          <ul class="modal-list">${outcomesHTML}</ul>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-outline-light" data-modal-close>Fechar</button>
          <a class="btn btn-accent" href="/contato?servico=${encodeURIComponent(project.category)}">
            Falar sobre projeto semelhante ${ICONS.arrowRight}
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

// Renderizadores de secções
function renderProofStrip() {
  const el = document.getElementById('proof-strip');
  if (!el) return;
  el.innerHTML = PROOF_STATS.map(
    (item) => `
      <div class="proof-stat">
        <span class="proof-value">${escapeHTML(item.value)}</span>
        <span class="proof-label">${escapeHTML(item.label)}</span>
      </div>
    `
  ).join('');
}

function renderServicesBento() {
  const el = document.getElementById('services-bento');
  if (!el) return;
  el.innerHTML = SERVICES.map((service) => {
    const hasMedia = Boolean(service.image);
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
            ? `<div class="media-frame bento-media">
                 <img src="${escapeHTML(service.image)}" alt="${escapeHTML(service.imageAlt)}" data-fallback="${escapeHTML(service.title)}" loading="lazy" />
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

  const categories = ['Todos', ...new Set(SERVICES.map((s) => s.category))];
  let current = 'Todos';

  const draw = () => {
    const filtered = current === 'Todos' ? SERVICES : SERVICES.filter((s) => s.category === current);
    listEl.innerHTML = filtered
      .map(
        (service) => `
          <article class="bento-card${service.image ? '' : ' bento-card-no-media'}" data-service-id="${escapeHTML(service.id)}" role="button" tabindex="0">
            ${
              service.image
                ? `<div class="media-frame bento-media">
                     <img src="${escapeHTML(service.image)}" alt="${escapeHTML(service.imageAlt)}" data-fallback="${escapeHTML(service.title)}" loading="lazy" />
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
                <span class="btn-link">Ver entregáveis ${ICONS.arrowRight}</span>
              </div>
            </div>
          </article>
        `
      )
      .join('');
    bindImageFallbacks(listEl);
    bindInteractiveCards(listEl, 'serviceId', openServiceModal);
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

  const categories = ['Todos', ...new Set(PROJECTS.map((p) => p.category))];
  let current = 'Todos';

  const draw = () => {
    let items = current === 'Todos' ? PROJECTS : PROJECTS.filter((p) => p.category === current);
    if (limit > 0) items = items.slice(0, limit);

    listEl.innerHTML = items
      .map(
        (project) => `
          <article class="case-card" data-project-id="${escapeHTML(project.id)}" role="button" tabindex="0" aria-label="Ver estudo de caso ${escapeHTML(project.title)}">
            <div class="meta-line">
              <span>${escapeHTML(project.category)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${escapeHTML(project.year)}</span>
            </div>
            <div class="case-metric">${escapeHTML(project.metric)}</div>
            <h3>${escapeHTML(project.title)}</h3>
            <p>${escapeHTML(project.summary)}</p>
            <div class="case-card-footer">
              <span style="font-size:var(--text-xs);color:var(--color-light-muted);">${escapeHTML(project.client)}</span>
              <span class="btn-link">Estudo ${ICONS.arrowRight}</span>
            </div>
          </article>
        `
      )
      .join('');

    bindInteractiveCards(listEl, 'projectId', openProjectModal);
  };

  if (filterEl) {
    renderFilterTabs(filterEl, categories, current, (next) => {
      current = next;
      draw();
    });
  }
  draw();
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
  el.innerHTML = TESTIMONIALS.map(
    (item) => `
      <blockquote class="testimonial-card" style="margin:0;">
        <p class="testimonial-quote">"${escapeHTML(item.quote)}"</p>
        <footer class="testimonial-author">
          <div class="testimonial-name">${escapeHTML(item.name)}</div>
          <div class="testimonial-role">${escapeHTML(item.role)}</div>
        </footer>
      </blockquote>
    `
  ).join('');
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
  const gridEl = document.getElementById('pricing-grid');
  const toggleEl = document.getElementById('billing-toggle');
  if (!gridEl) return;

  let cycle = 'monthly';

  const draw = () => {
    gridEl.innerHTML = PLANS.map((plan) => {
      const price = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
      const periodLabel = cycle === 'annual' ? '/mês (faturação anual)' : '/mês';
      const btnClass = plan.featured ? 'btn btn-accent btn-block' : 'btn btn-outline-dark btn-block';

      return `
        <article class="pricing-card${plan.featured ? ' is-featured' : ''}">
          <div>
            <h3>${escapeHTML(plan.name)}</h3>
            <p style="font-size:var(--text-sm);margin-top:0.35rem;">${escapeHTML(plan.subtitle)}</p>
          </div>
          <div class="pricing-amount-row">
            <span class="pricing-amount">${formatEuro(price)}</span>
            <span class="pricing-period">${escapeHTML(periodLabel)}</span>
          </div>
          <hr class="pricing-divider" />
          <ul class="pricing-features">
            ${plan.features.map((f) => `<li>${ICONS.check}<span>${escapeHTML(f)}</span></li>`).join('')}
          </ul>
          <a class="${btnClass}" href="/contato?plano=${encodeURIComponent(`Plano ${plan.name} (${cycle === 'annual' ? 'Anual' : 'Mensal'})`)}">
            ${escapeHTML(plan.ctaLabel)}
          </a>
        </article>
      `;
    }).join('');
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
  const photo = GALLERY_PHOTOS.find((p) => p.id === photoId);
  if (!photo) return;

  openModal(
    {
      kicker: `${photo.year} · ${photo.date} · ${photo.location}`,
      title: photo.title,
      bodyHTML: `
        <div class="media-frame" style="aspect-ratio:16/10;">
          <img src="${escapeHTML(photo.image)}" alt="${escapeHTML(photo.alt)}" style="filter:none;" />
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

  const years = ['Todos', '2026', '2025', '2024'];
  let current = 'Todos';

  const draw = () => {
    const items = current === 'Todos'
      ? GALLERY_PHOTOS
      : GALLERY_PHOTOS.filter((p) => p.year === current);

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Nenhuma foto publicada para o ano ${escapeHTML(current)}.</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (photo) => `
          <article class="gallery-card" data-photo-id="${escapeHTML(photo.id)}" role="button" tabindex="0" aria-label="Ver foto ${escapeHTML(photo.title)}">
            <div class="media-frame gallery-media">
              <img src="${escapeHTML(photo.image)}" alt="${escapeHTML(photo.alt)}" data-fallback="${escapeHTML(photo.title)}" loading="lazy" />
            </div>
            <div class="gallery-body">
              <div class="meta-line">
                <span class="mono-num">${escapeHTML(photo.year)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(photo.date)}</span>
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

// Arranque por página
switch (activePage) {
  case 'home':
    renderProofStrip();
    renderServicesBento();
    renderProjects(3);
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
    renderFaqs(false);
    break;
  case 'galerias':
    renderGallery();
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
