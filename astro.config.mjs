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
