// Lógica da página de Login GSTech — apenas E-mail institucional ou Telemóvel + Código (mín. 4 caracteres)

const DEMO_STORAGE_KEY = 'gstech_demo_session';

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
    title: 'Acesso interno GSTech',
    subtitle: 'Entre com o seu e-mail institucional ou telemóvel',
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

const state = {
  method: 'email', // 'email' | 'phone'
  mode: 'login',   // 'login' | 'setup-owner' | 'otp-request' | 'otp-verify'
  slideIndex: 2,
  dbConfigured: false,
  dbConnected: false,
  needsOwnerSetup: false,
  ownerEmail: '',
  busy: false,
};

const els = {
  heading: document.getElementById('auth-heading'),
  tabsWrap: document.querySelector('.auth-tabs'),
  tabEmail: document.getElementById('tab-email'),
  tabPhone: document.getElementById('tab-phone'),
  form: document.getElementById('auth-form'),
  nameField: document.getElementById('name-field'),
  nameInput: document.getElementById('auth-name'),
  surnameField: document.getElementById('surname-field'),
  surnameInput: document.getElementById('auth-surname'),
  phoneExtraField: document.getElementById('phone-extra-field'),
  phoneExtraInput: document.getElementById('auth-phone-extra'),
  identifierIcon: document.getElementById('identifier-icon'),
  identifierInput: document.getElementById('auth-identifier'),
  otpField: document.getElementById('otp-field'),
  otpInput: document.getElementById('auth-otp'),
  passwordField: document.getElementById('password-field'),
  passwordInput: document.getElementById('auth-password'),
  confirmPasswordField: document.getElementById('confirm-password-field'),
  confirmPasswordInput: document.getElementById('auth-confirm-password'),
  togglePw: document.getElementById('toggle-pw'),
  forgotRow: document.getElementById('forgot-row'),
  firstAccessBtn: document.getElementById('first-access-btn'),
  forgotBtn: document.getElementById('forgot-btn'),
  submitBtn: document.getElementById('auth-submit'),
  statusBox: document.getElementById('auth-status'),
  switchPrompt: document.getElementById('switch-prompt'),
  switchModeBtn: document.getElementById('switch-mode-btn'),
  demoHint: document.getElementById('demo-hint'),
  demoFillBtn: document.getElementById('demo-fill-btn'),
  errName: document.getElementById('err-name'),
  errIdentifier: document.getElementById('err-identifier'),
  errOtp: document.getElementById('err-otp'),
  errPassword: document.getElementById('err-password'),
  errConfirmPassword: document.getElementById('err-confirm-password'),
  slideTitle: document.getElementById('slide-title'),
  slideSubtitle: document.getElementById('slide-subtitle'),
  dots: Array.from(document.querySelectorAll('.auth-dot')),
};

function clearMessages() {
  if (els.errName) els.errName.textContent = '';
  if (els.errIdentifier) els.errIdentifier.textContent = '';
  if (els.errOtp) els.errOtp.textContent = '';
  if (els.errPassword) els.errPassword.textContent = '';
  if (els.errConfirmPassword) els.errConfirmPassword.textContent = '';
  if (els.nameInput) els.nameInput.classList.remove('is-invalid');
  els.identifierInput.classList.remove('is-invalid');
  if (els.otpInput) els.otpInput.classList.remove('is-invalid');
  els.passwordInput.classList.remove('is-invalid');
  if (els.confirmPasswordInput) els.confirmPasswordInput.classList.remove('is-invalid');
  els.statusBox.className = 'auth-status';
  els.statusBox.textContent = '';
}

function showStatus(type, text) {
  els.statusBox.className = `auth-status is-visible is-${type}`;
  els.statusBox.textContent = text;
}

function setBusy(busy) {
  state.busy = busy;
  els.submitBtn.disabled = busy;
  els.submitBtn.style.opacity = busy ? '0.72' : '';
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
  els.identifierInput.placeholder = isEmail ? 'E-mail institucional' : 'Número de telemóvel';
  els.identifierInput.autocomplete = isEmail ? 'username' : 'tel';
  els.identifierInput.value = '';
  clearMessages();
}

