// Lógica da página de Login / Registo da GSTech (modo demonstração)

const DEMO_STORAGE_KEY = 'gstech_demo_session';

const DEMO_ACCOUNTS = [
  {
    name: 'Braima Sani',
    role: 'Direção Geral · GSTech',
    email: 'admin@gstech.com',
    phone: '+245 969 196 333',
    password: 'gstech2026',
  },
  {
    name: 'Inês Ferreira',
    role: 'Arquitetura de Software · GSTech',
    email: 'equipa@gstech.com',
    phone: '+245 955 236 562',
    password: 'gstech2026',
  },
];

const GLASS_SLIDES = [
  {
    title: 'Inovação feita simples',
    subtitle: 'Software e infraestrutura para o seu negócio',
  },
  {
    title: 'Suporte técnico próximo',
    subtitle: 'Acompanhamento em Bissau e remoto',
  },
  {
    title: 'Bem-vindo à comunidade',
    subtitle: 'Inicie sessão para explorar',
  },
  {
    title: 'Segurança em cada etapa',
    subtitle: 'Dados protegidos e disponíveis sempre',
  },
  {
    title: 'Gestão centralizada',
    subtitle: 'Acompanhe projetos e pedidos em tempo real',
  },
];

const ICONS = {
  email: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m3 6 9 7 9-7"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 11.2 19a19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.4 2.1L8.1 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.6 1.9Z"/></svg>`,
  eyeOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a18 18 0 0 1-3.2 4.1"/><path d="M6.6 6.6A17.8 17.8 0 0 0 2 12s3.5 6 10 6a9.6 9.6 0 0 0 5.4-1.6"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`,
};

let state = {
  method: 'email', // 'email' | 'phone'
  mode: 'login',   // 'login' | 'signup'
  slideIndex: 2,
};

const els = {
  authStage: document.getElementById('auth-stage'),
  demoHint: document.getElementById('demo-hint'),
  workspace: document.getElementById('demo-workspace'),
  heading: document.getElementById('auth-heading'),
  tabEmail: document.getElementById('tab-email'),
  tabPhone: document.getElementById('tab-phone'),
  form: document.getElementById('auth-form'),
  nameField: document.getElementById('name-field'),
  nameInput: document.getElementById('auth-name'),
  identifierIcon: document.getElementById('identifier-icon'),
  identifierInput: document.getElementById('auth-identifier'),
  passwordInput: document.getElementById('auth-password'),
  togglePw: document.getElementById('toggle-pw'),
  forgotRow: document.getElementById('forgot-row'),
  forgotBtn: document.getElementById('forgot-btn'),
  submitBtn: document.getElementById('auth-submit'),
  statusBox: document.getElementById('auth-status'),
  switchPrompt: document.getElementById('switch-prompt'),
  switchModeBtn: document.getElementById('switch-mode-btn'),
  demoFillBtn: document.getElementById('demo-fill-btn'),
  errName: document.getElementById('err-name'),
  errIdentifier: document.getElementById('err-identifier'),
  errPassword: document.getElementById('err-password'),
  slideTitle: document.getElementById('slide-title'),
  slideSubtitle: document.getElementById('slide-subtitle'),
  dots: Array.from(document.querySelectorAll('.auth-dot')),
  socialButtons: Array.from(document.querySelectorAll('.auth-social-btn')),
  wsAvatar: document.getElementById('ws-avatar'),
  wsUserName: document.getElementById('ws-user-name'),
  wsUserMeta: document.getElementById('ws-user-meta'),
  wsLogoutBtn: document.getElementById('ws-logout-btn'),
};

function clearMessages() {
  els.errName.textContent = '';
  els.errIdentifier.textContent = '';
  els.errPassword.textContent = '';
  els.nameInput.classList.remove('is-invalid');
  els.identifierInput.classList.remove('is-invalid');
  els.passwordInput.classList.remove('is-invalid');
  els.statusBox.className = 'auth-status';
  els.statusBox.textContent = '';
}

