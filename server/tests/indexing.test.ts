import { describe, it, expect } from 'vitest';
import {
  TELUGU_SECTIONS, ENGLISH_SECTIONS,
  teluguSection, englishSection, compareNames, suggestTeluguName,
} from '../src/services/indexing.js';

describe('sections', () => {
  it('exposes the 34 Telugu sections in book order', () => {
    expect(TELUGU_SECTIONS).toHaveLength(34);
    expect(TELUGU_SECTIONS[0]).toBe('అ');
    expect(TELUGU_SECTIONS.at(-1)).toBe('హ');
  });

  it('exposes A-Z plus a catch-all English section', () => {
    expect(ENGLISH_SECTIONS).toHaveLength(27);
    expect(ENGLISH_SECTIONS[0]).toBe('A');
    expect(ENGLISH_SECTIONS.at(-1)).toBe('#');
  });
});

describe('teluguSection', () => {
  it('files a consonant-initial name under its base consonant', () => {
    expect(teluguSection('కృష్ణ మోహన్')).toBe('క');   // vowel sign ignored
    expect(teluguSection('కోటేశ్వర రావు')).toBe('క');
    expect(teluguSection('మల్లేశ్')).toBe('మ');
  });

  it('files a vowel-initial name under that vowel', () => {
    expect(teluguSection('అనిల్')).toBe('అ');
    expect(teluguSection('ఆదిత్య')).toBe('ఆ');
  });

  it('folds letters that have no section of their own', () => {
    expect(teluguSection('ఛాయ')).toBe('చ');   // ఛ -> చ
    expect(teluguSection('ధనుష్')).toBe('ద');  // ధ -> ద
    expect(teluguSection('భాస్కర్')).toBe('బ'); // భ -> బ
    expect(teluguSection('ళ')).toBe('ల');       // ళ -> ల
    expect(teluguSection('ణ')).toBe('న');       // ణ -> న
  });

  it('ignores leading whitespace and punctuation', () => {
    expect(teluguSection('  కిరణ్')).toBe('క');
  });

  it('returns the catch-all for a non-Telugu or empty name', () => {
    expect(teluguSection('Kiran')).toBe('#');
    expect(teluguSection('')).toBe('#');
  });
});

describe('englishSection', () => {
  it('uses the first letter, uppercased', () => {
    expect(englishSection('Krishna Mohan')).toBe('K');
    expect(englishSection('  aadi rao')).toBe('A'); // AA collapses into A
  });

  it('returns the catch-all for names that do not start with a letter', () => {
    expect(englishSection('9 Star Farms')).toBe('#');
    expect(englishSection('కిరణ్')).toBe('#');
  });
});

describe('compareNames', () => {
  it('sorts Telugu names in Telugu collation order', () => {
    const names = ['కోటేశ్వర రావు', 'కమల', 'కిరణ్'];
    expect([...names].sort((a, b) => compareNames(a, b, 'te'))).toEqual([
      'కమల', 'కిరణ్', 'కోటేశ్వర రావు',
    ]);
  });

  it('sorts English names case-insensitively', () => {
    const names = ['kiran', 'Krishna', 'Kamala'];
    expect([...names].sort((a, b) => compareNames(a, b, 'en'))).toEqual([
      'Kamala', 'kiran', 'Krishna',
    ]);
  });
});

describe('suggestTeluguName', () => {
  it('offers a best-effort Telugu spelling the user can edit', () => {
    expect(suggestTeluguName('Kiran')).toBe('కిరన్');
    expect(suggestTeluguName('Rama')).toBe('రమ');
    expect(suggestTeluguName('')).toBe('');
  });
});