function setMode(mode) {
  state.mode = mode;
  const isLogin = mode === 'login';
  const isFirstAccess = mode === 'first-access';
  const isOwnerSetup = mode === 'setup-owner';
  const isOtpRequest = mode === 'otp-request';
  const isOtpVerify = mode === 'otp-verify';

  if (isOwnerSetup) {
    els.heading.textContent = 'Configurar conta de Administrador';
    els.submitBtn.textContent = 'Criar conta de Administrador';
    els.identifierInput.value = state.ownerEmail || '';
    els.identifierInput.readOnly = Boolean(state.ownerEmail);
    els.passwordInput.placeholder = 'Código de acesso (mín. 4 caracteres)';
    els.passwordInput.autocomplete = 'new-password';
    els.switchPrompt.textContent = 'Primeiro acesso reservado ao Controlador Geral.';
    els.switchModeBtn.hidden = true;
  } else if (isFirstAccess) {
    els.heading.textContent = 'Primeiro acesso — crie o seu código';
    els.submitBtn.textContent = 'Guardar código e entrar';
    els.identifierInput.readOnly = true;
    els.passwordInput.value = '';
    els.passwordInput.placeholder = 'Novo código (mín. 4 caracteres)';
    els.passwordInput.autocomplete = 'new-password';
    if (els.confirmPasswordInput) els.confirmPasswordInput.value = '';
    els.switchPrompt.textContent = 'Já tem um código definido?';
    els.switchModeBtn.textContent = 'Voltar ao login';
    els.switchModeBtn.hidden = false;
  } else if (isOtpRequest) {
    els.heading.textContent = 'Recuperar código de acesso';
    els.submitBtn.textContent = 'Enviar código OTP';
    els.identifierInput.readOnly = false;
    els.switchPrompt.textContent = 'Lembrou-se do código?';
    els.switchModeBtn.textContent = 'Voltar ao login';
    els.switchModeBtn.hidden = false;
  } else if (isOtpVerify) {
    els.heading.textContent = 'Definir novo código de acesso';
    els.submitBtn.textContent = 'Confirmar OTP e atualizar';
    els.identifierInput.readOnly = false;
    els.passwordInput.placeholder = 'Novo código (mín. 4 caracteres)';
    els.passwordInput.autocomplete = 'new-password';
    els.switchPrompt.textContent = '';
    els.switchModeBtn.textContent = 'Voltar ao login';
    els.switchModeBtn.hidden = false;
  } else {
    els.heading.textContent = 'Inicie sessão na sua conta!';
    els.submitBtn.textContent = 'Entrar';
    els.identifierInput.readOnly = false;
    els.passwordInput.placeholder = 'Código de acesso (deixe vazio no 1.º acesso)';
    els.passwordInput.autocomplete = 'current-password';
    els.switchPrompt.textContent = 'As contas são criadas exclusivamente por Controlador Geral, Administrador ou IT / Software.';
    els.switchModeBtn.hidden = true;
  }

  if (isOwnerSetup || isOtpRequest || isOtpVerify) {
    setMethod('email');
    if (isOwnerSetup && state.ownerEmail) {
      els.identifierInput.value = state.ownerEmail;
    }
  }

  if (els.tabsWrap) {
    els.tabsWrap.hidden = !isLogin;
  }
  els.nameField.hidden = !isOwnerSetup;
  if (els.surnameField) els.surnameField.hidden = !isOwnerSetup;
  if (els.phoneExtraField) els.phoneExtraField.hidden = !isOwnerSetup;
  if (els.otpField) els.otpField.hidden = !isOtpVerify;
  if (els.passwordField) els.passwordField.hidden = isOtpRequest;
  if (els.confirmPasswordField) els.confirmPasswordField.hidden = !isFirstAccess;
  els.forgotRow.hidden = !isLogin;

  clearMessages();
  if (isOwnerSetup) {
    showStatus('info', 'Primeiro acesso: escolha o seu código (mín. 4 caracteres) para ativar o perfil Controlador Geral.');
  } else if (isFirstAccess) {
    showStatus('info', 'Primeiro acesso detetado! Defina o seu código pessoal (mín. 4 caracteres) para entrar.');
  }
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

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'GSTech',
    },
    body: JSON.stringify(body),
  });
  let payload = {};
  try {
    payload = await res.json();
  } catch {
    payload = {};
  }
  return { ok: res.ok, status: res.status, data: payload };
}

function openDemoWorkspace(session) {
  try {
    sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ ...session, mode: 'demo' }));
  } catch {
    // Ignore storage quota issues
  }
  window.location.href = '/dashboard';
}

