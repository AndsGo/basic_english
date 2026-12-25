import { describe, expect, it } from 'vitest';
import {
  buildStaticAudioPath,
  hashAudioText,
  normalizeAudioText,
  prepareTextForSynthesis,
  resolveAudioAccent,
} from './audioHash';
import { createStaticAudioLookup } from './audioManifest';

describe('audioHash and static audio manifest lookup', () => {
  it('normalizes whitespace consistently before hashing', () => {
    expect(normalizeAudioText('  Please   give me\nthe book.  ')).toBe('Please give me the book.');
    expect(hashAudioText('  book  ')).toBe(hashAudioText('book'));
    expect(hashAudioText('book')).toMatch(/^[0-9a-f]{16}$/);
    expect(hashAudioText('book')).not.toBe(hashAudioText('Book'));
  });

  it('prepares synthesis text by expanding pattern placeholders and stabilizing bare words', () => {
    expect(prepareTextForSynthesis('book')).toBe('book.');
    expect(prepareTextForSynthesis('get up')).toBe('get up.');
    expect(prepareTextForSynthesis('he')).toBe('"he.');
    expect(prepareTextForSynthesis('who')).toBe('"who.');
    expect(prepareTextForSynthesis('hour')).toBe('hour.');
    expect(prepareTextForSynthesis('Where is the bus?')).toBe('Where is the bus?');
    expect(prepareTextForSynthesis('This is {personOrThing}.')).toBe('This is person or thing.');
    expect(prepareTextForSynthesis('{pronoun} is {description}.')).toBe('pronoun is description.');
  });

  it('maps speech languages to US and UK accent packs and resolves manifest URLs', () => {
    expect(resolveAudioAccent('en-US')).toBe('us');
    expect(resolveAudioAccent('en-CA')).toBe('us');
    expect(resolveAudioAccent('en-GB')).toBe('gb');
    expect(resolveAudioAccent('en-AU')).toBe('gb');

    const bookHash = hashAudioText('book');
    const storyHash = hashAudioText('I drink water.');
    const lookup = createStaticAudioLookup({
      version: 1,
      format: 'm4a',
      us: [bookHash, storyHash],
      gb: [bookHash],
    });

    expect(lookup.resolveUrl('  book ', 'en-US', '/basic_english/')).toBe(
      `/basic_english/audio/us/${bookHash}.m4a`,
    );
    expect(lookup.resolveUrl('book', 'en-GB', '/basic_english/')).toBe(
      `/basic_english/audio/gb/${bookHash}.m4a`,
    );
    // Falls back across neural accents if only US is present before falling back to OS speechSynthesis
    expect(lookup.resolveUrl('I drink water.', 'en-GB', '/basic_english')).toBe(
      `/basic_english/audio/us/${storyHash}.m4a`,
    );
    expect(lookup.resolveUrl('Unlisted custom user sentence.', 'en-US', '/basic_english/')).toBeNull();
    expect(buildStaticAudioPath(bookHash, 'us', 'm4a', '/basic_english')).toBe(
      `/basic_english/audio/us/${bookHash}.m4a`,
    );
  });
});
