// Dados centrais da GSTech (Fonte única de verdade em JavaScript puro)

export const COMPANY = {
  name: 'GSTech',
  tagline: 'Engenharia de Software, Infraestrutura & Consultoria Tecnológica',
  location: 'Bissau, Guiné-Bissau',
  address: 'Av. Amílcar Cabral, Centro Empresarial, Bissau',
  phonePrimary: '+245 955 236 562',
  phonePrimaryHref: 'tel:+245955236562',
  phoneSecondary: '+245 969 196 333',
  phoneSecondaryHref: 'tel:+245969196333',
  whatsappHref: 'https://wa.me/245969196333',
  email: 'comercial@gstech.com',
  emailHref: 'mailto:comercial@gstech.com',
  hours: 'Segunda a Sexta · 08:30 – 18:00',
};

export const PROOF_STATS = [
  { value: '120+', label: 'Sistemas e projetos entregues' },
  { value: '98%', label: 'Índice de retenção de clientes' },
  { value: '12 anos', label: 'Atuação em TI e consultoria' },
  { value: '45+', label: 'Empresas e instituições atendidas' },
];

export const SERVICES = [];

// Catálogo detalhado de sub-serviços exibido em /servicos (com exemplos reais e links de planos)
export const SERVICE_CATALOG = [];

// Tabela transparente de preços por serviço em /planos (fixos vs variáveis / "Razoa connosco")
export const SERVICE_PRICES = [];

export const PROJECTS = [];

export const PROCESS_STEPS = [
  {
    num: '01',
    title: 'Diagnóstico e Escopo',
    desc: 'Reunião inicial para mapear objetivos, restrições de orçamento, infraestrutura atual e definir entregáveis claros por escrito.',
  },
  {
    num: '02',
    title: 'Implementação Iterativa',
    desc: 'Execução em marcos curtos com entregas demonstráveis, testes de qualidade e validação contínua com a sua equipa.',
  },
  {
    num: '03',
    title: 'Entrega e Suporte',
    desc: 'Colocação em produção segura, formação prática dos utilizadores e acompanhamento técnico preventivo contínuo.',
  },
];

export const TESTIMONIALS = [
  {
    id: 'rui-financas',
    quote: 'A GSTech trouxe rigor técnico e clareza aos nossos processos digitais. Hoje acompanhamos relatórios e fluxos administrativos com muito mais rapidez, segurança e previsibilidade.',
    name: 'Dr. Rui',
    role: 'Diretor · Ministério das Finanças',
    location: 'Bissau, Guiné-Bissau',
    initials: 'DR',
    avatar: '/assets/aistudio/image_460ed9f3.png',
    avatarAlt: 'Retrato de Dr. Rui, Diretor no Ministério das Finanças em Bissau',
    avatarPos: '50% 24%',
    avatarScale: '1.22',
    avatarOrigin: '50% 45%',
  },
  {
    id: 'diretor-imp',
    quote: 'Antes enfrentávamos interrupções frequentes na rede e dificuldade em consolidar dados operacionais. Depois da modernização conduzida pela GSTech, os nossos sistemas mantiveram-se estáveis o ano inteiro.',
    name: 'Eng. Amadu Djaló',
    role: 'Diretor · Instituto Marítimo Portuário (IMP)',
    location: 'Bissau, Guiné-Bissau',
    initials: 'AD',
    avatar: '/assets/aistudio/image_66ed6d8f.png',
    avatarAlt: 'Retrato do Diretor do Instituto Marítimo Portuário (IMP) em Bissau',
    avatarPos: '50% 60%',
    avatarScale: '1.30',
    avatarOrigin: '54% 48%',
  },
  {
    id: 'presidente-camara',
    quote: 'Uma equipa objetiva, pontual e comprometida com prazos. O trabalho de digitalização e suporte técnico aproximou os serviços municipais dos cidadãos e simplificou a gestão diária.',
    name: 'Dr. Mário Fernandes',
    role: 'Presidente · Câmara Municipal de Bissau',
    location: 'Bissau, Guiné-Bissau',
    initials: 'MF',
    avatar: '/assets/aistudio/image_4021080b.png',
    avatarAlt: 'Retrato do Presidente da Câmara Municipal de Bissau',
    avatarPos: '50% 34%',
    avatarScale: '1.16',
    avatarOrigin: '50% 46%',
  },
];

export const TEAM = [];

