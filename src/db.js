'use strict';

const { Pool } = require('pg');
const { SEED_SERVICOS } = require('./seed-servicos');

const DEFAULT_CARGOS = [
  {
    nome: 'Controlador Geral',
    codigo: 'owner',
    descricao: 'Acesso total à administração, configurações, equipa e operações da GSTech.',
    nivel_acesso: 100,
  },
  {
    nome: 'Administrador',
    codigo: 'admin',
    descricao: 'Gestão operacional de serviços, planos, projetos, galerias e pedidos.',
    nivel_acesso: 80,
  },
  {
    nome: 'IT / Software',
    codigo: 'it',
    descricao: 'Equipa técnica de desenvolvimento, infraestrutura e suporte de sistemas.',
    nivel_acesso: 60,
  },
  {
    nome: 'Designer',
    codigo: 'designer',
    descricao: 'Criação visual, marketing digital, identidade de marca e materiais gráficos.',
    nivel_acesso: 50,
  },
  {
    nome: 'Técnico',
    codigo: 'tecnico',
    descricao: 'Instalações Starlink, CCTV, manutenção preventiva e reparação de equipamentos.',
    nivel_acesso: 50,
  },
  {
    nome: 'Secretaria',
    codigo: 'secretaria',
    descricao: 'Atendimento, agendamento e acompanhamento administrativo de clientes.',
    nivel_acesso: 40,
  },
  {
    nome: 'Tesouraria',
    codigo: 'tesouraria',
    descricao: 'Controlo financeiro, faturação e validação de pagamentos.',
    nivel_acesso: 40,
  },
  {
    nome: 'Cliente',
    codigo: 'cliente',
    descricao: 'Conta de cliente com acesso ao acompanhamento de pedidos e serviços.',
    nivel_acesso: 10,
  },
];

let pool = null;
let initPromise = null;

function getDatabaseUrl() {
  return String(process.env.DATABASE_URL || '').trim();
}

function isDatabaseConfigured() {
  return Boolean(getDatabaseUrl());
}

function getPool() {
  const connectionString = getDatabaseUrl();
  if (!connectionString) return null;
  if (pool) return pool;

  const isLocal = /@(?:localhost|127\.0\.0\.1)(?::|\/)/i.test(connectionString);
  pool = new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: true },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  pool.on('error', (err) => {
    console.error('[db] Unexpected idle client error:', err.message);
  });

  return pool;
}

async function query(text, params = []) {
  const db = getPool();
  if (!db) {
    throw new Error('DATABASE_URL não está configurada.');
  }
  return db.query(text, params);
}

