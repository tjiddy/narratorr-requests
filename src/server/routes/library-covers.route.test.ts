import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildRouteApp, type RouteHarness } from '../test-support/route-harness.js';
import { insertUser } from '../test-support/db.js';
import { NarratorrError } from '../services/narratorr-client.js';
import { registerLibraryCoverRoutes } from './library-covers.js';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

let h: RouteHarness;
beforeEach(async () => {
  h = await buildRouteApp({ register: registerLibraryCoverRoutes });
});
afterEach(async () => {
  await h.app.close();
});

const get = (bookId: string, cookies: Record<string, string> = {}) =>
  h.app.inject({ method: 'GET', url: `/api/library/${bookId}/cover`, cookies });

async function activeCookies() {
  return h.cookieFor(await insertUser(h.db, { role: 'user', status: 'active' }));
}

describe('GET /api/library/:bookId/cover', () => {
  it('serves the narratorr cover bytes with its image type, privately cached and nosniff', async () => {
    h.narratorr.covers.set('bk_man', { contentType: 'image/png; charset=binary', bytes: PNG });

    const res = await get('bk_man', await activeCookies());

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect([...res.rawPayload]).toEqual([...PNG]);
    expect(h.narratorr.coverCalls).toEqual(['bk_man']);
  });

  it('anon → 401 and narratorr is never asked', async () => {
    h.narratorr.covers.set('bk_man', { contentType: 'image/png', bytes: PNG });

    const res = await get('bk_man');

    expect(res.statusCode).toBe(401);
    expect(h.narratorr.coverCalls).toEqual([]);
  });

  it('pending user → 403', async () => {
    const user = await insertUser(h.db, { role: 'user', status: 'pending' });
    const res = await get('bk_man', h.cookieFor(user));
    expect(res.statusCode).toBe(403);
    expect(h.narratorr.coverCalls).toEqual([]);
  });

  it('an id outside the book-id grammar → 404 without reaching narratorr', async () => {
    const res = await get('not-a-book', await activeCookies());
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('COVER_UNAVAILABLE');
    expect(h.narratorr.coverCalls).toEqual([]);
  });

  it('narratorr 404 (no cover) → our 404', async () => {
    const res = await get('bk_none', await activeCookies());
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('COVER_UNAVAILABLE');
    expect(h.narratorr.coverCalls).toEqual(['bk_none']);
  });

  it('a non-image upstream type is never served (an html body must not become a same-origin page)', async () => {
    h.narratorr.covers.set('bk_html', { contentType: 'text/html', bytes: new TextEncoder().encode('<script>') });
    const res = await get('bk_html', await activeCookies());
    expect(res.statusCode).toBe(404);
    expect(res.headers['content-type']).toContain('application/json');
  });

  it('a missing upstream type is never served', async () => {
    h.narratorr.covers.set('bk_bare', { contentType: null, bytes: PNG });
    const res = await get('bk_bare', await activeCookies());
    expect(res.statusCode).toBe(404);
  });

  it('any other upstream failure → 502 with our own message', async () => {
    h.narratorr.getBookCover = async () => {
      throw new NarratorrError(500, 'INTERNAL', 'secret upstream detail');
    };
    const res = await get('bk_man', await activeCookies());
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('NARRATORR_UNAVAILABLE');
    expect(res.body).not.toContain('secret upstream detail');
  });
});
