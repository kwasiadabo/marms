/**
 * Unit tests for formatting helpers, item labels and permission-filtered navigation.
 *
 * @author Kwasi Adabo Boakye
 */

import { describe, it, expect } from 'vitest';
import { humanize, fmtBytes } from '../../src/utils/format.js';
import { itemDates } from '../../src/features/items/labels.js';
import { visibleNav } from '../../src/components/layout/nav.js';

describe('formatting', () => {
  it('humanises snake_case and camelCase identifiers', () => {
    expect(humanize('extentAndMedium')).toBe('Extent and medium');
    expect(humanize('partially_accepted')).toBe('Partially accepted');
    expect(humanize(null)).toBe('—');
  });
  it('formats byte sizes', () => {
    expect(fmtBytes(0)).toBe('0 B');
    expect(fmtBytes(1536)).toBe('1.5 KB');
  });
});

describe('item labels', () => {
  it('shows the dates as written, otherwise the year range', () => {
    expect(itemDates({ dateExpression: 'c. 1970s', yearStart: 1970 })).toBe('c. 1970s');
    expect(itemDates({ yearStart: 1963, yearEnd: 1964 })).toBe('1963–1964');
    expect(itemDates({})).toBe('Undated');
  });
});

describe('navigation', () => {
  it('shows only sections the user has permissions for', () => {
    const officer = visibleNav(['dashboard.view', 'items.read', 'files.upload']);
    const labels = officer.flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain('Records');
    expect(labels).not.toContain('Register a record');
    expect(labels).not.toContain('Users');
    expect(labels).not.toContain('Requests');
  });
});
