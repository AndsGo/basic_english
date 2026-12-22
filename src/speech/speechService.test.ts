import { describe, expect, it, vi } from 'vitest';
import { hashAudioText } from './audioHash';
import { createStaticAudioLookup } from './audioManifest';
import {
  createHybridSpeechService,
  createSpeechService,
  type AudioElementLike,
} from './speechService';

type TestUtterance = {
  text: string;
  lang: string;
  rate: number;
  onend?: () => void;
  onerror?: (event?: { error?: string }) => void;
};

function createSupportedWindow() {
  const cancel = vi.fn();
  const speak = vi.fn();
  const utterances: TestUtterance[] = [];

  class TestSpeechSynthesisUtterance implements TestUtterance {
    lang = '';
    rate = 1;
    onend?: () => void;
    onerror?: (event?: { error?: string }) => void;

    constructor(public text: string) {
      utterances.push(this);
    }
  }

  return {
    cancel,
    speak,
    utterances,
    windowRef: {
      speechSynthesis: { cancel, speak },
      SpeechSynthesisUtterance: TestSpeechSynthesisUtterance,
    },
  };
}

function createFakeAudioFactory({ rejectPlay = false }: { rejectPlay?: boolean } = {}) {
  const instances: Array<
    AudioElementLike & {
      playMock: ReturnType<typeof vi.fn>;
      pauseMock: ReturnType<typeof vi.fn>;
      loadMock: ReturnType<typeof vi.fn>;
    }
  > = [];

  const createAudio = () => {
    const playMock = vi.fn(() =>
      rejectPlay ? Promise.reject(new Error('Decode error')) : Promise.resolve(),
    );
    const pauseMock = vi.fn();
    const loadMock = vi.fn();
    const audio = {
      src: '',
      preload: 'metadata',
      currentTime: 0,
      playbackRate: 1,
      defaultPlaybackRate: 1,
      preservesPitch: false,
      onended: null as AudioElementLike['onended'],
      onerror: null as AudioElementLike['onerror'],
      onplaying: null as AudioElementLike['onplaying'],
      oncanplay: null as AudioElementLike['oncanplay'],
      play: playMock,
      pause: pauseMock,
      load: loadMock,
      playMock,
      pauseMock,
      loadMock,
    };
    instances.push(audio);
    return audio;
  };

  return { createAudio, instances };
}

describe('speech service', () => {
  it('detects supported and unsupported speech APIs', () => {
    expect(createSpeechService(createSupportedWindow().windowRef).isSupported()).toBe(true);
    expect(createSpeechService({}).isSupported()).toBe(false);
    expect(
      createSpeechService({
        speechSynthesis: { cancel: vi.fn(), speak: vi.fn() },
      }).isSupported(),
    ).toBe(false);
    expect(
      createSpeechService({
        SpeechSynthesisUtterance: class {
          lang = '';
          rate = 1;
          text = '';
        },
      }).isSupported(),
    ).toBe(false);
  });

  it('speaks slow text by cancelling previous speech and setting utterance options', () => {
    const { cancel, speak, utterances, windowRef } = createSupportedWindow();
    const service = createSpeechService(windowRef);

    const utterance = service.speak('  hello world  ', 'slow', 'en-GB');

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(utterance);
    expect(utterance).toBe(utterances[0]);
    expect(utterance).toMatchObject({
      text: 'hello world',
      lang: 'en-GB',
      rate: 0.75,
    });
  });

  it('maps normal and slow rates to browser speech rates', () => {
    const { utterances, windowRef } = createSupportedWindow();
    const service = createSpeechService(windowRef);

    service.speak('normal speed', 'normal', 'en-US');
    service.speak('slow speed', 'slow', 'en-US');

    expect(utterances.map((utterance) => utterance.rate)).toEqual([1, 0.75]);
  });

  it('does nothing for blank text', () => {
    const { cancel, speak, windowRef } = createSupportedWindow();
    const service = createSpeechService(windowRef);

    expect(service.speak('   ', 'normal', 'en-US')).toBeNull();

    expect(cancel).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });

  it('does not throw or call speech APIs when unsupported', () => {
    const cancel = vi.fn();
    const speak = vi.fn();
    const service = createSpeechService({});

    expect(() => service.stop()).not.toThrow();
    expect(() => service.speak('hello', 'normal', 'en-US')).not.toThrow();
    expect(service.speak('hello', 'normal', 'en-US')).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
    expect(speak).not.toHaveBeenCalled();
  });
});

