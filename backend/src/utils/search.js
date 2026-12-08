/**
 * Helpers for text search in SQL Server.
 *
 * @author Kwasi Adabo Boakye
 */

/**
 * Turns what a person typed into a LIKE pattern that matches it anywhere in a column. The characters that LIKE
 * treats specially in SQL Server (%, _ and [) are escaped, so they are searched for literally.
 *
 * @param {string} text The search text.
 * @returns {string} The pattern, for example "%Nkrumah%".
 */
export const containsPattern = (text) => `%${String(text).replace(/[[%_]/g, (c) => `[${c}]`)}%`;

/**
 * Splits a search into its words, ignoring very short ones and keeping at most eight, so each word can be matched
 * separately ("pan african congress" finds "Congress of Pan-African ...").
 *
 * @param {string} q The search text.
 * @returns {string[]}
 */
export const searchWords = (q) =>
  String(q || '')
    .toLowerCase()
    .split(/[\s,;:"()]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .slice(0, 8);
