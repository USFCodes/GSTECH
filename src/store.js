'use strict';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const contacts = [];
const subscribers = new Set();
let sequence = 1001;

function cleanString(value, maxLen) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function validateContact(payload = {}) {
  const name = cleanString(payload.name, 120);
  const email = cleanString(payload.email, 160).toLowerCase();
  const phone = cleanString(payload.phone, 40);
  const company = cleanString(payload.company, 120);
  const service = cleanString(payload.service, 100);
  const message = cleanString(payload.message, 2000);

  const errors = {};

  if (name.length < 2) {
    errors.name = 'Informe o seu nome completo.';
  }
  if (!EMAIL_RE.test(email)) {
    errors.email = 'Informe um endereço de e-mail válido.';
  }
  if (phone && phone.replace(/\D/g, '').length < 6) {
    errors.phone = 'Informe um número de telefone válido.';
  }
  if (!service) {
    errors.service = 'Selecione o serviço ou plano desejado.';
  }
  if (message.length < 10) {
    errors.message = 'Descreva brevemente a sua necessidade (mínimo 10 caracteres).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: { name, email, phone, company, service, message },
  };
}

function saveContact(data) {
  const id = `GST-${sequence++}`;
  const entry = {
    id,
    ...data,
    createdAt: new Date().toISOString(),
  };
  contacts.push(entry);
  return entry;
}

function saveNewsletter(rawEmail) {
  const email = cleanString(rawEmail, 160).toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return { ok: false, status: 400, error: 'Informe um endereço de e-mail válido.' };
  }
  if (subscribers.has(email)) {
    return {
      ok: true,
      duplicate: true,
      message: 'Este e-mail já está inscrito nas novidades da GSTech.',
    };
  }
  subscribers.add(email);
  return {
    ok: true,
    duplicate: false,
    message: 'Inscrição confirmada. Obrigado por acompanhar a GSTech.',
  };
}

module.exports = {
  validateContact,
  saveContact,
  saveNewsletter,
};
