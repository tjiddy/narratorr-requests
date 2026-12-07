/** The browser path for a library book's cover, served by the library-cover proxy route. */
export const libraryCoverPath = (bookId: string): string => `/api/library/${bookId}/cover`;
