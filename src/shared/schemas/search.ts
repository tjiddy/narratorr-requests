import { z } from 'zod';
import { bookStatusSchema } from './book.js';
import { v1AudibleResultSchema } from './v1/metadata.js';
import { v1CompanionEbookSchema } from './v1/companion-ebook.js';
import { authorRefSchema, narratorRefSchema, seriesRefSchema } from './v1/refs.js';

/**
 * A book narratorr owns that the Audible search did not return — typically one added by hand,
 * with no ASIN. It carries no `asin` on purpose: it can't be requested, only shown as owned
 * (and its companion ebook fetched). `library` has the same shape as an Audible result's
 * annotation so the card state resolves identically.
 */
export const libraryHitSchema = z.object({
  title: z.string(),
  authors: z.array(authorRefSchema),
  narrators: z.array(narratorRefSchema),
  series: seriesRefSchema.nullable().optional(),
  cover: z.string().nullable(),
  library: z.object({
    bookId: z.string(),
    status: bookStatusSchema,
    companionEbook: v1CompanionEbookSchema.nullable().optional(),
  }),
});
export type LibraryHit = z.infer<typeof libraryHitSchema>;

/** `GET /api/search` — Audible results, then library-only hits. */
export const searchResponseSchema = z.object({
  data: z.array(v1AudibleResultSchema),
  library: z.array(libraryHitSchema),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;
