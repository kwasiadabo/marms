/**
 * Tests for reading a handwritten Archives Index: boxes carried down the rows, tidied former references, years read
 * from the dates as written, remarks, and empty rows skipped. The document is built with the same layout as the
 * Archives Index download.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect } from 'vitest';
import { zip } from '../src/utils/zip.js';
import { documentXml } from '../src/modules/units/archivesIndex.service.js';
import { readArchivesIndex, readYears, tidyReference } from '../src/modules/units/archivesIndexImport.js';

describe('reading an archives index', () => {
  it('reads the years out of the dates as written', () => {
    expect(readYears('1961')).toEqual({ yearStart: 1961, yearEnd: null });
    expect(readYears('1964-65')).toEqual({ yearStart: 1964, yearEnd: 1965 });
    expect(readYears('1964/1965')).toEqual({ yearStart: 1964, yearEnd: 1965 });
    expect(readYears('1985 -1992')).toEqual({ yearStart: 1985, yearEnd: 1992 });
    expect(readYears('1989 – 1990')).toEqual({ yearStart: 1989, yearEnd: 1990 });
    expect(readYears('Nov. 23 – Feb. 16')).toEqual({ yearStart: null, yearEnd: null });
    expect(readYears('1965 - 1960')).toEqual({ yearStart: 1965, yearEnd: null });
  });

  it('tidies former references', () => {
    expect(tidyReference('BAA/RLAA /105')).toBe('BAA/RLAA/105');
    expect(tidyReference('BAA/ RLAA/168')).toBe('BAA/RLAA/168');
    expect(tidyReference('BAA/RLAA/96,')).toBe('BAA/RLAA/96');
    expect(tidyReference('BC')).toBe('BC');
  });

  it('carries each box down its rows and reads every column', () => {
    const items = [
      {
        referenceCode: 'X1',
        shelfId: 's1',
        shelf: { name: 'GPL/A/1/1' },
        identifier: 'BAA/RLAA/1',
        title: 'First & only',
        dateExpression: '1964-65',
      },
      { referenceCode: 'X2', shelfId: 's1', shelf: { name: 'GPL/A/1/1' }, identifier: 'BAA/RLAA/2', title: 'Second' },
      {
        referenceCode: 'X3',
        shelfId: 's2',
        shelf: { name: 'GPL/A/1/2' },
        identifier: null,
        title: 'Third',
        yearStart: 1970,
      },
    ];
    const xml = documentXml({
      library: 'Manhyia Archives',
      year: 2026,
      sections: [{ name: 'Bureau of African Affairs', code: 'BAA', items }],
    });
    const [section] = readArchivesIndex(zip([{ name: 'word/document.xml', data: xml }]));
    expect(section.heading).toBe('BUREAU OF AFRICAN AFFAIRS');
    expect(section.entries).toHaveLength(3);
    expect(section.entries[0]).toMatchObject({
      row: 1,
      shelf: 'GPL/A/1/1',
      identifier: 'BAA/RLAA/1',
      title: 'First & only',
      dateExpression: '1964-65',
      yearStart: 1964,
      yearEnd: 1965,
      remarks: 'X1',
    });
    expect(section.entries[1]).toMatchObject({ shelf: 'GPL/A/1/1', identifier: 'BAA/RLAA/2', dateExpression: null });
    expect(section.entries[2]).toMatchObject({ shelf: 'GPL/A/1/2', identifier: null, yearStart: 1970 });
  });

  it('refuses a file that is not a Word document', () => {
    expect(() => readArchivesIndex(zip([{ name: 'a.txt', data: 'x' }]))).toThrow(/not a Word document/);
    expect(() => readArchivesIndex(Buffer.from('plain text, not a zip at all'))).toThrow(/Not a ZIP/);
  });
});
