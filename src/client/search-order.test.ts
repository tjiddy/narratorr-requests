import { describe, it, expect } from 'vitest';
import { orderSearchResults, type SearchResult } from './search-order';

const audible = (title: string, asin: string): SearchResult => ({ asin, title, authors: [], narrators: [], cover: null });
const owned = (title: string, bookId: string): SearchResult => ({
  title, authors: [], narrators: [], cover: null, library: { bookId, status: 'imported' },
});
const titles = (rs: SearchResult[]) => rs.map((r) => r.title);

describe('orderSearchResults', () => {
  it('floats an exact-title library hit above the Audible results', () => {
    const out = orderSearchResults(
      'manacled',
      [audible('Alchemised', 'A1'), audible('The Five Dysfunctions', 'A2')],
      [owned('Manacled', 'bk_1')],
    );
    expect(titles(out)).toEqual(['Manacled', 'Alchemised', 'The Five Dysfunctions']);
  });

  it('keeps Audible order, then library order, when nothing matches exactly', () => {
    const out = orderSearchResults('dune', [audible('Dune Messiah', 'A1'), audible('Children of Dune', 'A2')], [owned('Dune Notes', 'bk_1')]);
    expect(titles(out)).toEqual(['Dune Messiah', 'Children of Dune', 'Dune Notes']);
  });

  it('matches ignoring case, punctuation and surrounding whitespace', () => {
    const out = orderSearchResults('  the  way of kings ', [audible('Words of Radiance', 'A1')], [owned('The Way of Kings!', 'bk_1')]);
    expect(titles(out)).toEqual(['The Way of Kings!', 'Words of Radiance']);
  });

  it('keeps several exact matches in their original relative order, Audible first', () => {
    const out = orderSearchResults('dune', [audible('Other', 'A0'), audible('Dune', 'A1')], [owned('Dune', 'bk_1')]);
    expect(out.map((r) => ('asin' in r ? r.asin : r.library.bookId))).toEqual(['A1', 'bk_1', 'A0']);
  });

  it('does not treat a prefix as an exact match', () => {
    const out = orderSearchResults('dune', [audible('Other', 'A0')], [owned('Dune Messiah', 'bk_1')]);
    expect(titles(out)).toEqual(['Other', 'Dune Messiah']);
  });

  it('is empty for two empty lists', () => {
    expect(orderSearchResults('x', [], [])).toEqual([]);
  });
});
