import { defineRouteMiddleware } from '@astrojs/starlight/route-data';

type SidebarEntry = App.Locals['starlightRoute']['sidebar'][number];

const containsCurrent = (entry: SidebarEntry): boolean =>
  entry.type === 'link' ? entry.isCurrent : entry.entries.some(containsCurrent);

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;

  // Each tutorial shows only its own sidebar group, not every tutorial's.
  const currentGroup = route.sidebar.filter(containsCurrent);
  if (currentGroup.length) route.sidebar = currentGroup;
});