function showStatus(type, text) {
  els.statusBox.className = `auth-status is-visible is-${type}`;
  els.statusBox.textContent = text;
}

function setMethod(method) {
  state.method = method;
  const isEmail = method === 'email';

  els.tabEmail.classList.toggle('is-active', isEmail);
  els.tabEmail.setAttribute('aria-selected', String(isEmail));
  els.tabPhone.classList.toggle('is-active', !isEmail);
  els.tabPhone.setAttribute('aria-selected', String(!isEmail));

  els.identifierIcon.innerHTML = isEmail ? ICONS.email : ICONS.phone;
  els.identifierInput.type = isEmail ? 'email' : 'tel';
  els.identifierInput.placeholder = isEmail ? 'E-mail' : 'Número de telemóvel';
  els.identifierInput.autocomplete = isEmail ? 'email' : 'tel';
  els.identifierInput.value = '';
  clearMessages();
}

function setMode(mode) {
  state.mode = mode;
  const isSignup = mode === 'signup';

  els.heading.textContent = isSignup ? 'Criar a sua conta!' : 'Inicie sessão na sua conta!';
  els.nameField.hidden = !isSignup;
  els.forgotRow.hidden = isSignup;
  els.submitBtn.textContent = isSignup ? 'Criar conta' : 'Continuar';
  els.passwordInput.autocomplete = isSignup ? 'new-password' : 'current-password';
  els.switchPrompt.textContent = isSignup ? 'Já tem uma conta?' : 'Não tem uma conta?';
  els.switchModeBtn.textContent = isSignup ? 'Iniciar sessão' : 'Criar conta';
  clearMessages();
}

function setSlide(index) {
  state.slideIndex = (index + GLASS_SLIDES.length) % GLASS_SLIDES.length;
  const slide = GLASS_SLIDES[state.slideIndex];
  els.slideTitle.textContent = slide.title;
  els.slideSubtitle.textContent = slide.subtitle;
  els.dots.forEach((dot, i) => {
    const active = i === state.slideIndex;
    dot.classList.toggle('is-active', active);
    dot.setAttribute('aria-selected', String(active));
  });
}

function getInitials(name) {
  return String(name || 'GS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ? part[0].toUpperCase() : '')
    .join('') || 'GS';
}

function openDemoWorkspace(session) {
  try {
    sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ ...session, mode: 'demo' }));
  } catch {
    // Ignore storage quota issues in restricted preview frames
  }
  window.location.href = '/dashboard';
}

function normalizePhone(val) {
  return val.replace(/[^\d+]/g, '');
}

function handleFormSubmit(e) {
  e.preventDefault();
  clearMessages();

  const name = els.nameInput.value.trim();
  const identifier = els.identifierInput.value.trim();
  const password = els.passwordInput.value;
  let valid = true;

  if (state.mode === 'signup' && name.length < 2) {
    els.errName.textContent = 'Introduza o seu nome completo.';
    els.nameInput.classList.add('is-invalid');
    valid = false;
  }

  if (state.method === 'email') {
    if (!identifier || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(identifier)) {
      els.errIdentifier.textContent = 'Introduza um e-mail válido.';
      els.identifierInput.classList.add('is-invalid');
      valid = false;
    }
  } else {
    const digits = identifier.replace(/\D/g, '');
    if (digits.length < 7) {
      els.errIdentifier.textContent = 'Introduza um número de telemóvel válido.';
      els.identifierInput.classList.add('is-invalid');
      valid = false;
    }
  }

  if (!password || password.length < 4) {
    els.errPassword.textContent = 'A palavra-passe deve ter pelo menos 4 caracteres.';
    els.passwordInput.classList.add('is-invalid');
    valid = false;
  }

  if (!valid) return;

  if (state.mode === 'signup') {
    showStatus('success', 'Conta de demonstração criada. A entrar no painel...');
    setTimeout(() => {
      openDemoWorkspace({
        name,
        identifier,
        role: 'Nova conta (demonstração)',
      });
    }, 550);
    return;
  }

  // Match demo accounts first, or allow any valid input in demo mode
  const normalizedInput = state.method === 'email' ? identifier.toLowerCase() : normalizePhone(identifier);
  const matched = DEMO_ACCOUNTS.find((acc) => {
    const target = state.method === 'email' ? acc.email.toLowerCase() : normalizePhone(acc.phone);
    return target === normalizedInput;
  });

  if (matched && matched.password !== password) {
    showStatus('error', 'Palavra-passe incorreta para esta conta de demonstração. Experimente "gstech2026".');
    els.passwordInput.classList.add('is-invalid');
    els.passwordInput.focus();
    return;
  }

  const session = matched
    ? { name: matched.name, identifier: state.method === 'email' ? matched.email : matched.phone, role: matched.role }
    : {
        name: state.method === 'email' ? identifier.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Utilizador GSTech',
        identifier,
        role: 'Acesso de demonstração',
      };

  showStatus('success', 'Sessão iniciada (modo demonstração). A abrir painel...');
  setTimeout(() => openDemoWorkspace(session), 450);
}

