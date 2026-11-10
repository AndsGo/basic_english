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

// Practise every reading page in order, including pages with multiple sentences.
// New IDs invalidate older curated-subset sessions rather than resuming a short story.
export const storyDictationItems: Record<string, StoryDictationItem[]> = Object.fromEntries(
  catalog.filter(story => story.ready).map(story => [
    story.id,
    story.pages.map((page, pageIndex) => ({
      id: `${story.id}-dictation-full-page-${pageIndex + 1}`,
      pageIndex,
      text: page.text,
      chinese: page.chinese,
    })),
  ]),
);

// Audio cannot distinguish digits from their written number words.
const numberAlternatives: Record<string, string> = {
  'story-16-equal': 'This table has two cups.',
  'story-29-group': 'Three persons come to work in the garden.',
  'story-36-opinion': 'My friend and I look at two cups.',
  'story-46-between': 'My friend finds it between the two things.',
  'story-48-if': 'I will do one of two things tomorrow.',
};
for (const [storyId, text] of Object.entries(numberAlternatives)) {
  const item = storyDictationItems[storyId].find(page => /\d/.test(page.text))!;
  item.acceptedAlternatives = [text];
}

// The story uses the American form; either regional spelling is acceptable.
storyDictationItems['story-32-art'][1].acceptedAlternatives = ['I make a picture with colours.'];