export const PLANS = [
  {
    id: 'essencial',
    name: 'Essencial',
    subtitle: 'Para pequenas empresas em estruturação digital.',
    monthlyPrice: 100000,
    annualPrice: 85000,
    featured: false,
    ctaLabel: 'Escolher Essencial',
    features: [
      'Website institucional atualizado e monitorizado',
      'Correções rápidas de texto, imagens e segurança',
      'Suporte técnico remoto em horário comercial',
      'Cópias de segurança periódicas em nuvem',
      'Relatório mensal de estado e recomendações',
    ],
  },
  {
    id: 'crescimento',
    name: 'Crescimento',
    subtitle: 'O equilíbrio ideal para empresas em expansão.',
    monthlyPrice: 230000,
    annualPrice: 196000,
    featured: true,
    ctaLabel: 'Escolher Crescimento',
    features: [
      'Tudo do plano Essencial com evolução mensal',
      'Aplicativo web ou painel de gestão à medida',
      'Suporte prioritário remoto e presencial em Bissau',
      'Gestão de base de dados, acessos e backups diários',
      'Melhorias contínuas de desempenho e relatórios',
      'Reunião mensal de acompanhamento do sistema',
    ],
  },
  {
    id: 'empresarial',
    name: 'Empresarial',
    subtitle: 'Software crítico, mobile e desktop dedicados.',
    monthlyPrice: 450000,
    annualPrice: 383000,
    featured: false,
    ctaLabel: 'Solicitar Proposta',
    features: [
      'Plataformas Web, Mobile (Apple & Android) e Desktop',
      'Desenvolvimento contínuo de módulos e integrações',
      'Equipa técnica dedicada com SLA acordado',
      'Auditoria de segurança, utilizadores e permissões',
      'Plano de recuperação de desastres testado',
      'Formação interna e apoio presencial às equipas',
    ],
  },
];

export const SERVICE_PLANS = [];

export const ARTICLES = [
  {
    id: 'escolher-software-gestao',
    category: 'Software',
    date: 'Março 2026',
    readTime: '5 min de leitura',
    title: 'Como saber o momento certo para trocar folhas de cálculo por um sistema web',
    excerpt: 'Sinais práticos de que o controlo manual está a travar a faturação, o inventário e a tomada de decisão da sua equipa.',
    content: [
      'Folhas de cálculo são excelentes no início de qualquer negócio, mas tornam-se um risco operacional assim que várias pessoas passam a editar os mesmos dados em simultâneo.',
      'Os três sinais mais claros de que chegou a hora de evoluir para uma plataforma web são: divergências frequentes de stock, atrasos superiores a três dias no fecho financeiro e dependência de uma única pessoa para atualizar relatórios.',
      'Na GSTech recomendamos começar pelo fluxo que mais gera perda de tempo — geralmente faturação e inventário — e expandir em módulos após validar a adoção pela equipa.',
    ],
  },
  {
    id: 'politica-backup-321',
    category: 'Infraestrutura',
    date: 'Fevereiro 2026',
    readTime: '4 min de leitura',
    title: 'A regra 3-2-1 de backups explicada para gestores de PMEs',
    excerpt: 'Um guia objetivo para proteger contratos, faturas e bases de dados contra falhas de hardware, roubo ou ataques.',
    content: [
      'Perder o disco principal de um escritório sem cópia externa pode paralisar uma empresa por semanas. A regra 3-2-1 continua a ser o padrão mais confiável e económico.',
      'Mantenha 3 cópias dos dados importantes, em 2 tipos de suporte diferentes (por exemplo, servidor local e armazenamento em nuvem), com pelo menos 1 cópia fora das instalações físicas da empresa.',
      'Igualmente essencial é testar a restauração dos ficheiros todos os meses: um backup nunca testado é apenas uma suposição.',
    ],
  },
  {
    id: 'presenca-digital-que-converte',
    category: 'Digital',
    date: 'Janeiro 2026',
    readTime: '6 min de leitura',
    title: 'O que diferencia um site institucional bonito de um site que gera clientes',
    excerpt: 'Velocidade em redes móveis, clareza na proposta de valor e formulários simples fazem toda a diferença na conversão B2B.',
    content: [
      'Muitos sites empresariais falham não pelo aspeto visual, mas por carregarem lentamente no telemóvel, esconderem os contactos reais e usarem textos genéricos que não explicam o que a empresa resolve.',
      'Antes de investir em anúncios, garanta três pilares: título objetivo no topo da página, provas concretas de projetos realizados e um canal direto de pedido de orçamento ou WhatsApp visível.',
      'Quando o site responde rapidamente às dúvidas do visitante e envia o pedido de forma imediata à equipa comercial, o custo por cliente conquistado cai de forma consistente.',
    ],
  },
  {
    id: 'higiene-ciberseguranca-equipas',
    category: 'Consultoria',
    date: 'Dezembro 2025',
    readTime: '4 min de leitura',
    title: 'Cinco hábitos simples que reduzem riscos digitais no escritório',
    excerpt: 'Medidas práticas de custo baixo que equipas podem adotar ainda esta semana para proteger e-mails e sistemas internos.',
    content: [
      'A maioria dos incidentes de segurança em pequenas e médias empresas não começa com invasões sofisticadas, mas com palavras-passe reutilizadas, anexos suspeitos e contas partilhadas.',
      'Ativar autenticação em dois fatores (2FA) no e-mail corporativo, manter sistemas atualizados e separar acessos de administrador de contas diárias elimina grande parte da exposição.',
      'Reservar uma hora trimestral para rever boas práticas com toda a equipa transforma a segurança num hábito coletivo em vez de um obstáculo.',
    ],
  },
];

