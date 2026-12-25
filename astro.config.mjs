import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import rehypeMermaid from 'rehype-mermaid';

export default defineConfig({
  site: 'https://rishabh2707.github.io',
  base: '/bitnoria',

  integrations: [
    starlight({
      title: 'Bitnoria',
      description:
        'Explore software engineering, AI, distributed systems and computer science.',

      favicon: '/favicon.svg',

      head: [
        {
          tag: 'script',
          attrs: {
            async: true,
            src: 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4666959242671495',
            crossorigin: 'anonymous',
          },
        },
      ],

      customCss: ['./src/styles/global.css', './src/styles/docs.css',],

      pagination: false,

      routeMiddleware: './src/starlightRouteData.ts',

      components: {
        Header: './src/components/Header.astro',
        PageTitle: './src/components/PageTitle.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
        PageSidebar: './src/components/PageSidebar.astro',
        MarkdownContent: './src/components/MarkdownContent.astro',
      },

      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/rishabh2707/bitnoria',
        },
      ],

      sidebar: [
        {
          label: 'Apache Spark',
          items: [{ autogenerate: { directory: 'big-data/apache-spark' } }],
        },
        {
          label: 'Apache Iceberg',
          items: [{ autogenerate: { directory: 'big-data/apache-iceberg' } }],
        },
        {
          label: 'Elasticsearch',
          items: [
            {
              label: 'Phase 1 – Fundamentals',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-1-fundamentals' } }],
            },
            {
              label: 'Phase 2 – Search Fundamentals',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-2-search-fundamentals' } }],
            },
            {
              label: 'Phase 3 – Advanced Querying',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-3-advanced-querying' } }],
            },
            {
              label: 'Phase 4 – Distributed Architecture',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-4-distributed-architecture' } }],
            },
            {
              label: 'Phase 5 – Production Engineering',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-5-production-engineering' } }],
            },
            {
              label: 'Phase 6 – Modern Search',
              items: [{ autogenerate: { directory: 'big-data/elasticsearch/phase-6-modern-search' } }],
            },
          ],
        },
        {
          label: 'Kubernetes',
          items: [
            {
              label: 'Phase 1 – Fundamentals',
              items: [{ autogenerate: { directory: 'cloud-native/kubernetes/phase-1-fundamentals' } }],
            },
            {
              label: 'Phase 2 – Getting Started',
              items: [{ autogenerate: { directory: 'cloud-native/kubernetes/phase-2-getting-started' } }],
            },
            {
              label: 'Phase 3 – Deploying Applications',
              items: [{ autogenerate: { directory: 'cloud-native/kubernetes/phase-3-deploying-applications' } }],
            },
            {
              label: 'Phase 4 – Packaging and Storage',
              items: [{ autogenerate: { directory: 'cloud-native/kubernetes/phase-4-packaging-and-storage' } }],
            },
            {
              label: 'Phase 5 – Networking and Capstone',
              items: [{ autogenerate: { directory: 'cloud-native/kubernetes/phase-5-networking-and-capstone' } }],
            },
          ],
        },
      ],
    }),
  ],
  markdown: {
    rehypePlugins: [
      [rehypeMermaid, {
        strategy: 'inline-svg',
      }],
    ],
  },
});
