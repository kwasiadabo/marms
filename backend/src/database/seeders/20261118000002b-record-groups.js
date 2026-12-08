/**
 * Seeder: the starting arrangement of the Manhyia Archives, taken from the record groups and classes the archive
 * publishes on its website (manhyiaarchives.org, "Holdings" and the class lists of MAG 2, 4, 7, 9/A2, 10 and 21).
 *
 * Only groups with a published code are set up. Groups listed without a code (the Kumasihene/Asantehene Native
 * Court, the Stool Histories of the JEK group, the finding aid on cocoa affairs, the KTC supplementary list and the
 * legislation on lands) are left for staff to add with the codes they use. Classes are set up only where their
 * numbers are published. Everything here can be renamed, recoded, added to or retired by staff afterwards.
 *
 * The seeder only adds what is missing, so it never overwrites changes staff have made, and it runs in every
 * environment, production included.
 *
 * @author Kwasi Adabo Boakye
 */

import { models } from '../models/index.js';

const SOURCE = 'Set up from the class lists published on manhyiaarchives.org; check against the reading-room lists.';

export const RECORD_GROUPS = [
  {
    code: 'MAG 1',
    name: 'Kumasi Traditional Council',
    classes: [['1', 'General Records']],
  },
  {
    code: 'MAG 2',
    name: "Asantehene's Private Secretary's Office",
    classes: [
      ['1', 'General Records', '1943-1998'],
      ['2', 'Personal Letters'],
      ['2/1', 'Personal Letters of Nana Prempeh I', '1904-1930'],
      ['2/2', 'Personal Letters of Nana Osei Agyeman Prempeh II', '1930-1958'],
      ['2/3', 'Personal Letters of Nana Opoku Ware II', '1971-1981'],
      ['3', 'Personal Files of Asantehene', '1950-1979'],
      ['4', "Correspondence of Otumfuo's Children and Relatives", '1950-1970'],
      ['5', 'Visits and Appointments', '1953-1980'],
    ],
  },
  {
    code: 'MAG 4',
    name: "Asantehene's Treasury",
    classes: [
      ['1', 'General Records', '1943-1969'],
      ['2', 'Tributes (Cocoa and Quarry)', '1942-1960'],
      ['3', 'Organisations and Institutions', '1943-1958'],
      ['4', 'Treasuries', '1943-1956'],
      ['5', 'Personal Records', '1945-1959'],
      ['6', 'Water Supplies and Water Wells', '1946-1955'],
      ['7', 'Matters Relating to Courts', '1945-1948'],
      ['8', 'Education', '1945-1956'],
      ['9', 'Ashanti National Funds', '1945-1957'],
      ['10', 'Rent and Leases', '1943-1958'],
      ['11', 'Concessions', '1946-1957'],
      ['12', 'Finance Matters', '1949-1958'],
      ['13', 'Estimates', '1945-1958'],
      ['14', 'Reports', '1948-1957'],
      ['15', 'Minutes of Meetings', '1948-1953'],
    ],
  },
  {
    code: 'MAG 7',
    name: "Chief Court Registrar's Office",
    classes: [
      ['1', 'General Records', '1947-1963'],
      ['2', 'Native and Area Courts Matters', '1944-1957'],
      [
        '3',
        'Judgments and Rulings from the West African Court of Appeal and the Supreme Court of Gold Coast (copies)',
        '1947-1951',
      ],
      ['4', 'Court Returns', '1948-1954'],
      ['5', 'Kumasi Municipal Court Chief Registrar', '1960-1963'],
      ['6', 'Personal Files', '1947-1961'],
    ],
  },
  { code: 'MAG 9/A2', name: "Asantehene's Native Court A2", classes: [['2', 'A2 Dockets']] },
  { code: 'MAG 10', name: "Asantehene's Native Court B", classes: [['2', 'Court Dockets']] },
  { code: 'MAG 10/3', name: "Asantehene's Native Court B3", classes: [] },
  { code: 'MAG 10/4', name: "Asantehene's Native Court B4", classes: [] },
  { code: 'MAG 10/5', name: "Asantehene's Native Court B5", classes: [] },
  { code: 'MAG 11', name: "Asantehene's Native Court C", classes: [] },
  { code: 'MAG 12', name: "Asantehene's Native Court D (Appam)", classes: [] },
  {
    code: 'MAG 21',
    name: 'Asante Confederacy / Asanteman Council',
    classes: [
      ['1', 'General Records'],
      ['2', 'Native Affairs'],
      ['2/1', 'Native Affairs: General'],
    ],
  },
  { code: 'MAG 22', name: 'Government Publications', classes: [] },
];

/**
 * Adds the record groups and classes that do not exist yet.
 *
 * @returns {Promise<void>}
 */
export async function up() {
  for (const g of RECORD_GROUPS) {
    const [unit] = await models.Unit.findOrCreate({
      where: { code: g.code },
      defaults: { code: g.code, name: g.name, description: SOURCE },
    });
    for (const [code, title, dateRange] of g.classes) {
      await models.RecordClass.findOrCreate({
        where: { unitId: unit.id, code },
        defaults: { unitId: unit.id, code, title, dateRange: dateRange ?? null },
      });
    }
  }
}

/**
 * Intentionally does nothing: records may already be placed in these groups and classes.
 *
 * @returns {Promise<void>}
 */
export async function down() {}
