'use strict';

const express = require('express');
const path = require('path');
const { validateContact, saveContact, saveNewsletter } = require('./src/store');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

// Security headers & JSON body parsing
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '32kb' }));

// API Routes
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'GSTech' });
});

app.post('/api/contact', (req, res) => {
  const result = validateContact(req.body);
  if (!result.valid) {
    return res.status(400).json({
      ok: false,
      error: 'Verifique os campos destacados antes de enviar.',
      errors: result.errors,
    });
  }

  const saved = saveContact(result.data);
  return res.status(201).json({
    ok: true,
    reference: saved.id,
    message: `Pedido recebido com sucesso. Referência: ${saved.id}. A nossa equipa responderá em até 1 dia útil.`,
  });
});

app.post('/api/newsletter', (req, res) => {
  const email = req.body && req.body.email;
  const result = saveNewsletter(email);
  if (!result.ok) {
    return res.status(result.status || 400).json({ ok: false, error: result.error });
  }
  return res.status(result.duplicate ? 200 : 201).json(result);
});

// Redirects for legacy .html URLs
const legacyRedirects = {
  '/index.html': '/',
  '/about.html': '/sobre',
  '/services.html': '/servicos',
  '/single-service.html': '/servicos',
  '/project.html': '/projetos',
  '/project-details.html': '/projetos',
  '/pricing.html': '/planos',
  '/blog.html': '/galerias',
  '/single-post.html': '/galerias',
  '/blog': '/galerias',
  '/faq.html': '/faq',
  '/contact.html': '/contato',
};

Object.entries(legacyRedirects).forEach(([from, to]) => {
  app.get(from, (req, res) => res.redirect(301, to));
});

// Clean Page Routes
const pageRoutes = {
  '/': 'index.html',
  '/sobre': 'sobre.html',
  '/servicos': 'servicos.html',
  '/projetos': 'projetos.html',
  '/planos': 'planos.html',
  '/galerias': 'galerias.html',
  '/faq': 'faq.html',
  '/contato': 'contato.html',
};

Object.entries(pageRoutes).forEach(([route, file]) => {
  app.get(route, (req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, file));
  });
});

// Public Static Assets (CSS, JS, Images)
app.use(express.static(PUBLIC_DIR, {
  extensions: ['html'],
  dotfiles: 'ignore',
}));

// Error handler for malformed JSON
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Formato de dados inválido.' });
  }
  return next(err);
});

// 404 Fallback
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'Rota não encontrada.' });
  }
  return res.status(404).sendFile(path.join(PUBLIC_DIR, '404.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`GSTech server running at http://${HOST}:${PORT}`);
});
