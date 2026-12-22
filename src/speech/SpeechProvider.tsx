import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  browserSpeechService,
  type SpeechLanguage,
  type SpeechRate,
  type SpeechService,
  type SpeechUtterance,
} from './speechService';

type SpeechProviderProps = {
  children: React.ReactNode;
  enabled: boolean;
  rate: SpeechRate;
  language?: SpeechLanguage;
  service?: SpeechService;
};

export type SpeechRequestOptions = {
  rate?: SpeechRate;
  restart?: boolean;
};

type SpeechContextValue = {
  activeId: string | null;
  activeText: string | null;
  enabled: boolean;
  isSupported: boolean;
  rate: SpeechRate;
  language: SpeechLanguage;
  error: { activeId: string; reason: 'playback-failed' } | null;
  speak(text: string, activeId?: string, options?: SpeechRequestOptions): void;
  stop(): void;
  prefetch(text: string): void;
};

type SpeechUtteranceWithEvents = SpeechUtterance & {
  onend?: () => void;
  onerror?: (event?: { error?: string }) => void;
};

const SpeechContext = createContext<SpeechContextValue | null>(null);

export function SpeechProvider({
  children,
  enabled,
  rate,
  language = 'en-US',
  service = browserSpeechService,
}: SpeechProviderProps) {
  const [activeText, setActiveText] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<SpeechContextValue['error']>(null);
  const activeTextRef = useRef<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const utteranceTokenRef = useRef(0);
  const isSupported = service.isSupported();

  const setTrackedActiveSpeech = useCallback((id: string | null, text: string | null) => {
    activeIdRef.current = id;
    activeTextRef.current = text;
    setActiveId(id);
    setActiveText(text);
  }, []);

  const invalidateUtterance = useCallback(() => {
    utteranceTokenRef.current += 1;
  }, []);

  const stop = useCallback(() => {
    invalidateUtterance();
    service.stop();
    setTrackedActiveSpeech(null, null);
    setError(null);
  }, [invalidateUtterance, service, setTrackedActiveSpeech]);

  const speak = useCallback(
    (text: string, activeIdForRequest?: string, options?: SpeechRequestOptions) => {
      const trimmedText = text.trim();
      const requestedActiveId = activeIdForRequest ?? trimmedText;

      if (!enabled || !isSupported || !trimmedText) {
        return;
      }

      const currentActiveId = activeIdRef.current;

      if (requestedActiveId === currentActiveId && !options?.restart) {
        stop();
        return;
      }

      const utteranceToken = utteranceTokenRef.current + 1;
      utteranceTokenRef.current = utteranceToken;
      setError(null);
      // Invalidate before cancel: some services deliver cancellation synchronously.
      if (currentActiveId) {
        service.stop();
      }
      let utterance: SpeechUtteranceWithEvents | null;
      try {
        utterance = service.speak(trimmedText, options?.rate ?? rate, language) as SpeechUtteranceWithEvents | null;
      } catch {
        utterance = null;
      }

      if (utterance) {
        const clearIfCurrent = () => {
          if (utteranceTokenRef.current === utteranceToken) {
            setTrackedActiveSpeech(null, null);
          }
        };

        utterance.onend = clearIfCurrent;
        utterance.onerror = (event) => {
          if (utteranceTokenRef.current !== utteranceToken) return;
          clearIfCurrent();
          if (event?.error !== 'canceled' && event?.error !== 'interrupted') {
            setError({ activeId: requestedActiveId, reason: 'playback-failed' });
          }
        };
        setTrackedActiveSpeech(requestedActiveId, trimmedText);
      } else {
        setTrackedActiveSpeech(null, null);
        setError({ activeId: requestedActiveId, reason: 'playback-failed' });
      }
    },
    [enabled, isSupported, language, rate, service, setTrackedActiveSpeech, stop],
  );

  const prefetch = useCallback(
    (text: string) => {
      const trimmedText = text.trim();
      if (!enabled || !isSupported || !trimmedText) {
        return;
      }
      service.prefetch?.(trimmedText, language);
    },
    [enabled, isSupported, language, service],
  );

  useEffect(() => {
    if (!enabled && activeTextRef.current) {
      stop();
    }
  }, [enabled, stop]);

  useEffect(
    () => () => {
      if (activeTextRef.current) {
        invalidateUtterance();
        service.stop();
        setTrackedActiveSpeech(null, null);
      }
    },
    [invalidateUtterance, service, setTrackedActiveSpeech],
  );

  const value = useMemo<SpeechContextValue>(() => {
    return { activeId, activeText, enabled, isSupported, language, rate, error, speak, stop, prefetch };
  }, [activeId, activeText, enabled, isSupported, language, rate, error, speak, stop, prefetch]);

  return <SpeechContext.Provider value={value}>{children}</SpeechContext.Provider>;
}

export function useOptionalSpeech() {
  return useContext(SpeechContext);
}

export function useSpeech() {
  const context = useContext(SpeechContext);

  if (!context) {
    throw new Error('useSpeech must be used within SpeechProvider');
  }

  return context;
}
