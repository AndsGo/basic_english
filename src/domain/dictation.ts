export type DictationSource = 'flashcards' | 'story';
export type DictationOutcome = 'first-correct' | 'retry-correct' | 'shown' | 'skipped';

export interface DictationItem {
  id: string;
  text: string;
  acceptedAlternatives?: string[];
  exampleAudioText?: string;
  contextClue?: string;
  requiresContext?: boolean;
}

export interface DictationItemState {
  draft: string;
  submittedAnswers: string[];
  outcome: DictationOutcome | null;
}

export interface DictationSummary {
  total: number;
  firstCorrect: number;
  retryCorrect: number;
  shown: number;
  skipped: number;
}

export interface DictationSession {
  schemaVersion: 1;
  sessionId: string;
  source: DictationSource;
  sourceId: string;
  contentRevision: string;
  itemIds: string[];
  currentIndex: number;
  items: Record<string, DictationItemState>;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  originalSessionId?: string;
  originalSummary?: DictationSummary;
  originalItemIds?: string[];
}

// Sentence punctuation separates tokens; only internal apostrophes/hyphens remain lexical.
export function normalizeDictationAnswer(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'")
    .replace(/[.,!?;:…“”"()[\]{}—–/\\]/g, ' ')
    .replace(/(?<![\p{L}\p{N}])['-]|['-](?![\p{L}\p{N}])/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function gradeDictationAnswer(answer: string, item: DictationItem): boolean {
  const normalized = normalizeDictationAnswer(answer);
  return normalized.length > 0 && [item.text, ...(item.acceptedAlternatives ?? [])]
    .some((target) => normalizeDictationAnswer(target) === normalized);
}

export function selectDictationItems<T extends DictationItem>(items: T[], startIndex = 0, limit = 10): T[] {
  return items.slice(Math.max(0, startIndex), Math.max(0, startIndex) + Math.max(0, limit));
}

export function getDictationRevision(items: DictationItem[]): string {
  // Exact serialized grading metadata avoids hash collisions and stays independent of UI metadata.
  return JSON.stringify(items.map(({ id, text, acceptedAlternatives }) => [id, text, acceptedAlternatives ?? []]));
}

export function createDictationSession({ source, sourceId, items, sessionId = crypto.randomUUID(), now = new Date().toISOString() }: {
  source: DictationSource;
  sourceId: string;
  items: DictationItem[];
  sessionId?: string;
  now?: string;
}): DictationSession {
  if (!items.length || new Set(items.map((item) => item.id)).size !== items.length) {
    throw new Error('Dictation requires at least one item with unique IDs.');
  }
  return {
    schemaVersion: 1, sessionId, source, sourceId,
    contentRevision: getDictationRevision(items), itemIds: items.map((item) => item.id), currentIndex: 0,
    items: Object.fromEntries(items.map((item) => [item.id, { draft: '', submittedAnswers: [], outcome: null }])),
    startedAt: now, updatedAt: now,
  };
}

function changeCurrent(session: DictationSession, update: (state: DictationItemState) => DictationItemState): DictationSession {
  const id = session.itemIds[session.currentIndex];
  const state = session.items[id];
  if (!state || state.outcome || session.completedAt) return session;
  const changed = update(state);
  if (changed === state) return session;
  return { ...session, items: { ...session.items, [id]: changed }, updatedAt: new Date().toISOString() };
}

export function updateDictationDraft(session: DictationSession, draft: string): DictationSession {
  return changeCurrent(session, (state) => state.draft === draft ? state : { ...state, draft });
}

export function submitDictationAnswer(session: DictationSession, item: DictationItem): DictationSession {
  if (item.id !== session.itemIds[session.currentIndex]) return session;
  return changeCurrent(session, (state) => {
    if (!normalizeDictationAnswer(state.draft) || state.submittedAnswers.includes(state.draft)) return state;
    const submittedAnswers = [...state.submittedAnswers, state.draft];
    const outcome = gradeDictationAnswer(state.draft, item)
      ? submittedAnswers.length === 1 ? 'first-correct' : 'retry-correct'
      : submittedAnswers.length === 2 ? 'shown' : null;
    return { ...state, submittedAnswers, outcome };
  });
}

export function revealDictationAnswer(session: DictationSession): DictationSession {
  return changeCurrent(session, (state) => ({ ...state, outcome: 'shown' }));
}

export function nextDictationItem(session: DictationSession): DictationSession {
  if (session.completedAt || !session.items[session.itemIds[session.currentIndex]]?.outcome) return session;
  const currentIndex = session.currentIndex + 1;
  const now = new Date().toISOString();
  return { ...session, currentIndex, updatedAt: now, ...(currentIndex === session.itemIds.length ? { completedAt: now } : {}) };
}

export function skipDictationItem(session: DictationSession): DictationSession {
  const updated = changeCurrent(session, (state) => ({ ...state, outcome: 'skipped' }));
  return updated === session ? session : nextDictationItem(updated);
}

export function summarizeDictation(session: DictationSession): DictationSummary {
  const outcomes = session.itemIds.map((id) => session.items[id].outcome);
  return {
    total: outcomes.length,
    firstCorrect: outcomes.filter((outcome) => outcome === 'first-correct').length,
    retryCorrect: outcomes.filter((outcome) => outcome === 'retry-correct').length,
    shown: outcomes.filter((outcome) => outcome === 'shown').length,
    skipped: outcomes.filter((outcome) => outcome === 'skipped').length,
  };
}

export function createDictationRetry(session: DictationSession, items: DictationItem[]): DictationSession | null {
  if (!session.completedAt) return null;
  const byId = new Map(items.map((item) => [item.id, item]));
  const retryItems = session.itemIds.filter((id) => session.items[id].outcome !== 'first-correct').map((id) => byId.get(id));
  if (!retryItems.length || retryItems.some((item) => !item)) return null;
  return {
    ...createDictationSession({ source: session.source, sourceId: session.sourceId, items: retryItems as DictationItem[] }),
    originalSessionId: session.originalSessionId ?? session.sessionId,
    originalSummary: session.originalSummary ?? summarizeDictation(session),
    originalItemIds: session.originalItemIds ?? session.itemIds,
  };
}

export function getNextDictationBatch<T extends DictationItem>(
  session: DictationSession,
  items: T[],
  limit = 10,
): T[] {
  const batchIds = session.originalItemIds ?? session.itemIds;
  let lastIndex = -1;
  for (const id of batchIds) {
    const index = items.findIndex((item) => item.id === id);
    if (index > lastIndex) lastIndex = index;
  }
  if (lastIndex < 0) return [];
  return selectDictationItems(items, lastIndex + 1, limit);
}

export interface DictationWordDifference {
  kind: 'equal' | 'changed' | 'missing' | 'extra';
  expected?: string;
  actual?: string;
}

export function diffDictationWords(answer: string, target: string): DictationWordDifference[] {
  const actual = normalizeDictationAnswer(answer).split(' ').filter(Boolean);
  const expected = normalizeDictationAnswer(target).split(' ').filter(Boolean);
  const cost = Array.from({ length: actual.length + 1 }, () => Array<number>(expected.length + 1).fill(0));
  for (let i = 0; i <= actual.length; i++) cost[i][0] = i;
  for (let j = 0; j <= expected.length; j++) cost[0][j] = j;
  for (let i = 1; i <= actual.length; i++) {
    for (let j = 1; j <= expected.length; j++) {
      cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + Number(actual[i - 1] !== expected[j - 1]));
    }
  }
  const result: DictationWordDifference[] = [];
  let i = actual.length;
  let j = expected.length;
  while (i || j) {
    if (i && j && cost[i][j] === cost[i - 1][j - 1] + Number(actual[i - 1] !== expected[j - 1])) {
      result.push({ kind: actual[i - 1] === expected[j - 1] ? 'equal' : 'changed', actual: actual[--i], expected: expected[--j] });
    } else if (j && cost[i][j] === cost[i][j - 1] + 1) {
      result.push({ kind: 'missing', expected: expected[--j] });
    } else {
      result.push({ kind: 'extra', actual: actual[--i] });
    }
  }
  return result.reverse();
}

export interface DictationCharacterDifference {
  kind: 'equal' | 'changed' | 'missing' | 'extra';
  expected?: string;
  actual?: string;
}

export function diffDictationCharacters(answer: string, target: string): DictationCharacterDifference[] {
  const actual = [...normalizeDictationAnswer(answer)];
  const expected = [...normalizeDictationAnswer(target)];
  const cost = Array.from({ length: actual.length + 1 }, () => Array<number>(expected.length + 1).fill(0));
  for (let i = 0; i <= actual.length; i++) cost[i][0] = i;
  for (let j = 0; j <= expected.length; j++) cost[0][j] = j;
  for (let i = 1; i <= actual.length; i++) {
    for (let j = 1; j <= expected.length; j++) {
      cost[i][j] = Math.min(
        cost[i - 1][j] + 1,
        cost[i][j - 1] + 1,
        cost[i - 1][j - 1] + Number(actual[i - 1] !== expected[j - 1]),
      );
    }
  }
  const raw: DictationCharacterDifference[] = [];
  let i = actual.length;
  let j = expected.length;
  while (i || j) {
    if (i && j && cost[i][j] === cost[i - 1][j - 1] + Number(actual[i - 1] !== expected[j - 1])) {
      raw.push({
        kind: actual[i - 1] === expected[j - 1] ? 'equal' : 'changed',
        actual: actual[--i],
        expected: expected[--j],
      });
    } else if (j && cost[i][j] === cost[i][j - 1] + 1) {
      raw.push({ kind: 'missing', expected: expected[--j] });
    } else {
      raw.push({ kind: 'extra', actual: actual[--i] });
    }
  }
  raw.reverse();

  const merged: DictationCharacterDifference[] = [];
  for (const part of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === part.kind) {
      if (prev.actual !== undefined || part.actual !== undefined) {
        prev.actual = `${prev.actual ?? ''}${part.actual ?? ''}`;
      }
      if (prev.expected !== undefined || part.expected !== undefined) {
        prev.expected = `${prev.expected ?? ''}${part.expected ?? ''}`;
      }
    } else if (prev && prev.kind !== 'equal' && part.kind !== 'equal') {
      prev.kind = 'changed';
      prev.actual = `${prev.actual ?? ''}${part.actual ?? ''}`;
      prev.expected = `${prev.expected ?? ''}${part.expected ?? ''}`;
    } else {
      merged.push({ ...part });
    }
  }
  return merged;
}

export function maskDictationClue(sentence: string, targetWord: string, fallbackDefinition?: string): string {
  const trimmedWord = targetWord.trim();
  if (!trimmedWord) return '';
  const escaped = trimmedWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(?=[^\\p{L}\\p{N}]|$)`, 'giu');
  if (exact.test(sentence)) {
    return sentence.replace(exact, '$1___');
  }
  const inflected = new RegExp(`(^|[^\\p{L}\\p{N}])(${escaped})(s|es|ed|ing)(?=[^\\p{L}\\p{N}]|$)`, 'giu');
  if (inflected.test(sentence)) {
    return sentence.replace(inflected, '$1___$3');
  }
  return fallbackDefinition ? `Meaning: ${fallbackDefinition}` : '';
}

export function getDictationLengthHint(targetText: string): string {
  const tokens = normalizeDictationAnswer(targetText).split(' ').filter(Boolean);
  if (tokens.length === 0) return '';
  if (tokens.length === 1) {
    const count = [...tokens[0]].length;
    return `${count} ${count === 1 ? 'letter' : 'letters'}`;
  }
  const lengths = tokens.map((token) => [...token].length).join(', ');
  return `${tokens.length} words (${lengths} letters)`;
}
