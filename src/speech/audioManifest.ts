import rawManifest from './audioManifest.json';
import {
  buildStaticAudioPath,
  hashAudioText,
  normalizeAudioText,
  resolveAudioAccent,
  type AudioAccent,
} from './audioHash';
import type { SpeechLanguage } from './speechService';

export interface AudioManifestData {
  version: number;
  format: string;
  us: string[];
  gb: string[];
}

export interface StaticAudioLookup {
  has(accent: AudioAccent, hash: string): boolean;
  resolveUrl(text: string, language: SpeechLanguage, baseUrl?: string): string | null;
}

export function createStaticAudioLookup(manifest: AudioManifestData): StaticAudioLookup {
  const sets: Record<AudioAccent, ReadonlySet<string>> = {
    us: new Set(manifest.us),
    gb: new Set(manifest.gb),
  };
  const format = manifest.format || 'm4a';

  return {
    has(accent, hash) {
      return sets[accent].has(hash);
    },
    resolveUrl(text, language, baseUrl = import.meta.env.BASE_URL ?? '/') {
      const normalized = normalizeAudioText(text);
      if (!normalized) return null;

      const hash = hashAudioText(normalized);
      const preferredAccent = resolveAudioAccent(language);

      if (sets[preferredAccent].has(hash)) {
        return buildStaticAudioPath(hash, preferredAccent, format, baseUrl);
      }

      // If only one accent pack is present for this clip, prefer human neural audio over robotic OS fallback
      const fallbackAccent: AudioAccent = preferredAccent === 'us' ? 'gb' : 'us';
      if (sets[fallbackAccent].has(hash)) {
        return buildStaticAudioPath(hash, fallbackAccent, format, baseUrl);
      }

      return null;
    },
  };
}

export const defaultStaticAudioLookup = createStaticAudioLookup(rawManifest);
