import { getCollection, type CollectionEntry } from 'astro:content';

// Courses live at <category>/<course>/..., e.g. big-data/elasticsearch/phase-1-fundamentals/01-introduction.
// Everything else (home, category, about and other pages) is always public.
//
// Default rule for course pages:
//   - courses split into phase-N folders: Phase 1 is free
//   - courses without phases: the first FREE_PAGES_WITHOUT_PHASES pages are free
// A page's `free: true | false` frontmatter overrides the rule.
//
// This only decides whether the sign-in overlay is shown; the full page is still served.

const FREE_PAGES_WITHOUT_PHASES = 5;

const byName = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

// Course slug of a course page (matches courses.slug in Supabase), or null for other pages.
export function courseSlug(entry: CollectionEntry<'docs'>): string | null {
  const [, course, ...rest] = entry.id.split('/');
  return course && rest.length > 0 ? course : null;
}

export async function requiresSignIn(entry: CollectionEntry<'docs'>): Promise<boolean> {
  if (entry.data.free !== undefined) return !entry.data.free;

  const [category, course, ...rest] = entry.id.split('/');
  if (!course || rest.length === 0) return false;

  if (rest.length > 1) return !/^phase-1(-|$)/.test(rest[0]);

  const prefix = `${category}/${course}/`;
  const isTopLevelPage = (id: string) => id.startsWith(prefix) && !id.slice(prefix.length).includes('/');
  const pages = (await getCollection('docs', (e) => isTopLevelPage(e.id))).map((e) => e.id).sort(byName);
  return pages.indexOf(entry.id) >= FREE_PAGES_WITHOUT_PHASES;
}
