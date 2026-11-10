import catalog from './storybookCatalog.json';

export interface WordDictationRule {
  acceptedAlternatives?: string[];
  exclusionReason?: string;
}

export interface StoryDictationItem {
  id: string;
  pageIndex: number;
  text: string;
  chinese?: string;
  acceptedAlternatives?: string[];
}

// Isolated audio cannot establish which spelling/sense was intended. These
// words remain available in Study and in sentence dictation with context.
const ambiguousWords = [
  'a', 'air', 'all', 'ant', 'ate', 'be', 'bee', 'berry', 'birth', 'blue',
  'board', 'brake', 'bread', 'but', 'buy', 'by', 'cell', 'cent', 'coarse',
  'cord', 'course', 'dear', 'die', 'do', 'eye', 'fair', 'fir', 'flea',
  'flour', 'flower', 'for', 'fore', 'four', 'fowl', 'great', 'hair',
  'hear', 'here', 'higher', 'hole', 'hour', 'i', 'idle', 'in', 'knew',
  'knight', 'knot', 'know', 'lead', 'led', 'loan', 'made', 'mail', 'male',
  'meat', 'meet', 'morning', 'muscle', 'new', 'night', 'no', 'nose', 'not',
  'one', 'or', 'our', 'pail', 'pain', 'pair', 'past', 'pause', 'peace',
  'pear', 'piece', 'plain', 'plane', 'poor', 'principal', 'profit', 'rain',
  'raise', 'rap', 'ray', 'read', 'red', 'reed', 'right', 'ring', 'road',
  'role', 'roll', 'root', 'rose', 'sail', 'sale', 'scene', 'sea', 'see',
  'seem', 'sew', 'shoe', 'sight', 'so', 'sole', 'some', 'son', 'stair',
  'stationary', 'steal', 'steel', 'straight', 'suite', 'sun', 'sweet',
  'tail', 'tale', 'tea', 'their', 'there', 'threw', 'through', 'thyme',
  'tide', 'time', 'to', 'toe', 'too', 'two', 'vain', 'wait', 'waist',
  'waste', 'way', 'weak', 'wear', 'weather', 'week', 'weight', 'where',
  'which', 'whole', 'wine', 'wood', 'wore', 'worn', 'write', 'you',
  // Pronunciation without a sentence is unreliable for these taught senses.
  'bow', 'close', 'live', 'minute', 'present', 'record', 'tear', 'use', 'wind', 'wound',
];

export const wordDictationRules: Record<string, WordDictationRule> = Object.fromEntries(
  ambiguousWords.map(id => [id, { exclusionReason: 'Practise this word in a sentence to make its spelling and meaning clear.' }]),
);

// Reviewed regional spelling alternatives; never infer these during checking.
Object.assign(wordDictationRules, {
  behavior: { acceptedAlternatives: ['behaviour'] },
  color: { acceptedAlternatives: ['colour'] },
  gray: { acceptedAlternatives: ['grey'] },
  harbor: { acceptedAlternatives: ['harbour'] },
  humor: { acceptedAlternatives: ['humour'] },
  organization: { acceptedAlternatives: ['organisation'] },
  plough: { acceptedAlternatives: ['plow'] },
});

// Each index below was reviewed as one complete, manageable sentence. Reading
// pages containing multiple sentences are not automatically split at runtime.
const selectedPages: Record<string, number[]> = {
  'story-01-friend': [3], // Avoid unfamiliar proper-name spellings in audio-only practice.
  'under-the-chair': [0, 1, 2, 3],
  'give-a-book': [1, 2],
  'story-04-enough': [0, 2, 3],
  'story-05-left': [0, 1, 2, 3],
  'story-06-repeat': [0, 2],
  'story-07-rest': [0, 2, 3],
  'story-08-family': [0, 2, 3],
  'story-09-rain': [0, 1, 2, 3],
  'story-10-record': [0, 1, 2, 3],
  'because-my-friend-is-happy': [0, 1, 2, 3],
  'story-12-will': [0, 1, 2],
  'story-13-cat': [0, 1, 2, 3],
  'story-14-cloth': [0, 1, 2],
  'story-15-middle': [0, 1, 2, 3],
  'story-16-equal': [2, 3], // Avoid asking learners to guess digit versus word notation.
  'story-17-shade': [0, 1, 2, 3],
  'story-18-pocket': [0, 1, 2, 3],
  'story-19-soup': [0, 1, 2, 3],
  'story-20-drawer': [0, 1, 2, 3],
  'story-21-while': [0, 1, 2],
  'story-22-example': [0, 2, 3],
  'story-23-selection': [0, 1, 3],
  'story-24-cause': [1, 2],
  'story-25-purpose': [0, 1, 2, 3],
  'story-26-loss': [0, 1, 3],
  'story-27-rule': [0, 1, 2, 3],
  'story-28-journey': [0, 1, 2, 3],
  'story-29-group': [1, 3],
  'story-30-dirty': [0, 1, 2, 3],
  'story-31-dry': [1, 2, 3],
  'story-32-art': [0, 1, 2],
  'story-33-distance': [0, 1, 2, 3],
  'story-34-growth': [0, 1, 2, 3],
  'story-35-support': [0, 2],
  'story-36-opinion': [1],
  'story-37-river': [0, 1, 2, 3],
  'story-38-seed': [0, 1, 2, 3],
  'story-39-across': [0, 1, 2, 3],
  'story-40-receipt': [0, 1, 2, 3],
  'story-41-pull': [0, 1, 2],
  'story-42-solid': [0, 1, 3],
  'story-43-observation': [0],
  'story-44-parcel': [0, 2, 3],
  'story-45-news': [0, 2, 3],
  'story-46-between': [0, 1, 2],
  'story-47-slow': [0, 1, 3],
  'story-48-if': [1, 2],
  'story-49-thread': [0, 1, 2],
  'story-50-but': [0, 1, 2, 3],
  'story-51-so': [0, 1, 2],
  'story-52-why': [0, 1, 2],
  'open-the-box': [0, 1, 2, 3],
};

export const storyDictationItems: Record<string, StoryDictationItem[]> = Object.fromEntries(
  catalog.filter(story => story.ready && selectedPages[story.id]).map(story => [
    story.id,
    selectedPages[story.id].map(pageIndex => ({
      id: `${story.id}-dictation-page-${pageIndex + 1}`,
      pageIndex,
      text: story.pages[pageIndex].text,
      chinese: story.pages[pageIndex].chinese,
    })),
  ]),
);

// A contextual sentence containing the target word, explicitly selected from
// a multi-sentence page. Translation applies to this excerpt alone.
storyDictationItems['story-43-observation'].push({
  id: 'story-43-observation-dictation-page-1-observation',
  pageIndex: 1,
  text: 'That is my observation.',
  chinese: '这是我的观察。',
});

// The story uses the American form; either regional spelling is acceptable.
storyDictationItems['story-32-art'][1].acceptedAlternatives = ['I make a picture with colours.'];