describe('hybrid static-first speech service', () => {
  const bookHash = hashAudioText('book');
  const lookup = createStaticAudioLookup({
    version: 1,
    format: 'm4a',
    us: [bookHash],
    gb: [bookHash],
  });

  it('plays pre-generated static audio with pitch-preserving slow rate and fires onend', () => {
    const { speak: nativeSpeak, windowRef } = createSupportedWindow();
    const { createAudio, instances } = createFakeAudioFactory();
    const service = createHybridSpeechService({ windowRef, staticLookup: lookup, createAudio });

    const utterance = service.speak('  book ', 'slow', 'en-GB') as TestUtterance;
    const onend = vi.fn();
    utterance.onend = onend;

    expect(nativeSpeak).not.toHaveBeenCalled();
    expect(instances).toHaveLength(1);
    expect(instances[0].src).toContain(`/audio/gb/${bookHash}.m4a`);
    expect(instances[0].playbackRate).toBe(0.75);
    expect(instances[0].preservesPitch).toBe(true);
    expect(instances[0].playMock).toHaveBeenCalledTimes(1);

    instances[0].onplaying?.(new Event('playing'));
    instances[0].onended?.(new Event('ended'));
    expect(onend).toHaveBeenCalledTimes(1);
  });

  it('falls back to native speechSynthesis for dynamic user sentences not in manifest', () => {
    const { speak: nativeSpeak, utterances, windowRef } = createSupportedWindow();
    const { createAudio, instances } = createFakeAudioFactory();
    const service = createHybridSpeechService({ windowRef, staticLookup: lookup, createAudio });

    const utterance = service.speak('My custom story sentence.', 'normal', 'en-US');

    expect(instances).toHaveLength(0);
    expect(nativeSpeak).toHaveBeenCalledTimes(1);
    expect(utterance).toBe(utterances[0]);
  });

  it('seamlessly falls back to native speechSynthesis when static audio fails or times out', async () => {
    vi.useFakeTimers();
    try {
      const { speak: nativeSpeak, utterances, windowRef } = createSupportedWindow();
      const { createAudio, instances } = createFakeAudioFactory();
      const service = createHybridSpeechService({
        windowRef,
        staticLookup: lookup,
        createAudio,
        loadTimeoutMs: 800,
      });

      const handle = service.speak('book', 'normal', 'en-US') as TestUtterance;
      const onend = vi.fn();
      handle.onend = onend;

      // Simulate static audio network stall exceeding 800ms
      vi.advanceTimersByTime(850);

      expect(instances[0].pauseMock).toHaveBeenCalled();
      expect(nativeSpeak).toHaveBeenCalledTimes(1);

      // Completing native fallback utterance resolves the original handle cleanly
      utterances[0].onend?.();
      expect(onend).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports playback error when static audio fails and native speechSynthesis is unavailable', async () => {
    const { createAudio, instances } = createFakeAudioFactory();
    const service = createHybridSpeechService({
      windowRef: {},
      staticLookup: lookup,
      createAudio,
      loadTimeoutMs: 0,
    });

    expect(service.isSupported()).toBe(true);
    const handle = service.speak('book', 'normal', 'en-US') as TestUtterance;
    const onerror = vi.fn();
    handle.onerror = onerror;

    instances[0].onerror?.(new Event('error'));
    await Promise.resolve();

    expect(onerror).toHaveBeenCalledWith({ error: 'network' });
  });

  it('prefetches static audio URLs at most once per unique URL', () => {
    const { windowRef } = createSupportedWindow();
    const { createAudio, instances } = createFakeAudioFactory();
    const service = createHybridSpeechService({ windowRef, staticLookup: lookup, createAudio });

    service.prefetch?.('book', 'en-US');
    service.prefetch?.('  book  ', 'en-US');
    service.prefetch?.('unlisted sentence', 'en-US');

    expect(instances).toHaveLength(1);
    expect(instances[0].preload).toBe('auto');
    expect(instances[0].loadMock).toHaveBeenCalledTimes(1);
  });
});
