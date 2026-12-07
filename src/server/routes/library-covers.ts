import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../services/deps.js';
import { NarratorrError } from '../services/narratorr-client.js';
import { isNarratorrBookId } from '../../shared/schemas/book-id.js';
import { libraryCoverPath } from '../../shared/library-cover.js';
import { requireActiveUser } from '../plugins/auth.js';
import { ApiError, badGateway } from '../util/errors.js';

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const coverUnavailable = () => new ApiError(404, 'COVER_UNAVAILABLE', 'No cover is available for this book.');

/**
 * `GET /api/library/:bookId/cover` — narratorr-hosted covers (manual and ASIN-less books) need its
 * api key, so the browser gets them through here. Only an image type is ever served: an upstream
 * `text/html` must not become a same-origin page.
 */
export function registerLibraryCoverRoutes(app: FastifyInstance, deps: AppDeps): void {
  app.get<{ Params: { bookId: string } }>(
    libraryCoverPath(':bookId'),
    { exposeHeadRoute: false },
    async (request, reply) => {
      requireActiveUser(request);
      const { bookId } = request.params;
      if (!isNarratorrBookId(bookId)) throw coverUnavailable();

      let cover;
      try {
        cover = await deps.narratorr.getBookCover(bookId);
      } catch (err: unknown) {
        if (err instanceof NarratorrError && (err.upstreamStatus === 404 || err.upstreamStatus === 400)) {
          throw coverUnavailable();
        }
        if (err instanceof NarratorrError && err.upstreamStatus === 0 && err.upstreamCode === 'NOT_CONFIGURED') throw err;
        request.log.warn({ err }, 'library cover fetch failed');
        throw badGateway('NARRATORR_UNAVAILABLE', 'The cover could not be fetched from narratorr.');
      }

      const media = (cover.contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      if (!IMAGE_TYPES.has(media)) throw coverUnavailable();

      return reply
        .header('content-type', media)
        .header('cache-control', 'private, max-age=86400')
        .header('x-content-type-options', 'nosniff')
        .send(Buffer.from(cover.bytes));
    },
  );
}