export const FAQS = [
  {
    q: 'Que tipo de projetos a GSTech desenvolve?',
    a: 'Desenvolvemos software e plataformas web sob medida (portais, sistemas de gestão, APIs), estruturamos redes e servidores empresariais, fornecemos equipamentos tecnológicos e prestamos consultoria em processos, finanças e marketing digital.',
  },
  {
    q: 'A GSTech atende apenas em Bissau ou também noutras regiões?',
    a: 'A nossa base física e equipa de suporte presencial ficam em Bissau, Guiné-Bissau, mas projetos de software, consultoria e marketing digital são atendidos remotamente para clientes noutras regiões e países.',
  },
  {
    q: 'Como funciona o orçamento para um sistema personalizado?',
    a: 'Após uma reunião de diagnóstico gratuita, enviamos uma proposta escrita com escopo funcional, prazo por marcos, investimento total e opções de manutenção pós-entrega, sem custos escondidos.',
  },
  {
    q: 'Os planos mensais têm fidelização obrigatória?',
    a: 'Não. Os planos mensais podem ser ajustados ou cancelados com 30 dias de aviso prévio. A opção anual oferece 15% de desconto mediante contrato de 12 meses.',
  },
  {
    q: 'O site e o sistema desenvolvido ficam sob propriedade da minha empresa?',
    a: 'Sim. Após a conclusão e quitação do projeto, o código-fonte, o domínio e todos os dados pertencem integralmente à sua organização.',
  },
  {
    q: 'Qual é o prazo médio para entrega de um site ou sistema web?',
    a: 'Sites institucionais ficam normalmente prontos entre 2 a 4 semanas. Sistemas de gestão sob medida variam entre 6 e 14 semanas, dependendo do número de módulos e integrações.',
  },
  {
    q: 'Vocês oferecem formação para a nossa equipa após a entrega?',
    a: 'Sim. Todos os projetos incluem documentação clara e sessões práticas de formação para que a equipa utilize a solução com autonomia desde o primeiro dia.',
  },
];

export const GALLERY_PHOTOS = [
  {
    id: 'arquitetura-2026',
    year: '2026',
    date: 'Março 2026',
    location: 'Bissau',
    title: 'Reunião de Arquitetura de Software',
    description: 'Planeamento técnico e alinhamento de entregas para novos projetos empresariais de 2026.',
    image: '/images/hero-office.jpg',
    alt: 'Equipa da GSTech reunida em sala de planeamento de software em 2026',
  },
  {
    id: 'estrategia-digital-2026',
    year: '2026',
    date: 'Janeiro 2026',
    location: 'Bissau',
    title: 'Sessão de Estratégia Digital',
    description: 'Revisão de campanhas, portais institucionais e metas de crescimento junto aos clientes.',
    image: '/images/service-marketing.jpg',
    alt: 'Consultoras analisando projetos digitais em tablet em 2026',
  },
  {
    id: 'servidores-2025',
    year: '2025',
    date: 'Outubro 2025',
    location: 'Bissau',
    title: 'Modernização de Sala de Servidores',
    description: 'Organização de cabeamento estruturado e ativação de bastidor redundante em cliente corporativo.',
    image: '/images/service-infra.jpg',
    alt: 'Bastidores e rede estruturada concluída pela GSTech em 2025',
  },
  {
    id: 'plataforma-web-2025',
    year: '2025',
    date: 'Junho 2025',
    location: 'Bissau',
    title: 'Entrega de Plataforma Web',
    description: 'Testes finais e validação de sistema de gestão comercial desenvolvido pela equipa GSTech.',
    image: '/images/service-software.jpg',
    alt: 'Desenvolvedor trabalhando na entrega de sistema web em 2025',
  },
  {
    id: 'equipa-2024',
    year: '2024',
    date: 'Novembro 2024',
    location: 'Bissau',
    title: 'Encontro Anual da Equipa GSTech',
    description: 'Balanço anual de projetos entregues e definição das metas de infraestrutura e atendimento.',
    image: '/images/about-team.jpg',
    alt: 'Equipa de liderança da GSTech em encontro de 2024',
  },
  {
    id: 'expansao-2024',
    year: '2024',
    date: 'Agosto 2024',
    location: 'Bissau',
    title: 'Expansão do Atendimento Corporativo',
    description: 'Marco de ampliação dos serviços de suporte técnico e consultoria para empresas locais.',
    image: '/images/cta-banner.jpg',
    alt: 'Vista arquitetónica marcando a expansão da GSTech em 2024',
  },
];
