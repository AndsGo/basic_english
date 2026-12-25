import { getDictationRevision, type DictationItem, type DictationSession, type DictationSource, type DictationSummary } from '../domain/dictation';

export type DictationLoadResult =
  | { status: 'ready'; session: DictationSession; unsaved?: boolean }
  | { status: 'empty' | 'incompatible' | 'unavailable' };

// Keep the newest failed write for this app visit, including across component unmounts.
const unsavedSessions = new Map<string, DictationSession>();

function key(source: DictationSource, sourceId: string): string {
  return `basic-english-dictation-v1-${source}-${encodeURIComponent(sourceId)}`;
}

function isSummary(value: unknown): value is DictationSummary {
  if (!value || typeof value !== 'object') return false;
  const summary = value as DictationSummary;
  const counts = [summary.total, summary.firstCorrect, summary.retryCorrect, summary.shown, summary.skipped];
  return counts.every((count) => Number.isInteger(count) && count >= 0) && summary.total > 0
    && summary.total === summary.firstCorrect + summary.retryCorrect + summary.shown + summary.skipped;
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isSession(value: unknown, source: DictationSource, sourceId: string): value is DictationSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as DictationSession;
  if (session.schemaVersion !== 1 || session.source !== source || session.sourceId !== sourceId
    || typeof session.sessionId !== 'string' || !session.sessionId || typeof session.contentRevision !== 'string'
    || !Array.isArray(session.itemIds) || !session.itemIds.length
    || session.itemIds.some((id) => typeof id !== 'string' || !id)
    || new Set(session.itemIds).size !== session.itemIds.length
    || !Number.isInteger(session.currentIndex) || session.currentIndex < 0 || session.currentIndex > session.itemIds.length
    || !session.items || typeof session.items !== 'object'
    || !isDate(session.startedAt) || !isDate(session.updatedAt)) return false;
  const complete = session.currentIndex === session.itemIds.length;
  if (complete ? !isDate(session.completedAt) : session.completedAt !== undefined) return false;
  if (session.originalSessionId !== undefined || session.originalSummary !== undefined) {
    if (typeof session.originalSessionId !== 'string' || !session.originalSessionId || !isSummary(session.originalSummary)) return false;
  }
  if (session.originalItemIds !== undefined) {
    if (!Array.isArray(session.originalItemIds) || !session.originalItemIds.length
      || session.originalItemIds.some((id) => typeof id !== 'string' || !id)
      || new Set(session.originalItemIds).size !== session.originalItemIds.length) return false;
  }
  return session.itemIds.every((id, index) => {
    if (!Object.hasOwn(session.items, id)) return false;
    const item = session.items[id];
    if (!item || typeof item.draft !== 'string' || !Array.isArray(item.submittedAnswers)
      || item.submittedAnswers.length > 2 || item.submittedAnswers.some((answer) => typeof answer !== 'string' || !answer.trim())
      || ![null, 'first-correct', 'retry-correct', 'shown', 'skipped'].includes(item.outcome)) return false;
    if (index < session.currentIndex && item.outcome === null) return false;
    if (index > session.currentIndex && (item.outcome !== null || item.submittedAnswers.length || item.draft)) return false;
    if (item.outcome === null && item.submittedAnswers.length > 1) return false;
    if (item.outcome === 'first-correct' && item.submittedAnswers.length !== 1) return false;
    if (item.outcome === 'retry-correct' && item.submittedAnswers.length !== 2) return false;
    if (item.outcome === 'skipped' && item.submittedAnswers.length > 1) return false;
    return true;
  });
}

export function loadDictationProgress(source: DictationSource, sourceId: string, items: DictationItem[]): DictationLoadResult {
  let stored: string | null;
  const unsaved = unsavedSessions.get(key(source, sourceId));
  if (unsaved) {
    stored = JSON.stringify(unsaved);
  } else {
    try {
      stored = window.localStorage.getItem(key(source, sourceId));
    } catch {
      return { status: 'unavailable' };
    }
  }
  if (!stored) return { status: 'empty' };
  try {
    const session: unknown = JSON.parse(stored);
    if (!isSession(session, source, sourceId)) return { status: 'incompatible' };
    const byId = new Map(items.map((item) => [item.id, item]));
    const selected = session.itemIds.map((id) => byId.get(id));
    if (selected.some((item) => !item) || getDictationRevision(selected as DictationItem[]) !== session.contentRevision) {
      return { status: 'incompatible' };
    }
    return { status: 'ready', session, ...(unsaved ? { unsaved: true } : {}) };
  } catch {
    return { status: 'incompatible' };
  }
}

export function saveDictationProgress(session: DictationSession): boolean {
  try {
    window.localStorage.setItem(key(session.source, session.sourceId), JSON.stringify(session));
    unsavedSessions.delete(key(session.source, session.sourceId));
    return true;
  } catch {
    unsavedSessions.set(key(session.source, session.sourceId), session);
    return false;
  }
}
