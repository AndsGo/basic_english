import { defaultStaticAudioLookup, type StaticAudioLookup } from './audioManifest';

export type SpeechRate = 'slow' | 'normal';
export type SpeechLanguage = 'en-US' | 'en-GB' | 'en-AU' | 'en-CA';

export type SpeechUtterance = Pick<SpeechSynthesisUtterance, 'lang' | 'rate' | 'text'>;

export interface SpeechService {
  isSupported(): boolean;
  speak(text: string, rate: SpeechRate, language: SpeechLanguage): SpeechUtterance | null;
  stop(): void;
  prefetch?(text: string, language: SpeechLanguage): void;
}

type SpeechUtteranceWithCallbacks = SpeechUtterance & {
  onend?: () => void;
  onerror?: (event?: { error?: string }) => void;
};

type SpeechSynthesisLike = {
  cancel(): void;
  speak(utterance: SpeechUtterance): void;
};

export type AudioEventHandler = ((event: Event) => unknown) | null;

export type AudioElementLike = {
  src: string;
  preload?: string;
  currentTime: number;
  playbackRate: number;
  defaultPlaybackRate?: number;
  preservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  onended: AudioEventHandler;
  onerror: AudioEventHandler;
  onplaying?: AudioEventHandler;
  oncanplay?: AudioEventHandler;
  play(): Promise<void> | void;
  pause(): void;
  load?(): void;
};

type SpeechWindow = {
  speechSynthesis?: SpeechSynthesisLike;
  SpeechSynthesisUtterance?: new (text: string) => SpeechUtterance;
  Audio?: new (src?: string) => AudioElementLike;
  navigator?: { userAgent?: string };
};

const speechRates: Record<SpeechRate, number> = {
  slow: 0.75,
  normal: 1,
};

export function createSpeechService(windowRef: SpeechWindow): SpeechService {
  const isSupported = () =>
    Boolean(windowRef.speechSynthesis && windowRef.SpeechSynthesisUtterance);

  return {
    isSupported,
    speak(text, rate, language) {
      if (!isSupported()) {
        return null;
      }

      const trimmedText = text.trim();
      if (!trimmedText) {
        return null;
      }

      windowRef.speechSynthesis?.cancel();

      const utterance = new windowRef.SpeechSynthesisUtterance!(trimmedText);
      utterance.lang = language;
      utterance.rate = speechRates[rate];

      windowRef.speechSynthesis?.speak(utterance);

      return utterance;
    },
    stop() {
      if (isSupported()) {
        windowRef.speechSynthesis?.cancel();
      }
    },
  };
}

export interface HybridSpeechServiceOptions {
  windowRef: SpeechWindow;
  staticLookup?: StaticAudioLookup;
  createAudio?: () => AudioElementLike;
  loadTimeoutMs?: number;
}

const MAX_PREFETCH_CACHE = 64;

