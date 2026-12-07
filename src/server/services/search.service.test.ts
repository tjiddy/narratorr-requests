import { describe, it, expect } from 'vitest';
import { SearchService, libraryOnlyHits, LIBRARY_HIT_LIMIT } from './search.service.js';
import type { IMetadataSearchClient } from './narratorr-client.js';
import type { V1AudibleResult } from '../../shared/schemas/v1/metadata.js';
import type { V1Book } from '../../shared/schemas/v1/books.js';

function fakeClient(libraryBooks: V1Book[] = []) {
  let calls = 0;
  const libraryCalls: [string, number][] = [];
  const client: IMetadataSearchClient = {
    async searchMetadata(q: string): Promise<V1AudibleResult[]> {
      calls += 1;
      return [{ asin: 'A', title: q, authors: [], narrators: [], cover: null }];
    },
    async searchLibrary(q: string, limit: number): Promise<V1Book[]> {
      libraryCalls.push([q, limit]);
      return libraryBooks;
    },
  };
  return { client, calls: () => calls, libraryCalls };
}

const companion = { format: 'epub' as const, sizeBytes: 1024 };
const book = (id: string, over: Partial<V1Book> = {}): V1Book => ({
  id, title: `Title ${id}`, authors: [{ name: 'SenLinYu' }], narrators: [], status: 'imported', ...over,
});
const audible = (bookId?: string): V1AudibleResult => ({
  asin: 'B0', title: 'Alchemised', authors: [], narrators: [], cover: 'https://img/x.jpg',
  ...(bookId !== undefined && { library: { bookId, status: 'imported' as const } }),
});

describe('libraryOnlyHits', () => {
  it('maps a library book into a hit: no asin, a proxied cover, the book id and status in `library`', () => {
    const hits = libraryOnlyHits(
      [book('bk_man', { title: 'Manacled', series: { name: 'Dramione', position: 1 }, companionEbook: companion })],
      [],
    );
    expect(hits).toEqual([{
      title: 'Manacled',
      authors: [{ name: 'SenLinYu' }],
      narrators: [],
      series: { name: 'Dramione', position: 1 },
      cover: '/api/library/bk_man/cover',
      library: { bookId: 'bk_man', status: 'imported', companionEbook: companion },
    }]);
    expect(hits[0]).not.toHaveProperty('asin');
  });

  it('normalizes an absent series and companion to null', () => {
    const [hit] = libraryOnlyHits([book('bk_1')], []);
    expect(hit!.series).toBeNull();
    expect(hit!.library.companionEbook).toBeNull();
  });

  it('drops a book an Audible result already annotates, keeping the rest in order', () => {
    const hits = libraryOnlyHits([book('bk_1'), book('bk_2'), book('bk_3')], [audible('bk_2'), audible()]);
    expect(hits.map((h) => h.library.bookId)).toEqual(['bk_1', 'bk_3']);
  });

  it('drops failed and missing books (a library hit cannot be requested) but keeps in-flight ones', () => {
    const hits = libraryOnlyHits(
      [book('bk_f', { status: 'failed' }), book('bk_m', { status: 'missing' }), book('bk_w', { status: 'wanted' })],
      [],
    );
    expect(hits.map((h) => h.library.bookId)).toEqual(['bk_w']);
  });
});

describe('SearchService.searchLibrary', () => {
  it('asks narratorr with the trimmed query and the hit cap, then filters against the Audible results', async () => {
    const { client, libraryCalls } = fakeClient([book('bk_1'), book('bk_2')]);
    const svc = new SearchService(client);
    const hits = await svc.searchLibrary('  manacled ', [audible('bk_1')]);
    expect(libraryCalls).toEqual([['manacled', LIBRARY_HIT_LIMIT]]);
    expect(hits.map((h) => h.library.bookId)).toEqual(['bk_2']);
  });

  it('is never cached: the same query asks narratorr again', async () => {
    const { client, libraryCalls } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 60_000 });
    await svc.searchLibrary('dune', []);
    await svc.searchLibrary('dune', []);
    expect(libraryCalls).toHaveLength(2);
  });
});

describe('SearchService', () => {
  it('serves repeat queries from cache without re-hitting upstream', async () => {
    const { client, calls } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 1000 });
    await svc.search(1, 'dune', 0);
    await svc.search(1, 'Dune', 100); // case/space-insensitive key
    await svc.search(2, '  dune ', 200);
    expect(calls()).toBe(1);
  });

  it('refetches after the cache TTL lapses', async () => {
    const { client, calls } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 1000 });
    await svc.search(1, 'dune', 0);
    await svc.search(1, 'dune', 2000);
    expect(calls()).toBe(2);
  });

  it('throttles a user past the per-window cap (cache misses only)', async () => {
    const { client } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 0, ratePerWindow: 2, windowMs: 1000 });
    await svc.search(1, 'a', 0);
    await svc.search(1, 'b', 10);
    await expect(svc.search(1, 'c', 20)).rejects.toMatchObject({ code: 'SEARCH_THROTTLED' });
  });

  it('does not consume a throttle token on a cache hit', async () => {
    const { client } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 10_000, ratePerWindow: 1, windowMs: 1000 });
    await svc.search(1, 'a', 0); // consumes the only token, caches "a"
    await svc.search(1, 'a', 10); // cache hit — no token
    await expect(svc.search(1, 'a', 20)).resolves.toBeTruthy(); // still cached
  });

  it('resets the window after it elapses', async () => {
    const { client } = fakeClient();
    const svc = new SearchService(client, { cacheTtlMs: 0, ratePerWindow: 1, windowMs: 1000 });
    await svc.search(1, 'a', 0);
    await expect(svc.search(1, 'b', 500)).rejects.toMatchObject({ code: 'SEARCH_THROTTLED' });
    await expect(svc.search(1, 'c', 1500)).resolves.toBeTruthy();
  });
});
