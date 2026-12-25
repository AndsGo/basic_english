import type { SpeechLanguage } from './speechService';

export type AudioAccent = 'us' | 'gb';

/**
 * Normalizes speakable text so UI playback lookups and build-time synthesis
 * always compute the exact same content key regardless of surrounding whitespace.
 */
export function normalizeAudioText(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

/**
 * Synchronous 64-bit deterministic hash (cyrb64, 16 lowercase hex chars).
 * Works identically in Node.js, modern browsers, non-HTTPS contexts, and jsdom.
 */
export function hashAudioText(text: string): string {
  const normalized = normalizeAudioText(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);

  const high = (h2 >>> 0).toString(16).padStart(8, '0');
  const low = (h1 >>> 0).toString(16).padStart(8, '0');
  return `${high}${low}`;
}

/**
 * Prepares normalized display text for neural TTS synthesis without altering its lookup hash:
 * 1. Expands pattern placeholders like "{personOrThing}" -> "person or thing".
 * 2. Appends a period to bare isolated words/phrases (e.g. "book" -> "book.")
 *    to stabilize StyleTTS2 / Kokoro vowel quality and terminal prosody.
 */
export function prepareTextForSynthesis(text: string): string {
  const normalized = normalizeAudioText(text);
  if (!normalized) return '';

  const expanded = normalized
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_, token: string) =>
      token
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/_/g, ' ')
        .toLowerCase(),
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!expanded) return '';

  if (!/[.!?;:]$/.test(expanded) && expanded.split(' ').length <= 2) {
    // Leading open quote shields initial /h/ from StyleTTS2 frame-0 plosive transient without closing-quote tail noise.
    if (/^(?:h(?!our\b|onor\b|onest\b)|wh(?:o|ole)\b)/i.test(expanded)) {
      return `"${expanded}.`;
    }
    return `${expanded}.`;
  }

  return expanded;
}

/**
 * Maps the app's 4 regional English voice settings to our 2 pre-generated neural voice packs.
 */
export function resolveAudioAccent(language: SpeechLanguage): AudioAccent {
  return language === 'en-GB' || language === 'en-AU' ? 'gb' : 'us';
}

export function buildStaticAudioPath(
  hash: string,
  accent: AudioAccent,
  format = 'm4a',
  baseUrl = '/',
): string {
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  return `${normalizedBase}audio/${accent}/${hash}.${format}`;
}
