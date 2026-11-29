// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
	site: 'https://rishabh2707.github.io',
	base: '/bitnoria',
	integrations: [
		starlight({
			title: 'Bitnoria',
			customCss: ['./src/styles/global.css'],
			social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/rishabh2707/bitnoria' }],
			sidebar: [
				{ label: 'AI Agents', items: [{ autogenerate: { directory: 'ai-agents' } }] },
				{ label: 'Distributed Systems', items: [{ autogenerate: { directory: 'distributed-systems' } }] },
				{ label: 'Big Data', items: [{ autogenerate: { directory: 'big-data' } }] },
				{ label: 'System Design', items: [{ autogenerate: { directory: 'system-design' } }] },
				{ label: 'Java', items: [{ autogenerate: { directory: 'java' } }] },
			],
		}),
	],
});
