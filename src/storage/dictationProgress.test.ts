import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDictationRetry, createDictationSession, nextDictationItem, revealDictationAnswer, skipDictationItem, submitDictationAnswer, updateDictationDraft } from '../domain/dictation';
import { loadDictationProgress, saveDictationProgress } from './dictationProgress';

const items = [{ id: 'book', text: 'book' }, { id: 'key', text: 'key' }];
const create = () => createDictationSession({ source: 'flashcards', sourceId: 'course', items: [items[0]] });
const storageKey = 'basic-english-dictation-v1-flashcards-course';

beforeEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
afterEach(() => {
  vi.restoreAllMocks();
  saveDictationProgress(create());
  localStorage.clear();
});

describe('dictation storage', () => {
  it('restores draft and used attempt from a subset of the available source', () => {
    const session = submitDictationAnswer(updateDictationDraft(create(), 'wrong'), items[0]);
    expect(saveDictationProgress(session)).toBe(true);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session });
  });
  it('restores a resolved item before Next and completed retry with original summary', () => {
    const resolved = revealDictationAnswer(create());
    saveDictationProgress(resolved);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session: resolved });
    const retry = skipDictationItem(createDictationRetry(nextDictationItem(resolved), items)!);
    saveDictationProgress(retry);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session: retry });
  });
  it('isolates sources and existing learning records', () => {
    localStorage.setItem('basic-english-story-give-progress', '{"read":true}');
    saveDictationProgress(create());
    const story = createDictationSession({ source: 'story', sourceId: 'give', items });
    saveDictationProgress(story);
    expect(loadDictationProgress('story', 'give', items)).toEqual({ status: 'ready', session: story });
    expect(loadDictationProgress('flashcards', 'course', items).status).toBe('ready');
    expect(loadDictationProgress('story', 'other', items).status).toBe('empty');
    expect(localStorage.getItem('basic-english-story-give-progress')).toBe('{"read":true}');
  });
  it('rejects changed or removed content without removing the stored session', () => {
    saveDictationProgress(create());
    expect(loadDictationProgress('flashcards', 'course', [{ id: 'book', text: 'books' }]).status).toBe('incompatible');
    expect(loadDictationProgress('flashcards', 'course', []).status).toBe('incompatible');
    expect(localStorage.getItem(storageKey)).not.toBeNull();
  });
  it.each([
    '{', 'null', '{}',
    JSON.stringify({ ...create(), schemaVersion: 2 }),
    JSON.stringify({ ...create(), currentIndex: 8 }),
    JSON.stringify({ ...create(), items: { book: { draft: '', submittedAnswers: ['a', 'b', 'c'], outcome: 'shown' } } }),
    JSON.stringify({ ...create(), items: { book: { draft: '', submittedAnswers: [], outcome: 'first-correct' } } }),
    JSON.stringify({ ...create(), originalItemIds: [] }),
    JSON.stringify({ ...create(), originalItemIds: ['book', 'book'] }),
  ])('rejects malformed data %s', (stored) => {
    localStorage.setItem(storageKey, stored);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'incompatible' });
  });
  it('reports read and write failures without mutating in-memory practice', () => {
    const session = updateDictationDraft(create(), 'my draft');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(saveDictationProgress(session)).toBe(false);
    expect(session.items.book.draft).toBe('my draft');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session, unsaved: true });
    expect(loadDictationProgress('story', 'other', items)).toEqual({ status: 'unavailable' });
  });
  it('keeps the newest failed draft across remounts and clears fallback after a successful write', () => {
    const saved = create();
    saveDictationProgress(saved);
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const firstDraft = updateDictationDraft(saved, 'first draft');
    saveDictationProgress(firstDraft);
    const latestDraft = updateDictationDraft(firstDraft, 'newest draft');
    saveDictationProgress(latestDraft);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session: latestDraft, unsaved: true });
    expect(loadDictationProgress('story', 'course', items)).toEqual({ status: 'empty' });
    expect(loadDictationProgress('flashcards', 'course', [])).toEqual({ status: 'incompatible' });
    write.mockRestore();
    expect(saveDictationProgress(latestDraft)).toBe(true);
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session: latestDraft });
    localStorage.setItem(storageKey, JSON.stringify(saved));
    expect(loadDictationProgress('flashcards', 'course', items)).toEqual({ status: 'ready', session: saved });
  });
});
