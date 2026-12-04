// Periods, titles, summaries and highlights live in messages under About.experience.<id>.
// A role can list the projects delivered within it; their copy lives under
// About.experience.<id>.projects.<projectId>.
export const experience = [
  // TODO(Daniel): team size and one or two concrete architecture decisions
  // would make this entry stronger. Nothing is invented here.
  {
    id: 'falabella',
    isCurrent: true,
    company: 'SmartJob · Falabella',
    techs: [
      'React',
      'TypeScript',
      'Fastify',
      'BFF',
      'Microfrontends',
      'LLMs',
      'OpenAI API',
      'Claude API'
    ]
  },
  {
    id: 'stafi',
    company: 'Stafi 🇺🇸',
    techs: ['Next.js', 'TypeScript', 'NestJS', 'Clerk', 'PostgreSQL', 'Vercel']
  },
  {
    id: 'freelance-fullstack',
    company: 'Freelance',
    techs: [
      'n8n',
      'LLMs',
      'Prompt Engineering',
      'Node.js',
      'WhatsApp API',
      'Google Sheets'
    ],
    // Projects delivered within this engagement, not separate employers.
    projects: [
      {
        id: 'armada',
        techs: [
          'Python',
          'NestJS',
          'TypeScript',
          'PostgreSQL',
          'Kafka',
          'Elasticsearch',
          'Auth0',
          'Kubernetes',
          'Terraform'
        ]
      },
      {
        id: 'talleres',
        techs: [
          'Python',
          'Node.js',
          'NestJS',
          'PostgreSQL',
          'Elasticsearch',
          'REST APIs'
        ]
      }
    ]
  },
  {
    id: 'axle',
    company: 'MushroomSoft · Axle Informatics 🇺🇸',
    techs: [
      'Angular',
      'PrimeNG',
      'Microfrontends',
      '.NET 8',
      'PostgreSQL',
      'MongoDB',
      'Azure DevOps',
      'GitHub'
    ]
  },
  {
    id: 'zeyo',
    company: 'Zeyo · Business Blockchain',
    techs: [
      'Python',
      'JavaScript',
      'Elasticsearch',
      'Data Ingestion',
      'Node.js',
      'Blockchain'
    ]
  },
  {
    id: 'kengisoft',
    company: 'Kengisoft',
    techs: ['Node.js', 'Angular', 'Spring Boot', 'SQL']
  },
  {
    id: 'freelance-web',
    company: 'Freelance',
    techs: [],
    projects: [
      {
        id: 'latacunga',
        techs: ['Java', 'Spring Boot', 'Angular', 'SQL Server', 'Elasticsearch']
      },
      {
        id: 'eeasa',
        techs: ['Java', 'Spring Boot', 'Angular', 'Oracle']
      }
    ]
  }
] as const;

export type Experience = (typeof experience)[number];

// Badge images are optional: drop the PNG exported from Credly at `badge`
// (under public/) and it replaces the generic icon at the next build.
export type Certification = {
  title: string;
  issuer: string;
  code: string;
  year: string;
  credlyUrl: string;
  badge: string;
  trackingId: string;
};

export const certifications: Certification[] = [
  {
    title: 'AWS Certified Solutions Architect – Associate',
    issuer: 'AWS',
    code: 'SAA-C03',
    year: '2026',
    credlyUrl: 'https://www.credly.com/badges/90f04c41-bef3-4dca-8b81-6c9f546b2d93',
    badge: '/certifications/aws-solutions-architect-associate.png',
    trackingId: 'aws-solutions-architect-associate'
  },
  {
    title: 'AWS Certified Cloud Practitioner',
    issuer: 'AWS',
    code: 'CLF-C02',
    year: '2025',
    credlyUrl: 'https://www.credly.com/badges/37db155a-683c-4195-babe-e6b773d740c9',
    badge: '/certifications/aws-cloud-practitioner.png',
    trackingId: 'aws-cloud-practitioner'
  }
];

// Course titles are proper names, so they stay in their original language.
export type Course = {title: string; issuer: string; year: string};

export const courses: Course[] = [
  {
    title: 'Master AI Spec-Driven Development with BMAD Method',
    issuer: 'Udemy',
    year: '2026'
  },
  {
    title: 'Nest: Scalable Backend Development with Node',
    issuer: 'Udemy',
    year: '2025'
  },
  {title: 'AWS Master Class', issuer: 'Academia X', year: '2025'},
  {
    title: 'Management Skills in Healthy and Sustainable Organizations',
    issuer: 'Universidad Politécnica de Valencia',
    year: '2023'
  },
  {
    title: 'Master Spring Boot 3 & Spring Framework 6 with Java',
    issuer: 'Udemy',
    year: '2023'
  }
];
