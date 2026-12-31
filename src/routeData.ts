import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

export const onRequest = defineRouteMiddleware(({ locals }) => {
	const route = locals.starlightRoute;
	route.siteTitleHref = 'https://www.tandemn.com/';

	const help = route.sidebar.find((entry) => entry.label === 'Help');
	if (help?.type === 'group') {
		const placeholder = help.entries.find((entry) => entry.type === 'link' && entry.attrs['aria-disabled'] === 'true');
		// Starlight requires a URL in config even when the rendered item has none.
		if (placeholder) Reflect.deleteProperty(placeholder, 'href');
	}
	if (route.pagination.next?.attrs['aria-disabled'] === 'true') route.pagination.next = undefined;
});
