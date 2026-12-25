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

type SidebarEntry = App.Locals['starlightRoute']['sidebar'][number];

const containsCurrent = (entry: SidebarEntry): boolean =>
  entry.type === 'link' ? entry.isCurrent : entry.entries.some(containsCurrent);

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;

  // Each tutorial shows only its own sidebar group, not every tutorial's.
  const currentGroup = route.sidebar.filter(containsCurrent);
  if (currentGroup.length) route.sidebar = currentGroup;

  if (route.id !== 'coming-soon') return;

  route.hasSidebar = true;
  route.sidebar = [
    link('Home', ''),
    link('Artificial Intelligence', 'ai-agents/'),
    link('Big Data Engineering', 'big-data/'),
    link('Cloud Native Computing', 'cloud-native/'),
  ];
});
