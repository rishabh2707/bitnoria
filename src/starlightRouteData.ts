import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

const link = (label: string, path: string, isCurrent = false) => ({
  type: 'link' as const,
  label,
  href: `${base}${path}`,
  isCurrent,
  badge: undefined,
  attrs: {},
});

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;

  if (route.id !== 'coming-soon') return;

  route.hasSidebar = true;
  route.sidebar = [
    link('Home', ''),
    link('Artificial Intelligence', 'ai-agents/'),
    link('Big Data Engineering', 'big-data/'),
  ];
});
