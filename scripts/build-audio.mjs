import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const { collectSpeakableCorpus } = require('./collect-speakable-corpus.cjs');

const ACCENT_VOICE_MAP = {
  us: 'af_heart',
  gb: 'bf_emma',
};

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const HF_PREFIX = `https://huggingface.co/${MODEL_ID}/resolve/main/`;

function parseArgs(argv) {
  const opts = {
    accents: ['us', 'gb'],
    concurrency: 4,
    encodeConcurrency: Math.max(4, Math.min(12, os.cpus().length)),
    weeks: null,
    limit: null,
    force: false,
    wordsOnly: false,
    match: null,
    cacheDir: process.env.KOKORO_CACHE_DIR || path.join(os.tmpdir(), 'basic-english-kokoro-v1'),
    kokoroBundleRoot: process.env.KOKORO_BENCH_ROOT || '',
  };

  for (const arg of argv) {
    if (arg.startsWith('--accents=')) {
      opts.accents = arg
        .slice('--accents='.length)
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s === 'us' || s === 'gb');
    } else if (arg.startsWith('--concurrency=')) {
      opts.concurrency = Math.max(1, Number(arg.slice('--concurrency='.length)) || 4);
    } else if (arg.startsWith('--weeks=')) {
      opts.weeks = new Set(
        arg
          .slice('--weeks='.length)
          .split(',')
          .map((n) => Number(n.trim()))
          .filter(Number.isFinite),
      );
    } else if (arg.startsWith('--limit=')) {
      opts.limit = Math.max(1, Number(arg.slice('--limit='.length)));
    } else if (arg === '--force') {
      opts.force = true;
    } else if (arg === '--words-only') {
      opts.wordsOnly = true;
    } else if (arg.startsWith('--match=')) {
      opts.match = new RegExp(arg.slice('--match='.length), 'i');
    } else if (arg.startsWith('--cache-dir=')) {
      opts.cacheDir = arg.slice('--cache-dir='.length);
    }
  }
  return opts;
}

/**
 * Sample-accurate silence trimming + active-speech RMS normalization (-18 dBFS) + cosine fades.
 * Eliminates leading synthesis lag while preserving crisp final plosive releases (e.g. /k/ in "book").
 */
function postProcessPcm(rawSamples, sampleRate) {
  const silenceThreshold = 0.01; // ~ -40 dBFS trims low-level synthesis breath/murmur cleanly
  const activeRmsThreshold = 0.011; // ~ -39 dBFS for measuring active speech loudness
  let first = 0;
  while (first < rawSamples.length && Math.abs(rawSamples[first]) < silenceThreshold) first++;
  let last = rawSamples.length - 1;
  while (last > first && Math.abs(rawSamples[last]) < silenceThreshold) last--;

  if (first >= last) {
    return rawSamples;
  }

  const leadPad = Math.round(sampleRate * 0.028); // 28ms natural onset
  const trailPad = Math.round(sampleRate * 0.085); // 85ms consonant release tail
  const start = Math.max(0, first - leadPad);
  const end = Math.min(rawSamples.length, last + trailPad + 1);
  const out = new Float32Array(end - start);
  out.set(rawSamples.subarray(start, end));

  // Measure RMS over active speech windows (25ms frames > activeRmsThreshold)
  const frameLen = Math.max(1, Math.round(sampleRate * 0.025));
  let activeEnergy = 0;
  let activeCount = 0;
  for (let i = 0; i + frameLen <= out.length; i += frameLen) {
    let sum = 0;
    for (let j = 0; j < frameLen; j++) sum += out[i + j] * out[i + j];
    const frameRms = Math.sqrt(sum / frameLen);
    if (frameRms > activeRmsThreshold) {
      activeEnergy += sum;
      activeCount += frameLen;
    }
  }

  const activeRms = activeCount > 0 ? Math.sqrt(activeEnergy / activeCount) : 0.1;
  const targetRms = 0.125; // ~ -18 dBFS
  const gain = Math.min(2.4, Math.max(0.35, targetRms / Math.max(activeRms, 1e-4)));

  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const v = Math.abs(out[i] * gain);
    if (v > peak) peak = v;
  }
  const safeGain = peak > 0.91 ? gain * (0.91 / peak) : gain;

  const fadeInLen = Math.min(Math.round(sampleRate * 0.018), Math.floor(out.length / 4));
  const fadeOutLen = Math.min(Math.round(sampleRate * 0.025), Math.floor(out.length / 4));

  for (let i = 0; i < out.length; i++) {
    let env = 1.0;
    if (i < fadeInLen) {
      env = 0.5 * (1 - Math.cos((Math.PI * i) / fadeInLen));
    } else if (i >= out.length - fadeOutLen) {
      const rem = out.length - 1 - i;
      env = 0.5 * (1 - Math.cos((Math.PI * rem) / fadeOutLen));
    }
    out[i] = Math.max(-0.95, Math.min(0.95, out[i] * safeGain * env));
  }

  return out;
}

