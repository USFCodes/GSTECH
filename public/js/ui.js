// Utilitários de UI seguros e reutilizáveis

export function escapeHTML(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const ICONS = {
  check: '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 5.5 8 14l-4.5-4.5"/></svg>',
  arrowRight: '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5"/></svg>',
  menu: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 5.5h14M3 10h14M3 14.5h14"/></svg>',
  close: '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15"/></svg>',
  plus: '<svg class="accordion-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>',
  search: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="5.5"/><path d="m13.5 13.5 3.5 3.5"/></svg>',
};

export function brandMarkSVG() {
  return `<svg viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#0B1220"/>
    <path d="M9 11.5C9 9.567 10.567 8 12.5 8H20.5V11.2H12.8C12.469 11.2 12.2 11.469 12.2 11.8V20.2C12.2 20.531 12.469 20.8 12.8 20.8H19.8V17.4H16V14.4H23V20.5C23 22.433 21.433 24 19.5 24H12.5C10.567 24 9 22.433 9 20.5V11.5Z" fill="#FFFFFF"/>
    <rect x="20.5" y="8" width="2.8" height="2.8" rx="0.6" fill="#3B82F6"/>
  </svg>`;
}

export function bindImageFallbacks(root = document) {
  root.querySelectorAll('img[data-fallback]').forEach((img) => {
    const showFallback = () => {
      if (img.dataset.fallbackApplied) return;
      img.dataset.fallbackApplied = 'true';
      const label = img.dataset.fallback || 'GSTech';
      const parent = img.parentElement;
      if (!parent) return;
      img.style.display = 'none';
      const fallback = document.createElement('div');
      fallback.className = 'media-fallback';
      fallback.textContent = label;
      parent.appendChild(fallback);
    };

    if (img.complete && img.naturalWidth === 0) {
      showFallback();
    } else {
      img.addEventListener('error', showFallback, { once: true });
    }
  });
}

let activeModalTrigger = null;

export function ensureModalShell() {
  let backdrop = document.getElementById('gstech-modal');
  if (backdrop) return backdrop;

  backdrop = document.createElement('div');
  backdrop.id = 'gstech-modal';
  backdrop.className = 'modal-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-labelledby="gstech-modal-title">
      <div class="modal-header">
        <div>
          <p class="kicker" id="gstech-modal-kicker" style="margin-bottom:0.35rem;"></p>
          <h3 id="gstech-modal-title"></h3>
        </div>
        <button type="button" class="modal-close" data-modal-close aria-label="Fechar janela">
          ${ICONS.close}
        </button>
      </div>
      <div class="modal-body" id="gstech-modal-body"></div>
    </div>
  `;
  document.body.appendChild(backdrop);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-modal-close]')) {
      closeModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && backdrop.classList.contains('is-open')) {
      closeModal();
    }
  });

  return backdrop;
}

export function openModal({ kicker = '', title = '', bodyHTML = '' }, trigger = null) {
  const backdrop = ensureModalShell();
  activeModalTrigger = trigger || document.activeElement;

  backdrop.querySelector('#gstech-modal-kicker').textContent = kicker;
  backdrop.querySelector('#gstech-modal-title').textContent = title;
  backdrop.querySelector('#gstech-modal-body').innerHTML = bodyHTML;

  backdrop.classList.add('is-open');
  backdrop.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';

  const closeBtn = backdrop.querySelector('[data-modal-close]');
  if (closeBtn) closeBtn.focus();
}

export function closeModal() {
  const backdrop = document.getElementById('gstech-modal');
  if (!backdrop) return;
  backdrop.classList.remove('is-open');
  backdrop.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (activeModalTrigger && typeof activeModalTrigger.focus === 'function') {
    activeModalTrigger.focus();
  }
  activeModalTrigger = null;
}

export function formatEuro(amount) {
  return `€ ${Number(amount).toLocaleString('pt-PT')}`;
}

export function formatCFA(amount) {
  const formatted = String(Math.round(Number(amount) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${formatted} FCFA`;
}