export function createHybridSpeechService({
  windowRef,
  staticLookup = defaultStaticAudioLookup,
  createAudio,
  loadTimeoutMs = 1500,
}: HybridSpeechServiceOptions): SpeechService {
  const nativeService = createSpeechService(windowRef);
  const isJsdom = Boolean(windowRef.navigator?.userAgent?.toLowerCase().includes('jsdom'));
  const canUseHtmlAudio = () =>
    Boolean(createAudio || (typeof windowRef.Audio === 'function' && !isJsdom));

  const makeAudio = (): AudioElementLike => {
    if (createAudio) return createAudio();
    return new windowRef.Audio!();
  };

  let sharedAudio: AudioElementLike | null = null;
  let activeToken = 0;
  let loadTimer: ReturnType<typeof setTimeout> | null = null;
  const prefetchedUrls = new Set<string>();

  const clearLoadTimer = () => {
    if (loadTimer !== null) {
      clearTimeout(loadTimer);
      loadTimer = null;
    }
  };

  const stopStaticAudio = () => {
    clearLoadTimer();
    if (!sharedAudio) return;
    sharedAudio.onended = null;
    sharedAudio.onerror = null;
    sharedAudio.onplaying = null;
    sharedAudio.oncanplay = null;
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // Ignore media element state errors when stopping unloaded audio.
    }
  };

  return {
    isSupported() {
      return canUseHtmlAudio() || nativeService.isSupported();
    },

    speak(text, rate, language) {
      const trimmedText = text.trim();
      if (!trimmedText) {
        return null;
      }

      activeToken += 1;
      const requestToken = activeToken;
      stopStaticAudio();
      nativeService.stop();

      const staticUrl = canUseHtmlAudio() ? staticLookup.resolveUrl(trimmedText, language) : null;
      if (!staticUrl) {
        return nativeService.speak(trimmedText, rate, language);
      }

      const handle: SpeechUtteranceWithCallbacks = {
        text: trimmedText,
        lang: language,
        rate: speechRates[rate],
      };

      if (!sharedAudio) {
        sharedAudio = makeAudio();
      }
      const audio = sharedAudio;

      let settledOrFallback = false;

      const fallbackToNative = () => {
        if (settledOrFallback || activeToken !== requestToken) return;
        settledOrFallback = true;
        stopStaticAudio();

        const fallbackUtterance = nativeService.speak(
          trimmedText,
          rate,
          language,
        ) as SpeechUtteranceWithCallbacks | null;

        if (fallbackUtterance) {
          fallbackUtterance.onend = () => {
            if (activeToken === requestToken) {
              handle.onend?.();
            }
          };
          fallbackUtterance.onerror = (event) => {
            if (activeToken === requestToken) {
              handle.onerror?.(event);
            }
          };
        } else {
          // Defer callback to microtask so SpeechProvider has attached handle.onerror
          queueMicrotask(() => {
            if (activeToken === requestToken) {
              handle.onerror?.({ error: 'network' });
            }
          });
        }
      };

      const markAudioReady = () => {
        if (activeToken === requestToken) {
          clearLoadTimer();
        }
      };

      audio.onplaying = markAudioReady;
      audio.oncanplay = markAudioReady;
      audio.onended = () => {
        if (settledOrFallback || activeToken !== requestToken) return;
        settledOrFallback = true;
        clearLoadTimer();
        handle.onend?.();
      };
      audio.onerror = () => {
        fallbackToNative();
      };

      const numericRate = speechRates[rate];
      audio.src = staticUrl;
      audio.playbackRate = numericRate;
      if ('defaultPlaybackRate' in audio) audio.defaultPlaybackRate = numericRate;
      if ('preservesPitch' in audio) audio.preservesPitch = true;
      if ('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
      if ('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;

      if (loadTimeoutMs > 0) {
        loadTimer = setTimeout(() => {
          fallbackToNative();
        }, loadTimeoutMs);
      }

      try {
        const playResult = audio.play();
        if (playResult && typeof playResult.then === 'function') {
          playResult.catch((err: { name?: string } | undefined) => {
            if (activeToken !== requestToken) return;
            if (err?.name === 'AbortError') return;
            fallbackToNative();
          });
        }
      } catch {
        fallbackToNative();
      }

      return handle;
    },

    stop() {
      activeToken += 1;
      stopStaticAudio();
      nativeService.stop();
    },

    prefetch(text, language) {
      if (!canUseHtmlAudio()) return;
      const trimmedText = text.trim();
      if (!trimmedText) return;

      const staticUrl = staticLookup.resolveUrl(trimmedText, language);
      if (!staticUrl || prefetchedUrls.has(staticUrl)) return;

      if (prefetchedUrls.size >= MAX_PREFETCH_CACHE) {
        const oldest = prefetchedUrls.values().next().value;
        if (oldest) prefetchedUrls.delete(oldest);
      }
      prefetchedUrls.add(staticUrl);

      try {
        const preloader = makeAudio();
        preloader.preload = 'auto';
        preloader.src = staticUrl;
        preloader.load?.();
      } catch {
        // Ignore non-critical prefetch errors.
      }
    },
  };
}

export const browserSpeechService = createHybridSpeechService({ windowRef: window });