// Bind events
els.tabEmail.addEventListener('click', () => setMethod('email'));
els.tabPhone.addEventListener('click', () => setMethod('phone'));
els.switchModeBtn.addEventListener('click', () => setMode(state.mode === 'login' ? 'signup' : 'login'));
els.form.addEventListener('submit', handleFormSubmit);

els.togglePw.addEventListener('click', () => {
  const isPassword = els.passwordInput.type === 'password';
  els.passwordInput.type = isPassword ? 'text' : 'password';
  els.togglePw.innerHTML = isPassword ? ICONS.eyeOff : ICONS.eyeOpen;
  els.togglePw.setAttribute('aria-label', isPassword ? 'Ocultar palavra-passe' : 'Mostrar palavra-passe');
});

els.forgotBtn.addEventListener('click', () => {
  clearMessages();
  showStatus('info', 'Modo demonstração: utilize admin@gstech.com com a palavra-passe gstech2026.');
});

els.demoFillBtn.addEventListener('click', () => {
  setMode('login');
  setMethod('email');
  els.identifierInput.value = 'admin@gstech.com';
  els.passwordInput.value = 'gstech2026';
  clearMessages();
  showStatus('info', 'Credenciais de demonstração preenchidas. Clique em Continuar.');
});

els.socialButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const provider = btn.dataset.provider || 'Social';
    clearMessages();

    if (provider === 'Google') {
      showStatus('info', 'A abrir autenticação Google para aceder ao Painel do Owner...');
      try {
        const { signInOwnerWithGoogle } = await import('./firebase-client.js');
        await signInOwnerWithGoogle();
        window.location.href = '/dashboard';
      } catch {
        showStatus('error', 'Não foi possível concluir o login Google. Verifique se a janela popup foi permitida.');
      }
      return;
    }

    showStatus('info', `Acesso via ${provider} (demonstração). A entrar no painel...`);
    setTimeout(() => {
      openDemoWorkspace({
        name: `Utilizador ${provider}`,
        identifier: `demo@${provider.toLowerCase()}.gstech`,
        role: `Sessão ${provider} (demonstração)`,
      });
    }, 550);
  });
});

els.dots.forEach((dot) => {
  dot.addEventListener('click', () => {
    setSlide(Number(dot.dataset.slide));
    restartAutoSlide();
  });
});

// Redirect existing demo session directly to the new Owner Dashboard
try {
  const saved = sessionStorage.getItem(DEMO_STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && parsed.name && parsed.identifier) {
      window.location.href = '/dashboard';
    }
  }
} catch {
  // Ignore invalid stored session
}

// Gentle slide rotation
let slideTimer = setInterval(() => setSlide(state.slideIndex + 1), 5200);
function restartAutoSlide() {
  clearInterval(slideTimer);
  slideTimer = setInterval(() => setSlide(state.slideIndex + 1), 5200);
}
