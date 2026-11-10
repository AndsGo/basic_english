import { describe, expect, it } from 'vitest';
import { createDictationRetry, createDictationSession, diffDictationWords, getDictationRevision, gradeDictationAnswer, nextDictationItem, normalizeDictationAnswer, revealDictationAnswer, selectDictationItems, skipDictationItem, submitDictationAnswer, summarizeDictation, updateDictationDraft } from './dictation';

const items = [{ id: 'book', text: 'book' }, { id: 'give', text: 'She gives me a book.' }, { id: 'to', text: 'to', acceptedAlternatives: ['too', 'two'] }];
const create = () => createDictationSession({ source: 'flashcards', sourceId: 'course', items });

describe('dictation grading', () => {
  it.each([
    ['  BOOK!  ', 'book', true], ['give', 'gives', false], ['were', 'we’re', false],
    ["we're", 'we’re', true], ['icecream', 'ice cream', false], ['ice,cream', 'ice cream', true],
    ['well known', 'well-known', false], ['“Book”', 'book', true], ['ｂｏｏｋ', 'book', true],
    ['...', 'book', false],
  ])('grades %s against %s', (answer, text, correct) => {
    expect(gradeDictationAnswer(answer, { id: 'test', text })).toBe(correct);
  });
  it('accepts only reviewed alternatives', () => {
    expect(gradeDictationAnswer('two', items[2])).toBe(true);
    expect(gradeDictationAnswer('tow', items[2])).toBe(false);
  });
  it('defines punctuation normalization and preserves lexical apostrophes', () => {
    expect(normalizeDictationAnswer("  (We're): well-known; yes/no—'book'!  ")).toBe("we're well-known yes no book");
  });
  it('aligns a missing or extra word without marking later words incorrect', () => {
    expect(diffDictationWords('She gives a book', 'She gives me a book')).toEqual([
      { kind: 'equal', actual: 'she', expected: 'she' }, { kind: 'equal', actual: 'gives', expected: 'gives' },
      { kind: 'missing', expected: 'me' }, { kind: 'equal', actual: 'a', expected: 'a' }, { kind: 'equal', actual: 'book', expected: 'book' },
    ]);
    expect(diffDictationWords('a big book', 'a book').filter((diff) => diff.kind !== 'equal')).toEqual([{ kind: 'extra', actual: 'big' }]);
    expect(diffDictationWords('She give', 'She gives')[1]).toEqual({ kind: 'changed', actual: 'give', expected: 'gives' });
  });
});

describe('dictation sessions', () => {
  it('does not wrap queues or start an empty session', () => {
    expect(selectDictationItems(items, 2)).toEqual([items[2]]);
    expect(selectDictationItems(items, 3)).toEqual([]);
    expect(() => createDictationSession({ source: 'story', sourceId: 'x', items: [] })).toThrow();
  });
  it('requires editing after a failed submission and allows one retry', () => {
    let session = create();
    expect(submitDictationAnswer(session, items[0])).toBe(session);
    session = submitDictationAnswer(updateDictationDraft(session, 'bad'), items[0]);
    expect(session.items.book.outcome).toBeNull();
    expect(submitDictationAnswer(session, items[0])).toBe(session);
    session = submitDictationAnswer(updateDictationDraft(session, 'book'), items[0]);
    expect(session.items.book.outcome).toBe('retry-correct');
    expect(updateDictationDraft(session, 'changed')).toBe(session);
    expect(submitDictationAnswer(session, items[0])).toBe(session);
    expect(session.currentIndex).toBe(0);
  });
  it('reveals after the second failure, preserves the draft and advances explicitly', () => {
    let session = submitDictationAnswer(updateDictationDraft(create(), 'bad'), items[0]);
    session = submitDictationAnswer(updateDictationDraft(session, 'worse'), items[0]);
    expect(session.items.book).toEqual({ draft: 'worse', submittedAnswers: ['bad', 'worse'], outcome: 'shown' });
    expect(nextDictationItem(session).currentIndex).toBe(1);
  });
  it('summarizes outcomes and keeps original results through repeated retry passes', () => {
    let session = submitDictationAnswer(updateDictationDraft(create(), 'book'), items[0]);
    session = nextDictationItem(session);
    session = nextDictationItem(revealDictationAnswer(session));
    session = skipDictationItem(session);
    expect(session.completedAt).toBeDefined();
    expect(summarizeDictation(session)).toEqual({ total: 3, firstCorrect: 1, retryCorrect: 0, shown: 1, skipped: 1 });
    const retry = createDictationRetry(session, items)!;
    expect(retry.itemIds).toEqual(['give', 'to']);
    expect(retry.originalSummary).toEqual(summarizeDictation(session));
    const secondRetry = createDictationRetry(skipDictationItem(skipDictationItem(retry)), items)!;
    expect(secondRetry.originalSessionId).toBe(session.sessionId);
    expect(secondRetry.originalSummary).toEqual(summarizeDictation(session));
  });
  it('does not retry incomplete or all-first-correct sessions', () => {
    expect(createDictationRetry(create(), items)).toBeNull();
    let session = createDictationSession({ source: 'story', sourceId: 'x', items: [items[0]] });
    session = nextDictationItem(submitDictationAnswer(updateDictationDraft(session, 'book'), items[0]));
    expect(createDictationRetry(session, items)).toBeNull();
  });
  it('revisions include accepted alternatives and order', () => {
    expect(getDictationRevision(items)).not.toBe(getDictationRevision([...items].reverse()));
    expect(getDictationRevision(items)).not.toBe(getDictationRevision(items.map(({ id, text }) => ({ id, text }))));
  });
});