function encodeM4aWithFfmpeg(float32Samples, sampleRate, outPath) {
  return new Promise((resolve, reject) => {
    const tmpPath = `${outPath}.tmp.m4a`;
    const proc = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'f32le',
        '-ar',
        String(sampleRate),
        '-ac',
        '1',
        '-i',
        'pipe:0',
        '-c:a',
        'aac',
        '-b:a',
        '48k',
        '-movflags',
        '+faststart',
        tmpPath,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    );

    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', reject);
    proc.on('close', (code) => {
      if (code !== 0) {
        try { fs.unlinkSync(tmpPath); } catch {}
        reject(new Error(`ffmpeg exited with code ${code}: ${stderr}`));
        return;
      }
      fs.renameSync(tmpPath, outPath);
      resolve();
    });

    const buf = Buffer.from(
      float32Samples.buffer,
      float32Samples.byteOffset,
      float32Samples.byteLength,
    );
    proc.stdin.end(buf);
  });
}

async function ensureCachedModelFile(relPath, cacheDir) {
  const localPath = path.join(cacheDir, relPath);
  if (fs.existsSync(localPath) && fs.statSync(localPath).size > 0) {
    return localPath;
  }
  fs.mkdirSync(path.dirname(localPath), { recursive: true });
  const url = `${HF_PREFIX}${relPath}`;
  console.log(`Downloading ${relPath} to local build cache...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${res.status}`);
  }
  const tmp = `${localPath}.part`;
  const arrayBuf = await res.arrayBuffer();
  fs.writeFileSync(tmp, Buffer.from(arrayBuf));
  fs.renameSync(tmp, localPath);
  console.log(`Cached ${relPath} (${(arrayBuf.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
  return localPath;
}

function updateManifestFromDisk() {
  const audioRoot = path.join(ROOT, 'public/audio');
  const manifest = { version: 1, format: 'm4a', us: [], gb: [] };
  for (const accent of ['us', 'gb']) {
    const dir = path.join(audioRoot, accent);
    if (!fs.existsSync(dir)) continue;
    manifest[accent] = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.m4a') && !name.endsWith('.tmp.m4a'))
      .filter((name) => fs.statSync(path.join(dir, name)).size >= 200)
      .map((name) => name.slice(0, -4))
      .sort();
  }
  const manifestPath = path.join(ROOT, 'src/speech/audioManifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

async function startWorkerHostServer(kokoroBundleRoot, cacheDir) {
  const serveCachedHf = async (req, res, next) => {
    if (req.url === '/__builder__.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'credentialless',
      });
      res.end('<!doctype html><html><body>Kokoro Audio Builder</body></html>');
      return;
    }
    if (req.url && req.url.startsWith('/__hf__/')) {
      try {
        const rel = decodeURIComponent(req.url.slice('/__hf__/'.length).split('?')[0]);
        const localFile = await ensureCachedModelFile(rel, cacheDir);
        const stat = fs.statSync(localFile);
        res.writeHead(200, {
          'Access-Control-Allow-Origin': '*',
          'Content-Length': String(stat.size),
          'Content-Type': rel.endsWith('.json') ? 'application/json' : 'application/octet-stream',
        });
        fs.createReadStream(localFile).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
      return;
    }
    if (next) next();
  };

  const hasLocalVite =
    kokoroBundleRoot &&
    fs.existsSync(path.join(kokoroBundleRoot, 'node_modules/kokoro-js/package.json'));

  if (hasLocalVite) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      configFile: false,
      root: kokoroBundleRoot,
      plugins: [
        {
          name: 'kokoro-local-hf-cache',
          configureServer(server) {
            server.middlewares.use(serveCachedHf);
          },
        },
      ],
      server: {
        host: '127.0.0.1',
        port: 0,
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'credentialless',
        },
      },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    await vite.listen();
    const addr = vite.httpServer.address();
    return {
      url: `http://127.0.0.1:${addr.port}/__builder__.html`,
      useLocalImport: true,
      close: () => vite.close(),
    };
  }

  const server = http.createServer((req, res) => {
    void serveCachedHf(req, res, () => {
      res.writeHead(404);
      res.end('Not found');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}/__builder__.html`,
    useLocalImport: false,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let corpus = collectSpeakableCorpus();
  if (opts.wordsOnly) {
    corpus = corpus.filter((item) => item.categories.includes('word') || item.categories.includes('story-support'));
  }
  if (opts.match) {
    corpus = corpus.filter((item) => opts.match.test(item.text));
  }
  if (opts.weeks) {
    corpus = corpus.filter((item) => opts.weeks.has(item.minWeek));
  }
  if (opts.limit) {
    corpus = corpus.slice(0, opts.limit);
  }

  const audioRoot = path.join(ROOT, 'public/audio');
  for (const accent of opts.accents) {
    fs.mkdirSync(path.join(audioRoot, accent), { recursive: true });
  }

  /** @type {Array<{ accent: string; voice: string; hash: string; synthesisText: string; outPath: string }>} */
  const pending = [];
  for (const accent of opts.accents) {
    const voice = ACCENT_VOICE_MAP[accent];
    for (const item of corpus) {
      const outPath = path.join(audioRoot, accent, `${item.hash}.m4a`);
      if (!opts.force && fs.existsSync(outPath) && fs.statSync(outPath).size >= 200) {
        continue;
      }
      pending.push({
        accent,
        voice,
        hash: item.hash,
        synthesisText: item.synthesisText,
        outPath,
      });
    }
  }

  console.log(
    `Corpus items selected: ${corpus.length} | Accents: ${opts.accents.join(', ')} | Pending synthesis: ${pending.length}`,
  );

  if (pending.length === 0) {
    const manifest = updateManifestFromDisk();
    console.log(
      `All audio files up to date. Manifest refreshed (us=${manifest.us.length}, gb=${manifest.gb.length}).`,
    );
    return;
  }

  // Pre-cache Kokoro FP32 model and voices ONCE on disk so parallel WebGPU tabs load instantaneously
  const requiredModelFiles = [
    'config.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'onnx/model.onnx',
    'voices/af_heart.bin',
    'voices/bf_emma.bin',
  ];
  for (const rel of requiredModelFiles) {
    await ensureCachedModelFile(rel, opts.cacheDir);
  }

  const host = await startWorkerHostServer(opts.kokoroBundleRoot, opts.cacheDir);
  const workerCount = Math.min(opts.concurrency, pending.length);
  console.log(`Initializing ${workerCount} independent Kokoro-82M WebGPU browser processes...`);

  const browsers = [];

  try {
    const pages = await Promise.all(
      Array.from({ length: workerCount }, async (_, idx) => {
        const browser = await chromium.launch({
          headless: false,
          args: [
            '--headless=new',
            '--enable-unsafe-webgpu',
            '--ignore-gpu-blocklist',
            '--autoplay-policy=no-user-gesture-required',
          ],
        });
        browsers.push(browser);
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(host.url, { waitUntil: 'domcontentloaded' });
        const backendUsed = await page.evaluate(
          async ({ useLocalImport, modelId, hfPrefix }) => {
            const origFetch = window.fetch.bind(window);
            window.fetch = (input, init) => {
              const url = typeof input === 'string' ? input : input?.url;
              if (typeof url === 'string' && url.startsWith(hfPrefix)) {
                const rel = url.slice(hfPrefix.length);
                return origFetch(`/__hf__/${rel}`, init);
              }
              return origFetch(input, init);
            };
            const mod = useLocalImport
              ? await import('/node_modules/kokoro-js/dist/kokoro.js')
              : await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/+esm');
            const hasGpu = Boolean(navigator.gpu && (await navigator.gpu.requestAdapter()));
            const cfg = hasGpu ? { dtype: 'fp32', device: 'webgpu' } : { dtype: 'q8', device: 'wasm' };
            const tts = await mod.KokoroTTS.from_pretrained(modelId, cfg);
            await tts.generate('ready.', { voice: 'af_heart', speed: 1.0 });
            window.__ttsSynthesize = async (text, voice, speed = 1.0) => {
              const raw = await tts.generate(text, { voice, speed });
              const bytes = new Uint8Array(
                raw.audio.buffer,
                raw.audio.byteOffset,
                raw.audio.byteLength,
              );
              let binary = '';
              const chunk = 0x8000;
              for (let i = 0; i < bytes.length; i += chunk) {
                binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
              }
              return { pcmBase64: btoa(binary), sampleRate: raw.sampling_rate };
            };
            return `${cfg.device}:${cfg.dtype}`;
          },
          { useLocalImport: host.useLocalImport, modelId: MODEL_ID, hfPrefix: HF_PREFIX },
        );
        console.log(`  Worker #${idx + 1} ready (${backendUsed})`);
        return page;
      }),
    );

    let cursor = 0;
    let completed = 0;
    const total = pending.length;
    const startedAt = Date.now();

    // Limit concurrent ffmpeg processes cleanly
    let activeEncodes = 0;
    const encodeQueue = [];
    const scheduleEncode = (fn) =>
      new Promise((resolve, reject) => {
        const run = () => {
          activeEncodes++;
          fn()
            .then(resolve, reject)
            .finally(() => {
              activeEncodes--;
              if (encodeQueue.length > 0) encodeQueue.shift()();
            });
        };
        if (activeEncodes < opts.encodeConcurrency) run();
        else encodeQueue.push(run);
      });

    await Promise.all(
      pages.map(async (page) => {
        while (cursor < total) {
          const index = cursor++;
          const job = pending[index];
          const speed = job.accent === 'us' && job.synthesisText === 'cup.' ? 1.25 : 1.0;
          const { pcmBase64, sampleRate } = await page.evaluate(
            ({ text, voice, spd }) => window.__ttsSynthesize(text, voice, spd),
            { text: job.synthesisText, voice: job.voice, spd: speed },
          );
          const buf = Buffer.from(pcmBase64, 'base64');
          const rawFloat32 = new Float32Array(
            buf.buffer,
            buf.byteOffset,
            buf.byteLength / Float32Array.BYTES_PER_ELEMENT,
          );
          const processed = postProcessPcm(rawFloat32, sampleRate);
          await scheduleEncode(() => encodeM4aWithFfmpeg(processed, sampleRate, job.outPath));

          completed++;
          if (completed % 100 === 0 || completed === total) {
            const elapsedSec = (Date.now() - startedAt) / 1000;
            const rate = (completed / Math.max(elapsedSec, 0.1)).toFixed(1);
            const etaSec = Math.round((total - completed) / Math.max(Number(rate), 0.1));
            console.log(
              `  Progress: ${completed}/${total} (${((completed / total) * 100).toFixed(1)}%) | ${rate} clips/s | ETA ${etaSec}s`,
            );
          }
        }
      }),
    );

    const manifest = updateManifestFromDisk();
    console.log(
      `\nCompleted! Manifest updated: us=${manifest.us.length}, gb=${manifest.gb.length}`,
    );
  } finally {
    await Promise.all(browsers.map((b) => b.close().catch(() => undefined)));
    await host.close();
  }
}

main().catch((err) => {
  console.error('Audio build failed:', err);
  process.exit(1);
});
