// Dados iniciais e armazenamento local para o modo demonstração do Painel do Owner GSTech

import { COMPANY, GALLERY_PHOTOS, SERVICES } from './data.js';

export const DEMO_SESSION_KEY = 'gstech_demo_session';
export const DEMO_DATA_KEY = 'gstech_owner_demo_data_v3';

export function buildInitialDemoData() {
  const now = Date.now();
  return {
    services: SERVICES.map((s) => ({
      id: s.id,
      number: s.number,
      category: s.category,
      title: s.title,
      shortDesc: s.shortDesc,
      fullDesc: s.fullDesc,
      deliverables: [...s.deliverables],
      timeline: s.featuredWide ? '4 a 8 semanas' : '2 a 4 semanas',
      priceHint: s.category === 'Consultoria' ? 'Sob diagnóstico' : 'Sob orçamento',
      image: s.image || '',
      imageAlt: s.imageAlt || s.title,
      featuredWide: Boolean(s.featuredWide),
      status: 'Publicado',
    })),
    gallery: GALLERY_PHOTOS.map((p) => ({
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
    })),
    notifications: [
      {
        id: 'msg-demo-1',
        type: 'contact',
        title: 'Nova mensagem de Carlos Mendes (Software)',
        senderName: 'Carlos Mendes',
        senderEmail: 'carlos@grupoatlantico.gw',
        senderPhone: '+245 955 123 456',
        company: 'Grupo Atlântico Distribuição',
        service: 'Sistema Web de Gestão Comercial',
        message: 'Precisamos de uma proposta para expansão do módulo de armazém e faturação eletrónica.',
        reference: 'GST-2041',
        status: 'new',
        createdAt: new Date(now - 25 * 60000).toISOString(),
      },
      {
        id: 'msg-demo-2',
        type: 'contact',
        title: 'Pedido de diagnóstico — Clínica Médica Central',
        senderName: 'Dra. Aminata Djaló',
        senderEmail: 'administracao@clinicacentral.gw',
        senderPhone: '+245 966 441 900',
        company: 'Clínica Médica Central Bissau',
        service: 'Vendas e Instalações',
        message: 'Queremos agendar manutenção preventiva semestral dos bastidores e backup em nuvem.',
        reference: 'GST-2042',
        status: 'new',
        createdAt: new Date(now - 2 * 3600000).toISOString(),
      },
      {
        id: 'msg-demo-3',
        type: 'newsletter',
        title: 'Nova inscrição na newsletter: mario@solaris.gw',
        senderName: 'Newsletter',
        senderEmail: 'mario@solaris.gw',
        senderPhone: '',
        company: 'Solaris Energia',
        service: 'Newsletter',
        message: 'O endereço mario@solaris.gw subscreveu as novidades da GSTech.',
        reference: 'NEWS-301',
        status: 'read',
        createdAt: new Date(now - 26 * 3600000).toISOString(),
      },
      {
        id: 'msg-demo-4',
        type: 'system',
        title: 'Backup semanal validado com sucesso',
        senderName: 'Sistema GSTech',
        senderEmail: '',
        senderPhone: '',
        company: 'GSTech',
        service: 'Aviso Interno',
        message: 'Todas as rotinas de cópia de segurança dos projetos ativos foram confirmadas.',
        reference: 'SYS-104',
        status: 'replied',
        createdAt: new Date(now - 48 * 3600000).toISOString(),
      },
    ],
    staff: [],
    activities: [],
    company: {
      ...COMPANY,
      announcementTitle: 'Operação GSTech 2026 em curso',
      announcementBody:
        'Publique novos serviços manualmente, organize fotos por ano na Galeria e acompanhe todas as mensagens recebidas pelo site num único painel.',
    },
  };
}

export function loadDemoData() {
  try {
    const raw = localStorage.getItem(DEMO_DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.services) && Array.isArray(parsed.gallery)) {
        return parsed;
      }
    }
  } catch {
    // Fallback to fresh seed
  }
  const fresh = buildInitialDemoData();
  saveDemoData(fresh);
  return fresh;
}

export function saveDemoData(data) {
  try {
    localStorage.setItem(DEMO_DATA_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage limits
  }
}

export function getDemoSession() {
  try {
    const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.name && parsed.identifier ? parsed : null;
  } catch {
    return null;
  }
}

export function clearDemoSession() {
  try {
    sessionStorage.removeItem(DEMO_SESSION_KEY);
  } catch {
    // Ignore
  }
}
