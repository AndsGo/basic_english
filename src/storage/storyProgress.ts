export interface StoryDictationProgress {
  attempts: number;
  firstCorrectPages: number;
  totalPages: number;
  lastAccuracy: number;
  bestAccuracy: number;
  stage: 'practiced' | 'mastered';
  dueAt?: string;
  lastPracticedAt: string;
}

export interface StoryProgress {
  read: boolean;
  answer?: { question: string; text: string; correct: boolean };
  sentence?: string;
  pageIndex?: number;
  lastOpenedAt?: string;
  dictation?: StoryDictationProgress;
}

function parseStoryDictationProgress(raw: unknown): StoryDictationProgress | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.attempts !== 'number' ||
    typeof record.firstCorrectPages !== 'number' ||
    typeof record.totalPages !== 'number' ||
    typeof record.lastAccuracy !== 'number' ||
    typeof record.bestAccuracy !== 'number' ||
    (record.stage !== 'practiced' && record.stage !== 'mastered') ||
    typeof record.lastPracticedAt !== 'string'
  ) {
    return undefined;
  }
  return {
    attempts: record.attempts,
    firstCorrectPages: record.firstCorrectPages,
    totalPages: record.totalPages,
    lastAccuracy: record.lastAccuracy,
    bestAccuracy: record.bestAccuracy,
    stage: record.stage,
    ...(typeof record.dueAt === 'string' ? { dueAt: record.dueAt } : {}),
    lastPracticedAt: record.lastPracticedAt,
  };
}

export function loadStoryProgress(storyId: string): StoryProgress {
  try {
    const stored = window.localStorage.getItem(`basic-english-story-${storyId}-progress`);
    const progress = stored ? JSON.parse(stored) : null;
    const dictation = parseStoryDictationProgress(progress?.dictation);
    return {
      read: progress?.read === true || window.localStorage.getItem(`basic-english-story-${storyId}-read`) === 'true',
      answer: progress?.answer,
      sentence: typeof progress?.sentence === 'string' ? progress.sentence : '',
      pageIndex: Number.isInteger(progress?.pageIndex) && progress.pageIndex >= 0 ? progress.pageIndex : undefined,
      lastOpenedAt: typeof progress?.lastOpenedAt === 'string' ? progress.lastOpenedAt : undefined,
      ...(dictation ? { dictation } : {}),
    };
  } catch {
    return { read: false, sentence: '' };
  }
}

export function saveStoryProgress(storyId: string, progress: StoryProgress): boolean {
  try {
    window.localStorage.setItem(`basic-english-story-${storyId}-progress`, JSON.stringify(progress));
    if (progress.read) window.localStorage.setItem(`basic-english-story-${storyId}-read`, 'true');
    return true;
  } catch {
    return false;
  }
}
