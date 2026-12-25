import { describe, expect, it } from 'vitest';
import { createDictationRetry, createDictationSession, diffDictationCharacters, diffDictationWords, getDictationLengthHint, getDictationRevision, getNextDictationBatch, gradeDictationAnswer, maskDictationClue, nextDictationItem, normalizeDictationAnswer, revealDictationAnswer, selectDictationItems, skipDictationItem, submitDictationAnswer, summarizeDictation, updateDictationDraft } from './dictation';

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
  it('computes character-level diffs, masked context clues, and length hints for word dictation', () => {
    expect(diffDictationCharacters('freind', 'friend')).toEqual([
      { kind: 'equal', actual: 'fr', expected: 'fr' },
      { kind: 'changed', actual: 'ei', expected: 'ie' },
      { kind: 'equal', actual: 'nd', expected: 'nd' },
    ]);
    expect(diffDictationCharacters('now', 'know')).toEqual([
      { kind: 'missing', expected: 'k' },
      { kind: 'equal', actual: 'now', expected: 'now' },
    ]);
    expect(diffDictationCharacters('books', 'book')).toEqual([
      { kind: 'equal', actual: 'book', expected: 'book' },
      { kind: 'extra', actual: 's' },
    ]);
    expect(maskDictationClue('He is kind.', 'he')).toBe('___ is kind.');
    expect(maskDictationClue('The shop sells food.', 'sell')).toBe('The shop ___s food.');
    expect(maskDictationClue('I take the bus.', 'transport', 'moving persons or things')).toBe('Meaning: moving persons or things');
    expect(getDictationLengthHint('friend')).toBe('6 letters');
    expect(getDictationLengthHint('get up')).toBe('2 words (3, 2 letters)');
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
    expect(secondRetry.originalItemIds).toEqual(['book', 'give', 'to']);
  });
  it('advances the next batch from the end of the original batch even after retrying an earlier missed item', () => {
    const deck = [
      { id: 'w1', text: 'book' },
      { id: 'w2', text: 'cup' },
      { id: 'w3', text: 'bag' },
      { id: 'w4', text: 'pen' },
      { id: 'w5', text: 'desk' },
    ];
    let firstRound = createDictationSession({ source: 'flashcards', sourceId: 'course', items: deck.slice(0, 3) });
    firstRound = nextDictationItem(revealDictationAnswer(firstRound)); // w1 missed
    firstRound = nextDictationItem(submitDictationAnswer(updateDictationDraft(firstRound, 'cup'), deck[1])); // w2 ok
    firstRound = nextDictationItem(submitDictationAnswer(updateDictationDraft(firstRound, 'bag'), deck[2])); // w3 ok
    const retry = createDictationRetry(firstRound, deck)!;
    expect(retry.itemIds).toEqual(['w1']);
    const completedRetry = nextDictationItem(submitDictationAnswer(updateDictationDraft(retry, 'book'), deck[0]));
    expect(getNextDictationBatch(completedRetry, deck, 3)).toEqual([deck[3], deck[4]]);
    const finalRound = createDictationSession({ source: 'flashcards', sourceId: 'course', items: [deck[3], deck[4]] });
    expect(getNextDictationBatch(finalRound, deck, 3)).toEqual([]);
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
