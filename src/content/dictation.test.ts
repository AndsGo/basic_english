import { describe, expect, it } from 'vitest';
import catalog from './storybookCatalog.json';
import { storyDictationItems, wordDictationRules } from './dictation';

describe('reviewed dictation content', () => {
  it('covers every ready story with one to four ordered, unique, verbatim sentences', () => {
    const ready = catalog.filter(story => story.ready);
    expect(Object.keys(storyDictationItems).sort()).toEqual(ready.map(story => story.id).sort());
    const ids = new Set<string>();
    for (const story of ready) {
      const items = storyDictationItems[story.id];
      expect(items.length, story.id).toBeGreaterThanOrEqual(1);
      expect(items.length, story.id).toBeLessThanOrEqual(4);
      expect(items.map(item => item.pageIndex), story.id).toEqual(items.map(item => item.pageIndex).sort((a, b) => a - b));
      for (const item of items) {
        expect(ids.has(item.id), item.id).toBe(false);
        ids.add(item.id);
        const page = story.pages[item.pageIndex];
        expect(page, item.id).toBeDefined();
        expect(page.text, item.id).toContain(item.text);
        expect(item.text.trim(), item.id).toBe(item.text);
        expect(item.text.split(/\s+/).length, item.id).toBeLessThanOrEqual(12);
        expect(item.text, item.id).not.toMatch(/\d/);
        expect(item.text, item.id).toMatch(/[.!?]["']?$/);
        // Quoted speech may put its question mark before the attribution.
        expect(item.text.match(/[.!?]/g)?.length, item.id).toBeLessThanOrEqual(item.text.includes('"') ? 2 : 1);
        if (item.text === page.text) expect(item.chinese, item.id).toBe(page.chinese);
      }
    }
  });

  it('uses an excerpt-specific translation for the observation sentence', () => {
    const item = storyDictationItems['story-43-observation'][1];
    expect(item.text).toBe('That is my observation.');
    expect(item.chinese).toBe('这是我的观察。');
    expect(item.chinese).not.toBe(catalog.find(story => story.id === 'story-43-observation')!.pages[1].chinese);
  });

  it('excludes ambiguous isolated pronunciations without accepting a different taught sense', () => {
    for (const id of ['i', 'eye', 'be', 'bee', 'see', 'sea', 'right', 'write', 'read', 'red', 'there', 'their', 'to', 'two', 'for', 'four', 'one', 'sun', 'son', 'record', 'wind']) {
      expect(wordDictationRules[id].exclusionReason, id).toBeTruthy();
      expect(wordDictationRules[id].acceptedAlternatives, id).toBeUndefined();
    }
    expect(wordDictationRules.book).toBeUndefined();
  });

  it('accepts only explicit reviewed regional spellings', () => {
    expect(wordDictationRules.color.acceptedAlternatives).toEqual(['colour']);
    expect(wordDictationRules.gray.acceptedAlternatives).toEqual(['grey']);
    expect(storyDictationItems['story-32-art'][1].acceptedAlternatives).toEqual(['I make a picture with colours.']);
    for (const rule of Object.values(wordDictationRules)) {
      expect(Boolean(rule.exclusionReason) !== Boolean(rule.acceptedAlternatives)).toBe(true);
    }
  });
});
