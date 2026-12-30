
import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import {
  docsLoader,
} from '@astrojs/starlight/loaders';
import {
  docsSchema,
} from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        // Overrides the course access rule in src/lib/access.ts:
        // true = readable without signing in, false = sign-in required.
        free: z.boolean().optional(),
      }),
    }),
  }),
};
