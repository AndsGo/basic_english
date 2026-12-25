import { describe, expect, it } from 'vitest';
import catalog from './storybookCatalog.json';
import { basicEnglishCourse } from './course';
import { storyDictationItems, wordDictationRules } from './dictation';
import { gradeDictationAnswer, maskDictationClue } from '../domain/dictation';
import { loadDictationProgress, saveDictationProgress } from '../storage/dictationProgress';
import { createDictationSession } from '../domain/dictation';

describe('reviewed dictation content', () => {
  it('covers every page of every ready story with complete text and matching translation', () => {
    const ready = catalog.filter(story => story.ready);
    expect(Object.keys(storyDictationItems).sort()).toEqual(ready.map(story => story.id).sort());
    const ids = new Set<string>();
    for (const story of ready) {
      const items = storyDictationItems[story.id];
      expect(items.length, story.id).toBe(4);
      expect(items.length, story.id).toBe(story.pages.length);
      expect(items.map(item => item.pageIndex), story.id).toEqual([0, 1, 2, 3]);
      for (const item of items) {
        expect(ids.has(item.id), item.id).toBe(false);
        ids.add(item.id);
        const page = story.pages[item.pageIndex];
        expect(page, item.id).toBeDefined();
        expect(item.text, item.id).toBe(page.text);
        expect(item.text.trim(), item.id).toBe(item.text);
        expect(item.text, item.id).toMatch(/[.!?]["']?$/);
        expect(item.chinese, item.id).toBe(page.chinese);
      }
    }
  });

  it('includes all four Week 1 pages, including names and both sentences on page two', () => {
    expect(storyDictationItems['story-01-friend'].map(item => item.text)).toEqual([
      'My name is Li.', 'This is Anna. She is kind.', 'Anna is my friend.', 'I study English with my friend.',
    ]);
  });

  it('accepts spoken number words as well as digits on every numeric page', () => {
    const numeric = Object.values(storyDictationItems).flat().filter(item => /\d/.test(item.text));
    expect(numeric).toHaveLength(5);
    for (const item of numeric) {
      expect(gradeDictationAnswer(item.text, item)).toBe(true);
      expect(item.acceptedAlternatives).toHaveLength(1);
      expect(gradeDictationAnswer(item.acceptedAlternatives![0], item)).toBe(true);
    }
  });

  it('does not resume an old one-prompt session as if it covered the full story', () => {
    const sourceId = 'story-01-friend';
    const old = createDictationSession({ source: 'story', sourceId, items: [{ id: `${sourceId}-dictation-page-4`, text: 'I study English with my friend.' }] });
    saveDictationProgress(old);
    expect(loadDictationProgress('story', sourceId, storyDictationItems[sourceId]).status).toBe('incompatible');
    localStorage.clear();
  });

  it('marks ambiguous isolated pronunciations as requiring context clues without accepting a different taught sense', () => {
    for (const id of ['i', 'eye', 'be', 'bee', 'see', 'sea', 'right', 'write', 'read', 'red', 'there', 'their', 'to', 'two', 'for', 'four', 'one', 'sun', 'son', 'record', 'wind']) {
      expect(wordDictationRules[id].requiresContext, id).toBe(true);
      expect(wordDictationRules[id].acceptedAlternatives, id).toBeUndefined();
    }
    for (const word of basicEnglishCourse.words) {
      if (wordDictationRules[word.id]?.requiresContext) {
        const clue = maskDictationClue(word.example, word.text, word.definition);
        expect(clue, word.id).toContain('___');
      }
    }
    expect(wordDictationRules.book).toBeUndefined();
  });

  it('accepts only explicit reviewed regional spellings', () => {
    expect(wordDictationRules.color.acceptedAlternatives).toEqual(['colour']);
    expect(wordDictationRules.gray.acceptedAlternatives).toEqual(['grey']);
    expect(storyDictationItems['story-32-art'][1].acceptedAlternatives).toEqual(['I make a picture with colours.']);
    for (const rule of Object.values(wordDictationRules)) {
      expect(Boolean(rule.requiresContext) !== Boolean(rule.acceptedAlternatives)).toBe(true);
    }
  });
});
