/**
 * Store of the archive's public settings (name, tagline, byline, address, contact email, reading-room and copy notices,
 * registration and privacy notice, idle sign-out time, fees and search-room rules), loaded once at start-up, with sensible defaults until they
 * arrive.
 *
 * @author Kwasi Adabo Boakye
 */

import { create } from 'zustand';

export const useInstitution = create((set) => ({
  name: 'Manhyia Archives',
  tagline: 'Manhyia Palace · Kumasi',
  byline: '',
  address: '',
  contactEmail: '',
  openingHours: '',
  maxItemsPerVisit: 10,
  minNoticeDays: 2,
  copiesNotice: '',
  publicRegistration: true,
  registrationNotice: '',
  idleTimeoutMinutes: 25,
  fees: null,
  maxFilesOut: 3,
  lastRequestTime: '15:00',
  closingTime: '16:00',
  setFromSettings: (s) =>
    set({
      name: s['institution.name'] || 'Manhyia Archives',
      tagline: s['institution.tagline'] || 'Manhyia Palace · Kumasi',
      byline: s['institution.byline'] || '',
      address: s['institution.address'] || '',
      contactEmail: s['institution.contactEmail'] || '',
      openingHours: s['readingRoom.openingHours'] || '',
      maxItemsPerVisit: Number(s['readingRoom.maxItemsPerVisit'] ?? 10),
      minNoticeDays: Number(s['readingRoom.minNoticeDays'] ?? 2),
      copiesNotice: s['copies.feesNotice'] || '',
      publicRegistration: s['security.publicRegistration'] !== false,
      registrationNotice: s['privacy.registrationNotice'] || '',
      idleTimeoutMinutes: Number(s['security.idleTimeoutMinutes'] ?? 25),
      fees: s['fees.schedule'] || null,
      maxFilesOut: Number(s['searchRoom.maxFilesOut'] ?? 3),
      lastRequestTime: s['searchRoom.lastRequestTime'] || '15:00',
      closingTime: s['searchRoom.closingTime'] || '16:00',
    }),
}));