async function handleFormSubmit(e) {
  e.preventDefault();
  if (state.busy) return;
  clearMessages();

  const nome = els.nameInput ? els.nameInput.value.trim() : '';
  const apelido = els.surnameInput ? els.surnameInput.value.trim() : '';
  const telemovel = els.phoneExtraInput ? els.phoneExtraInput.value.trim() : '';
  const identifier = els.identifierInput.value.trim();
  const otp = els.otpInput ? els.otpInput.value.trim() : '';
  const password = els.passwordInput.value;

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(identifier);
  let valid = true;

  if (state.mode === 'setup-owner' && nome.length < 2) {
    els.errName.textContent = 'Introduza o seu nome.';
    els.nameInput.classList.add('is-invalid');
    valid = false;
  }

  if ((state.mode === 'login' || state.mode === 'first-access') && state.method === 'phone') {
    const digits = identifier.replace(/\D/g, '');
    if (digits.length < 7) {
      els.errIdentifier.textContent = 'Introduza um número de telemóvel válido.';
      els.identifierInput.classList.add('is-invalid');
      valid = false;
    }
  } else if (!isEmailValid) {
    els.errIdentifier.textContent = 'Introduza um e-mail institucional válido.';
    els.identifierInput.classList.add('is-invalid');
    valid = false;
  }

  if (state.mode === 'otp-verify' && !/^\d{6}$/.test(otp)) {
    if (els.errOtp) els.errOtp.textContent = 'Introduza o código OTP de 6 dígitos.';
    if (els.otpInput) els.otpInput.classList.add('is-invalid');
    valid = false;
  }

  const confirmPassword = els.confirmPasswordInput ? els.confirmPasswordInput.value : '';
  if (state.mode === 'first-access') {
    if (!password || password.length < 4) {
      els.errPassword.textContent = 'O código deve ter pelo menos 4 caracteres.';
      els.passwordInput.classList.add('is-invalid');
      valid = false;
    } else if (password !== confirmPassword) {
      if (els.errConfirmPassword) els.errConfirmPassword.textContent = 'Os códigos não coincidem.';
      if (els.confirmPasswordInput) els.confirmPasswordInput.classList.add('is-invalid');
      valid = false;
    }
  } else if (state.mode !== 'otp-request' && state.mode !== 'login') {
    if (!password || password.length < 4) {
      els.errPassword.textContent = 'O código deve ter pelo menos 4 caracteres.';
      els.passwordInput.classList.add('is-invalid');
      valid = false;
    }
  } else if (state.mode === 'login' && password.length > 0 && password.length < 4) {
    els.errPassword.textContent = 'O código deve ter pelo menos 4 caracteres (ou deixe vazio no 1.º acesso).';
    els.passwordInput.classList.add('is-invalid');
    valid = false;
  }

  if (!valid) return;

  // Demo mode only when DATABASE_URL is not configured yet
  if (!state.dbConnected) {
    showStatus('success', 'Sessão de demonstração iniciada. A abrir painel...');
    setTimeout(() => {
      openDemoWorkspace({
        name: identifier.includes('@')
          ? identifier.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
          : 'Utilizador GSTech',
        identifier,
        role: 'Controlador Geral (Demo)',
      });
    }, 450);
    return;
  }

  setBusy(true);
  try {
    if (state.mode === 'setup-owner') {
      const { ok, data } = await apiPost('/api/auth/setup-owner', {
        email: identifier,
        password,
        nome,
        apelido,
        telemovel,
      });
      if (!ok || !data.ok) {
        showStatus('error', data.error || 'Não foi possível criar a conta de Administrador.');
        return;
      }
      showStatus('success', 'Conta de Administrador criada! A entrar...');
      setTimeout(() => { window.location.href = '/dashboard'; }, 450);
      return;
    }

    if (state.mode === 'otp-request') {
      const { ok, data } = await apiPost('/api/auth/otp/request', { email: identifier });
      if (!ok || !data.ok) {
        showStatus('error', data.error || 'Não foi possível gerar o código OTP.');
        return;
      }
      setMode('otp-verify');
      els.identifierInput.value = identifier;
      showStatus('info', data.message || 'Se o e-mail existir, foi gerado um código OTP válido por 10 minutos.');
      return;
    }

    if (state.mode === 'otp-verify') {
      const { ok, data } = await apiPost('/api/auth/otp/verify', {
        email: identifier,
        otp,
        newPassword: password,
      });
      if (!ok || !data.ok) {
        showStatus('error', data.error || 'Código OTP inválido ou expirado.');
        return;
      }
      setMode('login');
      els.identifierInput.value = identifier;
      showStatus('success', data.message || 'Código atualizado! Inicie sessão agora.');
      return;
    }

    if (state.mode === 'first-access') {
      const { ok, data } = await apiPost('/api/auth/first-access/set-password', {
        method: state.method,
        identifier,
        email: state.method === 'email' ? identifier : undefined,
        telemovel: state.method === 'phone' ? identifier : undefined,
        password,
        confirmPassword,
      });
      if (!ok || !data.ok) {
        showStatus('error', data.error || 'Não foi possível definir o código inicial.');
        return;
      }
      try {
        sessionStorage.removeItem(DEMO_STORAGE_KEY);
      } catch {
        // Ignore storage restrictions
      }
      showStatus('success', 'Código criado com sucesso! A abrir painel...');
      setTimeout(() => { window.location.href = '/dashboard'; }, 350);
      return;
    }

    // Standard login (institutional email OR phone number + code, or empty code on first access)
    const { ok, data } = await apiPost('/api/auth/login', {
      method: state.method,
      identifier,
      email: state.method === 'email' ? identifier : undefined,
      telemovel: state.method === 'phone' ? identifier : undefined,
      password,
    });
    if (data && data.needsFirstPassword) {
      const savedIdentifier = identifier;
      setMode('first-access');
      els.identifierInput.value = savedIdentifier;
      els.passwordInput.focus();
      return;
    }
    if (!ok || !data.ok) {
      showStatus('error', data.error || 'Credenciais ou código incorretos.');
      els.passwordInput.classList.add('is-invalid');
      return;
    }

    try {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // Ignore storage restrictions
    }
    showStatus('success', 'Sessão iniciada. A abrir painel...');
    setTimeout(() => { window.location.href = '/dashboard'; }, 350);
  } catch {
    showStatus('error', 'Falha de ligação ao servidor. Tente novamente.');
  } finally {
    setBusy(false);
  }
}

