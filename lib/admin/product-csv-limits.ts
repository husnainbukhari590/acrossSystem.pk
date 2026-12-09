// Shared by the CSV parser (server) and the import screen (client) so the numbers can't drift.

/** Spreadsheet data rows per file. */
export const CSV_MAX_ROWS = 2000;
/** Products per file — each is its own transaction, so keep one request's work bounded. */
export const CSV_MAX_PRODUCTS = 300;
/** Bytes. Server actions accept 1 MB request bodies by default, so stay safely under it. */
export const CSV_MAX_BYTES = 800 * 1024;
