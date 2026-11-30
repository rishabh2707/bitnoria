import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://rishabh2707.github.io',
  base: '/bitnoria',

  integrations: [
    starlight({
      title: 'Bitnoria',
      description:
        'Explore software engineering, AI, distributed systems and computer science.',

      favicon: '/bitnoria/favicon.svg',

      customCss: ['./src/styles/global.css'],

      pagination: false,

      components: {
        Header: './src/components/Header.astro',
        PageTitle: './src/components/PageTitle.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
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
          label: 'Artificial Intelligence',
          items: [
            { label: 'AI Agents', slug: 'ai-agents' },
          ],
        },
        {
          label: 'Big Data Engineering',
          items: [
            { label: 'Apache Spark', slug: 'big-data' },
          ],
        },
        {
          label: 'Distributed Systems',
          items: [
            { label: 'Fundamentals', slug: 'distributed-systems' },
          ],
        },
        {
          label: 'System Design',
          items: [
            { label: 'Architecture', slug: 'system-design' },
          ],
        },
        {
          label: 'Programming',
          items: [
            { label: 'Java & Spring', slug: 'java' },
          ],
        },
      ],
    }),
  ],
});