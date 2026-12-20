// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
	integrations: [
		starlight({
			title: 'Tandemn',
			customCss: ['./src/theme.css'],
			favicon: '/favicon.svg',
			sidebar: [
				{ label: 'Overview', slug: 'index' },
				{
					label: 'Developer Guide',
					badge: 'Coming soon',
					items: [{ autogenerate: { directory: 'developer-guide' } }],
				},
				{
					label: 'Architecture',
					items: [
						{
							label: 'Tandemn System',
							items: [{ autogenerate: { directory: 'architecture/tandemn-system' } }],
						},
						{
							label: 'Tandemn Planner (Koi)',
							items: [{ autogenerate: { directory: 'architecture/koi' } }],
						},
					],
				},
				{
					label: 'Observability',
					badge: 'Coming soon',
					items: [{ autogenerate: { directory: 'observability' } }],
				},
				{
					label: 'Reference',
					items: [{ autogenerate: { directory: 'reference' } }],
				},
				{
					label: 'Help',
					items: [{ autogenerate: { directory: 'others' } }],
				},
			],
		}),
	],
});