// Bind events
els.tabEmail.addEventListener('click', () => setMethod('email'));
els.tabPhone.addEventListener('click', () => setMethod('phone'));
els.switchModeBtn.addEventListener('click', () => setMode('login'));
els.form.addEventListener('submit', handleFormSubmit);

els.togglePw.addEventListener('click', () => {
  const isPassword = els.passwordInput.type === 'password';
  els.passwordInput.type = isPassword ? 'text' : 'password';
  els.togglePw.innerHTML = isPassword ? ICONS.eyeOff : ICONS.eyeOpen;
  els.togglePw.setAttribute('aria-label', isPassword ? 'Ocultar código de acesso' : 'Mostrar código de acesso');
});

if (els.firstAccessBtn) {
  els.firstAccessBtn.addEventListener('click', () => {
    els.passwordInput.value = '';
    clearMessages();
    showStatus('info', 'Introduza o seu e-mail institucional ou telemóvel e clique em Entrar (com o código vazio) para criar o seu código pessoal.');
    els.identifierInput.focus();
  });
}

els.forgotBtn.addEventListener('click', () => {
  clearMessages();
  if (!state.dbConnected) {
    showStatus('info', 'Peça ao Administrador para redefinir o seu código no painel interno.');
    return;
  }
  setMode('otp-request');
});

if (els.demoFillBtn) {
  els.demoFillBtn.addEventListener('click', () => {
    setMode('login');
    setMethod('email');
    els.identifierInput.value = 'admin@gstech.com';
    els.passwordInput.value = '2026';
    clearMessages();
    showStatus('info', 'Modo demonstração preenchido. Clique em Entrar.');
  });
}

els.dots.forEach((dot) => {
  dot.addEventListener('click', () => {
    setSlide(Number(dot.dataset.slide));
    restartAutoSlide();
  });
});

// Check live PostgreSQL auth status and existing session on boot
async function initAuthStatus() {
  try {
    const res = await fetch('/api/auth/status', { credentials: 'include' });
    const data = await res.json();
    state.dbConfigured = Boolean(data.dbConfigured);
    state.dbConnected = Boolean(data.dbConnected);
    state.needsOwnerSetup = Boolean(data.needsOwnerSetup);
    state.ownerEmail = data.ownerEmail || '';

    if (state.dbConnected) {
      if (els.demoHint) els.demoHint.hidden = true;
      const meRes = await fetch('/api/auth/me', { credentials: 'include' });
      if (meRes.ok) {
        const meData = await meRes.json();
        if (meData && meData.ok && meData.user) {
          window.location.href = '/dashboard';
          return;
        }
      }
      if (state.needsOwnerSetup) {
        setMode('setup-owner');
        return;
      }
      setMode('login');
      return;
    }

    if (els.demoHint) els.demoHint.hidden = false;
    setMode('login');
  } catch {
    if (els.demoHint) els.demoHint.hidden = false;
    setMode('login');
  }
}

initAuthStatus();

let slideTimer = setInterval(() => setSlide(state.slideIndex + 1), 5200);
function restartAutoSlide() {
  clearInterval(slideTimer);
  slideTimer = setInterval(() => setSlide(state.slideIndex + 1), 5200);
}