async function withTransaction(fn) {
  const db = getPool();
  if (!db) {
    throw new Error('DATABASE_URL não está configurada.');
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function ensureSchema() {
  if (!isDatabaseConfigured()) return false;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const client = await getPool().connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS usuarios_cargos (
          id BIGSERIAL PRIMARY KEY,
          nome VARCHAR(100) NOT NULL,
          codigo VARCHAR(50) NOT NULL UNIQUE,
          descricao TEXT,
          nivel_acesso INTEGER NOT NULL DEFAULT 1,
          ativo BOOLEAN NOT NULL DEFAULT TRUE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS usuarios (
          id BIGSERIAL PRIMARY KEY,
          email VARCHAR(255) NOT NULL UNIQUE,
          senha TEXT,
          precisa_definir_senha BOOLEAN NOT NULL DEFAULT FALSE,
          otp TEXT,
          otp_expiry TIMESTAMPTZ,
          ativo BOOLEAN NOT NULL DEFAULT TRUE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        ALTER TABLE usuarios
        ALTER COLUMN senha DROP NOT NULL;
      `);

      await client.query(`
        ALTER TABLE usuarios
        ADD COLUMN IF NOT EXISTS precisa_definir_senha BOOLEAN NOT NULL DEFAULT FALSE;
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS usuarios_entidades (
          id BIGSERIAL PRIMARY KEY,
          usuario_id BIGINT NOT NULL UNIQUE REFERENCES usuarios(id) ON DELETE CASCADE,
          cargo_id BIGINT REFERENCES usuarios_cargos(id) ON DELETE SET NULL,
          nome VARCHAR(120) NOT NULL,
          apelido VARCHAR(120) DEFAULT '',
          telemovel VARCHAR(40) DEFAULT '',
          nacionalidade VARCHAR(80) DEFAULT '',
          d_nascimento DATE,
          d_admissao DATE,
          anos_de_experiencia INTEGER NOT NULL DEFAULT 0 CHECK (anos_de_experiencia >= 0),
          nivel_escolar VARCHAR(100) DEFAULT '',
          foto_url TEXT DEFAULT '',
          notas TEXT DEFAULT '',
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        ALTER TABLE usuarios_entidades
        ADD COLUMN IF NOT EXISTS notas TEXT DEFAULT '';
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS usuarios_sessoes (
          id UUID PRIMARY KEY,
          usuario_id BIGINT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          expira_em TIMESTAMPTZ NOT NULL,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_usuarios_sessoes_usuario_id ON usuarios_sessoes(usuario_id);
        CREATE INDEX IF NOT EXISTS idx_usuarios_sessoes_expira_em ON usuarios_sessoes(expira_em);
        CREATE INDEX IF NOT EXISTS idx_usuarios_entidades_cargo_id ON usuarios_entidades(cargo_id);
      `);

      for (const cargo of DEFAULT_CARGOS) {
        await client.query(
          `INSERT INTO usuarios_cargos (nome, codigo, descricao, nivel_acesso)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (codigo) DO NOTHING`,
          [cargo.nome, cargo.codigo, cargo.descricao, cargo.nivel_acesso]
        );
      }

      // Company & Public Site Configuration Tables
      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_info (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          nome_empresa VARCHAR(120) NOT NULL DEFAULT 'GSTech',
          email_comercial VARCHAR(160) DEFAULT '',
          telefone_principal VARCHAR(50) DEFAULT '',
          telefone_secundario VARCHAR(50) DEFAULT '',
          endereco VARCHAR(220) DEFAULT '',
          cidade VARCHAR(100) DEFAULT '',
          pais VARCHAR(100) DEFAULT '',
          horario VARCHAR(140) DEFAULT '',
          descricao_slogan VARCHAR(260) DEFAULT '',
          aviso_titulo VARCHAR(180) DEFAULT '',
          aviso_texto TEXT DEFAULT '',
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_metricas (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          projetos_entregues VARCHAR(40) NOT NULL DEFAULT '120+',
          indice_retencao VARCHAR(40) NOT NULL DEFAULT '98%',
          anos_em_ti VARCHAR(40) NOT NULL DEFAULT '12 anos',
          clientes_atendidos VARCHAR(40) NOT NULL DEFAULT '45+',
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_canais (
          id BIGSERIAL PRIMARY KEY,
          tipo VARCHAR(40) NOT NULL DEFAULT 'outro',
          nome VARCHAR(100) NOT NULL,
          valor VARCHAR(300) NOT NULL,
          ordem INTEGER NOT NULL DEFAULT 0,
          ativo BOOLEAN NOT NULL DEFAULT TRUE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_testemunhas (
          id BIGSERIAL PRIMARY KEY,
          autor_nome VARCHAR(120) NOT NULL,
          autor_cargo VARCHAR(140) DEFAULT '',
          empresa VARCHAR(160) DEFAULT '',
          localizacao VARCHAR(120) DEFAULT 'Bissau, Guiné-Bissau',
          texto TEXT NOT NULL,
          avaliacao INTEGER NOT NULL DEFAULT 5 CHECK (avaliacao BETWEEN 1 AND 5),
          foto_url TEXT DEFAULT '',
          ordem INTEGER NOT NULL DEFAULT 0,
          ativo BOOLEAN NOT NULL DEFAULT TRUE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(
        `INSERT INTO admin_info (
           id, nome_empresa, email_comercial, telefone_principal, telefone_secundario,
           endereco, cidade, pais, horario, descricao_slogan, aviso_titulo, aviso_texto
         )
         VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [
          'GSTech',
          'comercial@gstech.com',
          '+245 955 236 562',
          '+245 969 196 333',
          'Av. Amílcar Cabral, Centro Empresarial, Bissau',
          'Bissau',
          'Guiné-Bissau',
          'Segunda a Sexta · 08:30 – 18:00',
          'Engenharia de Software, Infraestrutura & Consultoria Tecnológica',
          'Operação GSTech 2026 em curso',
          'Publique novos serviços manualmente, organize fotos por ano na Galeria e acompanhe todas as mensagens recebidas pelo site num único painel.',
        ]
      );

      await client.query(
        `INSERT INTO admin_metricas (id, projetos_entregues, indice_retencao, anos_em_ti, clientes_atendidos)
         VALUES (1, $1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        ['120+', '98%', '12 anos', '45+']
      );

      const canaisCount = await client.query('SELECT COUNT(*)::int AS total FROM admin_canais');
      if ((canaisCount.rows[0] ? canaisCount.rows[0].total : 0) === 0) {
        const defaultCanais = [
          ['whatsapp', 'WhatsApp Comercial', 'https://wa.me/245969196333', 1],
          ['facebook', 'Facebook Oficial', 'https://facebook.com/gsticgw', 2],
          ['telefone', 'Telefone Principal', 'tel:+245955236562', 3],
          ['email', 'E-mail Comercial', 'mailto:comercial@gstech.com', 4],
        ];
        for (const [tipo, nome, valor, ordem] of defaultCanais) {
          await client.query(
            `INSERT INTO admin_canais (tipo, nome, valor, ordem, ativo)
             VALUES ($1, $2, $3, $4, TRUE)`,
            [tipo, nome, valor, ordem]
          );
        }
      }

      const testCount = await client.query('SELECT COUNT(*)::int AS total FROM admin_testemunhas');
      if ((testCount.rows[0] ? testCount.rows[0].total : 0) === 0) {
        const defaultTestemunhas = [
          [
            'Dr. Rui',
            'Diretor',
            'Ministério das Finanças',
            'Bissau, Guiné-Bissau',
            'A GSTech trouxe rigor técnico e clareza aos nossos processos digitais. Hoje acompanhamos relatórios e fluxos administrativos com muito mais rapidez, segurança e previsibilidade.',
            5,
            '/assets/aistudio/image_460ed9f3.png',
            1,
          ],
          [
            'Eng. Amadu Djaló',
            'Diretor',
            'Instituto Marítimo Portuário (IMP)',
            'Bissau, Guiné-Bissau',
            'Antes enfrentávamos interrupções frequentes na rede e dificuldade em consolidar dados operacionais. Depois da modernização conduzida pela GSTech, os nossos sistemas mantiveram-se estáveis o ano inteiro.',
            5,
            '/assets/aistudio/image_66ed6d8f.png',
            2,
          ],
          [
            'Dr. Mário Fernandes',
            'Presidente',
            'Câmara Municipal de Bissau',
            'Bissau, Guiné-Bissau',
            'Uma equipa objetiva, pontual e comprometida com prazos. O trabalho de digitalização e suporte técnico aproximou os serviços municipais dos cidadãos e simplificou a gestão diária.',
            5,
            '/assets/aistudio/image_4021080b.png',
            3,
          ],
        ];
        for (const row of defaultTestemunhas) {
          await client.query(
            `INSERT INTO admin_testemunhas (
               autor_nome, autor_cargo, empresa, localizacao, texto, avaliacao, foto_url, ordem, ativo
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)`,
            row
          );
        }
      }

      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_memorias (
          id BIGSERIAL PRIMARY KEY,
          ano INTEGER NOT NULL CHECK (ano BETWEEN 1990 AND 2100),
          data_publicacao DATE NOT NULL,
          titulo VARCHAR(160) NOT NULL,
          tipo VARCHAR(60) NOT NULL DEFAULT 'Evento',
          localizacao VARCHAR(120) NOT NULL DEFAULT 'Bissau, Guiné-Bissau',
          descricao TEXT NOT NULL,
          foto_url TEXT NOT NULL DEFAULT '',
          texto_alternativo VARCHAR(220) DEFAULT '',
          estado VARCHAR(20) NOT NULL DEFAULT 'Publicado' CHECK (estado IN ('Publicado', 'Rascunho')),
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_admin_memorias_ano_data
        ON admin_memorias(ano DESC, data_publicacao DESC, id DESC);
      `);

      const memoriasCount = await client.query('SELECT COUNT(*)::int AS total FROM admin_memorias');
      if ((memoriasCount.rows[0] ? memoriasCount.rows[0].total : 0) === 0) {
        const defaultMemorias = [
          [
            2026,
            '2026-03-15',
            'Reunião de Arquitetura de Software',
            'Equipa',
            'Bissau',
            'Planeamento técnico e alinhamento de entregas para novos projetos empresariais de 2026.',
            '/images/hero-office.jpg',
            'Equipa da GSTech reunida em sala de planeamento de software em 2026',
          ],
          [
            2026,
            '2026-01-20',
            'Sessão de Estratégia Digital',
            'Evento',
            'Bissau',
            'Revisão de campanhas, portais institucionais e metas de crescimento junto aos clientes.',
            '/images/service-marketing.jpg',
            'Consultoras analisando projetos digitais em tablet em 2026',
          ],
          [
            2025,
            '2025-10-12',
            'Modernização de Sala de Servidores',
            'Infraestrutura',
            'Bissau',
            'Organização de cabeamento estruturado e ativação de bastidor redundante em cliente corporativo.',
            '/images/service-infra.jpg',
            'Bastidores e rede estruturada concluída pela GSTech em 2025',
          ],
          [
            2025,
            '2025-06-18',
            'Entrega de Plataforma Web',
            'Projeto Entregue',
            'Bissau',
            'Testes finais e validação de sistema de gestão comercial desenvolvido pela equipa GSTech.',
            '/images/service-software.jpg',
            'Desenvolvedor trabalhando na entrega de sistema web em 2025',
          ],
          [
            2024,
            '2024-11-22',
            'Encontro Anual da Equipa GSTech',
            'Equipa',
            'Bissau',
            'Balanço anual de projetos entregues e definição das metas de infraestrutura e atendimento.',
            '/images/about-team.jpg',
            'Equipa de liderança da GSTech em encontro de 2024',
          ],
          [
            2024,
            '2024-08-14',
            'Expansão do Atendimento Corporativo',
            'Institucional',
            'Bissau',
            'Marco de ampliação dos serviços de suporte técnico e consultoria para empresas locais.',
            '/images/cta-banner.jpg',
            'Vista arquitetónica marcando a expansão da GSTech em 2024',
          ],
        ];
        for (const row of defaultMemorias) {
          await client.query(
            `INSERT INTO admin_memorias (
               ano, data_publicacao, titulo, tipo, localizacao, descricao, foto_url, texto_alternativo, estado
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Publicado')`,
            row
          );
        }
      }

      // Projects Table (public /projetos page + home showcase + Dashboard management)
      await client.query(`
        CREATE TABLE IF NOT EXISTS projetos (
          id BIGSERIAL PRIMARY KEY,
          slug VARCHAR(80) UNIQUE,
          nome VARCHAR(120) NOT NULL,
          titulo VARCHAR(180) NOT NULL,
          categoria VARCHAR(80) NOT NULL DEFAULT 'Software',
          estado VARCHAR(20) NOT NULL DEFAULT 'Publicado' CHECK (estado IN ('Publicado', 'Em curso', 'Rascunho')),
          ano INTEGER NOT NULL DEFAULT 2026 CHECK (ano BETWEEN 1990 AND 2100),
          cliente VARCHAR(160) DEFAULT '',
          resumo TEXT DEFAULT '',
          desafio TEXT DEFAULT '',
          solucao TEXT DEFAULT '',
          resultados JSONB NOT NULL DEFAULT '[]'::jsonb,
          link_url VARCHAR(500) DEFAULT '',
          link_label VARCHAR(100) DEFAULT '',
          foto_url TEXT DEFAULT '',
          foto_alt VARCHAR(220) DEFAULT '',
          ordem INTEGER NOT NULL DEFAULT 0,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_projetos_ordem_ano
        ON projetos(ordem ASC, ano DESC, id DESC);
      `);

      const projetosCount = await client.query('SELECT COUNT(*)::int AS total FROM projetos');
      if ((projetosCount.rows[0] ? projetosCount.rows[0].total : 0) === 0) {
        const defaultProjetos = [
          {
            slug: 'future-se',
            nome: 'Future-Se',
            titulo: 'Sistema de Gestão Escolar Online',
            categoria: 'Educação',
            estado: 'Publicado',
            ano: 2026,
            cliente: 'Escolas da Guiné-Bissau',
            resumo: 'Criado na Guiné-Bissau para escolas gerirem notas, matrículas, pautas e rotinas administrativas com facilidade e dados guardados em tempo real com segurança online.',
            desafio: 'Muitas escolas ainda dependiam de fichas em papel e folhas separadas para registar matrículas, lançar notas e fechar pautas no final de cada período.',
            solucao: 'A GSTech desenhou o Future-Se como um ecossistema educativo inteligente para gerir alunos, turmas, notas, pautas e processos administrativos num único local online e seguro.',
            resultados: [
              'Registo seguro e em tempo real de matrículas, notas e pautas escolares',
              'Gestão administrativa e pedagógica centralizada para toda a escola',
              'Acesso online protegido por perfis para direção, professores e secretaria',
            ],
            link_url: 'https://futurese.audicontabissau.gw',
            link_label: 'Abrir Future-Se',
            foto_url: '/assets/aistudio/image_6e31d10d.png',
            foto_alt: 'Ecrã inicial da plataforma de gestão escolar Future-Se',
            ordem: 1,
          },
          {
            slug: 'receita360',
            nome: 'Receita360',
            titulo: 'Gestão de Pagamentos e Taxas Municipais',
            categoria: 'Gestão Municipal',
            estado: 'Publicado',
            ano: 2026,
            cliente: 'Câmara Municipal de Bissau (CMB)',
            resumo: 'Plataforma web e mobile usada para gerir pagamentos, taxas, mercados, contribuintes e cobranças dos agentes móveis da Câmara Municipal de Bissau em tempo real.',
            desafio: 'O acompanhamento das cobranças e taxas nos mercados municipais exigia maior transparência, controlo de recibos e consolidação rápida dos pagamentos recolhidos em campo.',
            solucao: 'Desenvolvemos o Receita360 com painel web executivo sincronizado com terminais móveis dos agentes, reunindo municípios, mercados, contribuintes, tipos de receita, auditoria e relatórios analíticos.',
            resultados: [
              'Acompanhamento em tempo real das cobranças diárias e mensais dos agentes móveis',
              'Gestão centralizada de mercados, contribuintes, recibos e tipos de receita',
              'Relatórios analíticos e auditoria completa para maior rigor financeiro municipal',
            ],
            link_url: 'https://receita.audicontabissau.gw/#/dashboard',
            link_label: 'Abrir Receita360',
            foto_url: '/assets/aistudio/image_40a2f3d9.png',
            foto_alt: 'Painel de gestão municipal Receita 360 da Câmara Municipal de Bissau',
            ordem: 2,
          },
          {
            slug: 'pensador',
            nome: 'Pensador',
            titulo: 'Planeador de Recursos Empresariais (ERP)',
            categoria: 'ERP & Gestão',
            estado: 'Publicado',
            ano: 2026,
            cliente: 'Empresas e instituições',
            resumo: 'Funciona com acessos por perfil para cada equipa: tesouraria gere finanças, secretaria e recursos humanos registam rotinas, e a gerência acompanha tudo num só sistema.',
            desafio: 'Empresas operavam com dados financeiros, administrativos e de RH separados, dificultando a visão geral da direção e o controlo diário.',
            solucao: 'Criámos o Pensador para integrar cada utilizador da empresa num único ambiente seguro, com áreas próprias para tesouraria, secretaria, recursos humanos e gerência.',
            resultados: [
              'Tesouraria, secretaria e recursos humanos ligados em tempo real',
              'Gerência e direção geral com visão completa das informações da empresa',
              'Permissões separadas por cargo para proteger dados financeiros e internos',
            ],
            link_url: '',
            link_label: '',
            foto_url: '/assets/aistudio/Captura_de_ecr__2026-12-23_160136_90dc1a08.png',
            foto_alt: 'Ecrã de autenticação do sistema ERP empresarial Pensador',
            ordem: 3,
          },
          {
            slug: 'nokura',
            nome: 'NoKura',
            titulo: 'Sistema de Gestão de Dados Hospitalares',
            categoria: 'Saúde',
            estado: 'Em curso',
            ano: 2026,
            cliente: 'Hospitais em Bissau',
            resumo: 'Plataforma desenhada para gerir todos os dados de hospitais em Bissau, centralizando fichas de pacientes, consultas, registos clínicos, internamentos e administração com segurança.',
            desafio: 'Unidades hospitalares precisavam de substituir registos em papel dispersos por um sistema fiável que garantisse consulta rápida do histórico dos pacientes e melhor coordenação clínica.',
            solucao: 'O NoKura unifica a gestão administrativa e clínica de hospitais numa plataforma intuitiva, com acesso controlado por perfil para médicos, enfermeiros, receção e direção.',
            resultados: [
              'Gestão integrada de dados de pacientes, consultas, triagem e internamentos',
              'Histórico clínico organizado e acessível rapidamente pela equipa médica autorizada',
              'Controlo administrativo e estatísticas de atendimento para apoiar a gestão hospitalar',
            ],
            link_url: '',
            link_label: '',
            foto_url: '/images/project-nokura.jpg',
            foto_alt: 'Visual ilustrativo do sistema hospitalar NoKura',
            ordem: 4,
          },
          {
            slug: 'djudan-gps',
            nome: 'Djudan GPS',
            titulo: 'Aplicativo de Rastreamento de Viaturas',
            categoria: 'Mobilidade',
            estado: 'Em curso',
            ano: 2026,
            cliente: 'Empresas e proprietários',
            resumo: 'Aplicativo com enorme potencial para rastrear qualquer carro ou proprietário em qualquer parte do mundo, consultando posição atual, último local parado e detalhes completos.',
            desafio: 'Proprietários e gestores de frota precisavam de visibilidade fiável sobre a localização das viaturas, histórico de paragens e segurança em tempo real.',
            solucao: 'Desenvolvemos o Djudan GPS para permitir acompanhar qualquer viatura ou proprietário em qualquer área do mundo a partir do telemóvel ou computador.',
            resultados: [
              'Localização em tempo real em qualquer parte do mundo',
              'Consulta rápida do último local parado e percurso registado',
              'Informação completa do veículo e do proprietário numa interface clara',
            ],
            link_url: '',
            link_label: '',
            foto_url: '/images/project-djudan-gps.jpg',
            foto_alt: 'Visual ilustrativo do aplicativo de rastreamento Djudan GPS',
            ordem: 5,
          },
          {
            slug: 'inventory-max',
            nome: 'Inventory-Max',
            titulo: 'Gestão de Stock, Compras e Faturação',
            categoria: 'Stock & Vendas',
            estado: 'Publicado',
            ano: 2026,
            cliente: 'Empresas comerciais e armazéns',
            resumo: 'Sistema web concebido para controlar entradas e saídas de mercadoria, alertas de stock baixo, compras, vendas e faturação com precisão em tempo real.',
            desafio: 'Negócios comerciais sofriam com falhas de inventário, ruturas inesperadas de produtos e demora na emissão de relatórios de vendas e faturação.',
            solucao: 'O Inventory-Max organiza produtos, armazéns, fornecedores e faturação num único painel online acessível a partir de qualquer computador ou tablet.',
            resultados: [
              'Controlo em tempo real de stock, entradas, saídas e alertas de reposição',
              'Emissão rápida de faturas, histórico de vendas e resumo de caixa',
              'Relatórios claros para apoiar decisões de compra e reduzir perdas',
            ],
            link_url: 'https://soft-invcentory.gw',
            link_label: 'Abrir Inventory-Max',
            foto_url: '/images/project-inventory-max.jpg',
            foto_alt: 'Visual ilustrativo do sistema Inventory-Max de gestão de stock',
            ordem: 6,
          },
          {
            slug: 'auto-business',
            nome: 'Auto Business',
            titulo: 'Software de Gestão para o Setor Automóvel',
            categoria: 'Gestão Automóvel',
            estado: 'Em curso',
            ano: 2026,
            cliente: 'Stands, oficinas e frotas',
            resumo: 'Solução pensada para empresas e negócios do setor automóvel gerirem viaturas, clientes, serviços, stock de peças, despesas e faturação num só lugar.',
            desafio: 'Stands e oficinas acumulavam registos de viaturas, revisões e pagamentos em cadernos e ficheiros separados, dificultando o acompanhamento financeiro.',
            solucao: 'O Auto Business reúne o cadastro completo de veículos, histórico de manutenções, atendimento ao cliente e controlo financeiro numa interface simples e objetiva.',
            resultados: [
              'Gestão organizada de viaturas, histórico de serviços e ficha de clientes',
              'Controlo de peças, compras, despesas operacionais e vendas',
              'Relatórios claros de rentabilidade para acompanhar o crescimento do negócio',
            ],
            link_url: '',
            link_label: '',
            foto_url: '/images/project-pensador.jpg',
            foto_alt: 'Visual ilustrativo do software Auto Business',
            ordem: 7,
          },
        ];

        for (const p of defaultProjetos) {
          await client.query(
            `INSERT INTO projetos (
               slug, nome, titulo, categoria, estado, ano, cliente,
               resumo, desafio, solucao, resultados, link_url, link_label,
               foto_url, foto_alt, ordem
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15, $16)
             ON CONFLICT (slug) DO NOTHING`,
            [
              p.slug, p.nome, p.titulo, p.categoria, p.estado, p.ano, p.cliente,
              p.resumo, p.desafio, p.solucao, JSON.stringify(p.resultados),
              p.link_url, p.link_label, p.foto_url, p.foto_alt, p.ordem,
            ]
          );
        }
      }

      // Services Hierarchy: servicos -> servicos_sub -> servicos_valores
      await client.query(`
        CREATE TABLE IF NOT EXISTS servicos (
          id BIGSERIAL PRIMARY KEY,
          slug VARCHAR(80) UNIQUE,
          plan_group VARCHAR(80) UNIQUE,
          numero VARCHAR(10) NOT NULL DEFAULT '01',
          categoria VARCHAR(80) NOT NULL,
          titulo VARCHAR(160) NOT NULL,
          resumo_curto TEXT DEFAULT '',
          descricao_completa TEXT DEFAULT '',
          nota_planos TEXT DEFAULT '',
          entregaveis JSONB NOT NULL DEFAULT '[]'::jsonb,
          foto_url TEXT DEFAULT '',
          foto_alt VARCHAR(220) DEFAULT '',
          destaque_largo BOOLEAN NOT NULL DEFAULT FALSE,
          estado VARCHAR(20) NOT NULL DEFAULT 'Publicado' CHECK (estado IN ('Publicado', 'Rascunho')),
          ordem INTEGER NOT NULL DEFAULT 0,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS servicos_sub (
          id BIGSERIAL PRIMARY KEY,
          servico_id BIGINT NOT NULL REFERENCES servicos(id) ON DELETE CASCADE,
          slug VARCHAR(80) UNIQUE,
          numero VARCHAR(10) NOT NULL DEFAULT '01',
          titulo VARCHAR(160) NOT NULL,
          resumo_curto TEXT DEFAULT '',
          descricao_completa TEXT DEFAULT '',
          tag_resumo VARCHAR(140) DEFAULT '',
          preco_label VARCHAR(140) DEFAULT '',
          entregaveis JSONB NOT NULL DEFAULT '[]'::jsonb,
          exemplos JSONB NOT NULL DEFAULT '[]'::jsonb,
          galeria JSONB NOT NULL DEFAULT '[]'::jsonb,
          foto_url TEXT DEFAULT '',
          foto_alt VARCHAR(220) DEFAULT '',
          estado VARCHAR(20) NOT NULL DEFAULT 'Publicado' CHECK (estado IN ('Publicado', 'Rascunho')),
          ordem INTEGER NOT NULL DEFAULT 0,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS servicos_valores (
          id BIGSERIAL PRIMARY KEY,
          sub_servico_id BIGINT NOT NULL REFERENCES servicos_sub(id) ON DELETE CASCADE,
          slug VARCHAR(100) UNIQUE,
          tag VARCHAR(80) DEFAULT '',
          nome VARCHAR(120) NOT NULL,
          subtitulo TEXT DEFAULT '',
          tipo_cobranca VARCHAR(20) NOT NULL DEFAULT 'one-time' CHECK (tipo_cobranca IN ('one-time', 'recurring', 'custom')),
          preco INTEGER NOT NULL DEFAULT 0 CHECK (preco >= 0),
          preco_mensal INTEGER NOT NULL DEFAULT 0 CHECK (preco_mensal >= 0),
          preco_anual INTEGER NOT NULL DEFAULT 0 CHECK (preco_anual >= 0),
          preco_texto VARCHAR(120) DEFAULT '',
          periodo_label VARCHAR(80) DEFAULT '',
          destaque BOOLEAN NOT NULL DEFAULT FALSE,
          cta_texto VARCHAR(80) DEFAULT 'Pedir proposta',
          funcionalidades JSONB NOT NULL DEFAULT '[]'::jsonb,
          ordem INTEGER NOT NULL DEFAULT 0,
          ativo BOOLEAN NOT NULL DEFAULT TRUE,
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_servicos_ordem ON servicos(ordem ASC, id ASC);
        CREATE INDEX IF NOT EXISTS idx_servicos_sub_servico ON servicos_sub(servico_id, ordem ASC, id ASC);
        CREATE INDEX IF NOT EXISTS idx_servicos_valores_sub ON servicos_valores(sub_servico_id, ordem ASC, id ASC);
      `);

      const servicosCount = await client.query('SELECT COUNT(*)::int AS total FROM servicos');
      if ((servicosCount.rows[0] ? servicosCount.rows[0].total : 0) === 0) {
        for (const svc of SEED_SERVICOS) {
          const svcIns = await client.query(
            `INSERT INTO servicos (
               slug, plan_group, numero, categoria, titulo, resumo_curto,
               descricao_completa, nota_planos, entregaveis, foto_url, foto_alt,
               destaque_largo, estado, ordem
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14)
             ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
             RETURNING id`,
            [
              svc.slug,
              svc.plan_group,
              svc.numero,
              svc.categoria,
              svc.titulo,
              svc.resumo_curto,
              svc.descricao_completa,
              svc.nota_planos,
              JSON.stringify(svc.entregaveis || []),
              svc.foto_url || '',
              svc.foto_alt || '',
              Boolean(svc.destaque_largo),
              svc.estado || 'Publicado',
              Number(svc.ordem || 0),
            ]
          );
          const servicoId = svcIns.rows[0].id;
          for (const sub of svc.subservicos || []) {
            const subIns = await client.query(
              `INSERT INTO servicos_sub (
                 servico_id, slug, numero, titulo, resumo_curto, descricao_completa,
                 tag_resumo, preco_label, entregaveis, exemplos, galeria,
                 foto_url, foto_alt, estado, ordem
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13, $14, $15)
               ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug
               RETURNING id`,
              [
                servicoId,
                sub.slug,
                sub.numero,
                sub.titulo,
                sub.resumo_curto,
                sub.descricao_completa,
                sub.tag_resumo || '',
                sub.preco_label || '',
                JSON.stringify(sub.entregaveis || []),
                JSON.stringify(sub.exemplos || []),
                JSON.stringify(sub.galeria || []),
                sub.foto_url || '',
                sub.foto_alt || '',
                sub.estado || 'Publicado',
                Number(sub.ordem || 0),
              ]
            );
            const subId = subIns.rows[0].id;
            for (const val of sub.valores || []) {
              await client.query(
                `INSERT INTO servicos_valores (
                   sub_servico_id, slug, tag, nome, subtitulo, tipo_cobranca,
                   preco, preco_mensal, preco_anual, preco_texto, periodo_label,
                   destaque, cta_texto, funcionalidades, ordem, ativo
                 )
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15, $16)
                 ON CONFLICT (slug) DO NOTHING`,
                [
                  subId,
                  val.slug,
                  val.tag || '',
                  val.nome,
                  val.subtitulo || '',
                  val.tipo_cobranca || 'one-time',
                  Number(val.preco || 0),
                  Number(val.preco_mensal || 0),
                  Number(val.preco_anual || 0),
                  val.preco_texto || '',
                  val.periodo_label || '',
                  Boolean(val.destaque),
                  val.cta_texto || 'Pedir proposta',
                  JSON.stringify(val.funcionalidades || []),
                  Number(val.ordem || 0),
                  val.ativo !== false,
                ]
              );
            }
          }
        }
      }

      // Real Notifications & Activity Audit Log (no fake seed data)
      await client.query(`
        CREATE TABLE IF NOT EXISTS admin_notificacoes (
          id BIGSERIAL PRIMARY KEY,
          tipo VARCHAR(20) NOT NULL DEFAULT 'system',
          categoria_atividade VARCHAR(60) DEFAULT '',
          titulo VARCHAR(180) NOT NULL,
          remetente_nome VARCHAR(120) DEFAULT '',
          remetente_email VARCHAR(160) DEFAULT '',
          remetente_telefone VARCHAR(50) DEFAULT '',
          empresa VARCHAR(140) DEFAULT '',
          servico VARCHAR(140) DEFAULT '',
          mensagem TEXT NOT NULL,
          referencia VARCHAR(60) DEFAULT '',
          ip_origem VARCHAR(64) DEFAULT '',
          metodo_http VARCHAR(10) DEFAULT '',
          rota VARCHAR(160) DEFAULT '',
          estado VARCHAR(20) NOT NULL DEFAULT 'new' CHECK (estado IN ('new', 'read', 'replied')),
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await client.query(`
        ALTER TABLE admin_notificacoes ADD COLUMN IF NOT EXISTS categoria_atividade VARCHAR(60) DEFAULT '';
        ALTER TABLE admin_notificacoes ADD COLUMN IF NOT EXISTS ip_origem VARCHAR(64) DEFAULT '';
        ALTER TABLE admin_notificacoes ADD COLUMN IF NOT EXISTS metodo_http VARCHAR(10) DEFAULT '';
        ALTER TABLE admin_notificacoes ADD COLUMN IF NOT EXISTS rota VARCHAR(160) DEFAULT '';
      `);

      // Allow expanded activity types on tables created with the older CHECK constraint
      await client.query(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = 'admin_notificacoes_tipo_check'
              AND conrelid = 'admin_notificacoes'::regclass
          ) THEN
            ALTER TABLE admin_notificacoes DROP CONSTRAINT admin_notificacoes_tipo_check;
          END IF;
          ALTER TABLE admin_notificacoes
            ADD CONSTRAINT admin_notificacoes_tipo_check
            CHECK (tipo IN ('contact', 'newsletter', 'system', 'user', 'settings', 'content'));
        END $$;
      `);

      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_admin_notificacoes_criado_em
        ON admin_notificacoes(criado_em DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_admin_notificacoes_estado
        ON admin_notificacoes(estado);
        CREATE INDEX IF NOT EXISTS idx_admin_notificacoes_tipo
        ON admin_notificacoes(tipo);
      `);

      await client.query(`
        CREATE TABLE IF NOT EXISTS newsletter_inscritos (
          id BIGSERIAL PRIMARY KEY,
          email VARCHAR(160) NOT NULL UNIQUE,
          ip_origem VARCHAR(64) DEFAULT '',
          criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE newsletter_inscritos ADD COLUMN IF NOT EXISTS ip_origem VARCHAR(64) DEFAULT '';
      `);

      return true;
    } finally {
      client.release();
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

async function checkDatabaseHealth() {
  if (!isDatabaseConfigured()) {
    return { configured: false, connected: false };
  }
  try {
    await ensureSchema();
    await query('SELECT 1 AS ok');
    return { configured: true, connected: true };
  } catch (err) {
    console.error('[db] Connection check failed:', err.message);
    return { configured: true, connected: false };
  }
}

module.exports = {
  isDatabaseConfigured,
  getPool,
  query,
  withTransaction,
  ensureSchema,
  checkDatabaseHealth,
  DEFAULT_CARGOS,
};
