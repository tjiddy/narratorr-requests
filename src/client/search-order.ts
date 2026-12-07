import type { V1AudibleResult } from '@shared/schemas/v1/metadata';
import type { LibraryHit } from '@shared/schemas/search';

export type SearchResult = V1AudibleResult | LibraryHit;

const normalizeTitle = (s: string): string =>
  s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Audible results, then library-only hits, except that exact title matches from either list go
 * first. Library hits arrive from a second lookup, so without this an owned book titled exactly
 * what you typed lands after a page of Audible's fuzzier matches.
 */
export function orderSearchResults(query: string, audible: SearchResult[], library: SearchResult[]): SearchResult[] {
  const q = normalizeTitle(query);
  const all = [...audible, ...library];
  const exact = all.filter((r) => normalizeTitle(r.title) === q);
  return [...exact, ...all.filter((r) => !exact.includes(r))];
}
