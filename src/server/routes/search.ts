import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { AppDeps } from '../services/deps.js';
import { v1MetadataSearchQuerySchema } from '../../shared/schemas/v1/metadata.js';
import { searchResponseSchema } from '../../shared/schemas/search.js';
import { requireActiveUser } from '../plugins/auth.js';

/** Authenticated public-catalog search proxy (per-user throttle + shared cache). */
export function registerSearchRoutes(app: FastifyInstance, deps: AppDeps): void {
  const a = app.withTypeProvider<ZodTypeProvider>();
  a.get(
    '/api/search',
    { schema: { querystring: v1MetadataSearchQuerySchema, response: { 200: searchResponseSchema } } },
    async (request) => {
      const user = requireActiveUser(request);
      const data = await deps.search.search(user.id, request.query.q);
      // Best effort: a narratorr older than the v1 `search` filter 400s here, and a library
      // hiccup must never cost the user the Audible results they already have.
      const library = await deps.search.searchLibrary(request.query.q, data).catch((err: unknown) => {
        request.log.warn({ err }, 'library search failed; returning Audible results only');
        return [];
      });
      return { data, library };
    },
  );
}
