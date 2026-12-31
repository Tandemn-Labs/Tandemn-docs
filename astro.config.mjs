// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// https://astro.build/config
export default defineConfig({
	redirects: {
		'/architecture/tandemn-system/overview': '/architecture/overall-architecture/',
		'/architecture/tandemn-system/control-plane': '/architecture/tandemn-control-plane/control-plane/',
		'/architecture/tandemn-system/resource-map': '/architecture/tandemn-control-plane/resource-map/',
		'/architecture/tandemn-system/plan-delivery': '/architecture/tandemn-control-plane/plan-delivery/',
		'/architecture/tandemn-system/cluster-operator': '/architecture/tandemn-cluster-operator/',
		'/reference/job': '/reference/job-intent/',
		'/quickstart': '/developer-guide/quickstart/control-plane/',
		'/developer-guide/getting-started': '/developer-guide/quickstart/control-plane/',
		'/developer-guide/quickstart': '/developer-guide/quickstart/control-plane/',
	},
	integrations: [
		starlight({
			title: 'Tandemn',
			customCss: ['./src/theme.css'],
			routeMiddleware: './src/routeData.ts',
			favicon: '/favicon.svg',
			sidebar: [
				{ label: 'Overview', slug: 'index' },
				{ label: 'Pre-requisites', link: '/prerequisites/' },
				{
					label: 'Developer Guide',
					badge: 'Coming soon',
					items: [
						{
							label: 'Quickstart',
							items: [
								{ slug: 'developer-guide/quickstart/control-plane' },
								{ slug: 'developer-guide/quickstart/cluster-operator' },
							],
						},
						{ slug: 'developer-guide/code-examples' },
						{ slug: 'reference/batched-inference' },
					],
				},
				{
					label: 'Architecture',
					items: [
						{ label: 'Overall Architecture', link: '/architecture/overall-architecture/' },
						{
							label: 'Tandemn Control Plane',
							items: [
								{ label: 'Control Plane', link: '/architecture/tandemn-control-plane/control-plane/' },
								{
									label: 'Tandemn Planner (Koi)',
									items: [{ autogenerate: { directory: 'architecture/koi' } }],
								},
								{ label: 'Resource Map Service', link: '/architecture/tandemn-control-plane/resource-map/' },
								{ label: 'PostgreSQL Database', link: '/architecture/tandemn-control-plane/postgres/' },
								{ slug: 'architecture/tandemn-control-plane/federation' },
								{ label: 'Plan Delivery', link: '/architecture/tandemn-control-plane/plan-delivery/' },
							],
						},
						{ label: 'Tandemn Cluster Operator', link: '/architecture/tandemn-cluster-operator/' },
						{ label: 'Global Router', link: '/architecture/global-router/', badge: 'Coming soon' },
						{ label: 'Batched Inference', link: '/architecture/batched-inference/', badge: 'Coming soon' },
					],
				},
				{
					label: 'Observability',
					badge: 'Coming soon',
					items: [{ autogenerate: { directory: 'observability' } }],
				},
				{
					label: 'API & Schema Reference',
					items: [
						{ slug: 'reference/job-intent' },
						{ slug: 'reference/resource-map' },
						{ slug: 'reference/telemetry' },
						{ slug: 'reference/plan' },
					],
				},
				{ slug: 'release-notes' },
				{
					label: 'Help',
					items: [
						{ autogenerate: { directory: 'others' } },
						{
							label: 'Enterprise Support',
							link: '/others/enterprise-support/',
							badge: 'Coming soon',
							attrs: { role: 'link', 'aria-disabled': 'true', style: 'pointer-events: none;' },
						},
					],
				},
			],
		}),
	],
});
