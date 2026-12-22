const fs = require('node:fs');
const path = require('node:path');
const { collectSpeakableCorpus } = require('./collect-speakable-corpus.cjs');

const root = path.resolve(__dirname, '..');
const manifestPath = path.join(root, 'src/speech/audioManifest.json');
const audioRoot = path.join(root, 'public/audio');
const strict = process.argv.includes('--strict');

const corpus = collectSpeakableCorpus();
const corpusHashes = new Set(corpus.map((item) => item.hash));
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const format = manifest.format || 'm4a';

const errors = [];
const summary = {};

for (const accent of ['us', 'gb']) {
  const listed = Array.isArray(manifest[accent]) ? manifest[accent] : [];
  const listedSet = new Set(listed);
  if (listedSet.size !== listed.length) {
    errors.push(`Duplicate hashes found in audioManifest.${accent}`);
  }

  let totalBytes = 0;
  let missingFiles = 0;
  for (const hash of listedSet) {
    const filePath = path.join(audioRoot, accent, `${hash}.${format}`);
    if (!fs.existsSync(filePath)) {
      missingFiles += 1;
      errors.push(`Manifest entry missing on disk: public/audio/${accent}/${hash}.${format}`);
      continue;
    }
    const stat = fs.statSync(filePath);
    if (stat.size < 200) {
      errors.push(`Corrupt/empty audio file (${stat.size}B): public/audio/${accent}/${hash}.${format}`);
    }
    totalBytes += stat.size;
  }

  let coveredCorpus = 0;
  for (const hash of corpusHashes) {
    if (listedSet.has(hash)) coveredCorpus += 1;
  }

  if (strict && coveredCorpus < corpusHashes.size) {
    errors.push(
      `Accent "${accent}" covers ${coveredCorpus}/${corpusHashes.size} speakable strings (--strict requires 100%)`,
    );
  }

  summary[accent] = {
    manifestEntries: listedSet.size,
    corpusCovered: `${coveredCorpus}/${corpusHashes.size} (${((coveredCorpus / corpusHashes.size) * 100).toFixed(1)}%)`,
    missingFiles,
    sizeMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
  };
}

console.log('Static Audio Health Report');
console.log(`Speakable corpus unique texts: ${corpusHashes.size}`);
console.log(`US pack:`, summary.us);
console.log(`GB pack:`, summary.gb);

if (errors.length > 0) {
  console.error(`\nErrors (${errors.length}):`);
  for (const err of errors.slice(0, 20)) {
    console.error(`- ${err}`);
  }
  if (errors.length > 20) {
    console.error(`... and ${errors.length - 20} more.`);
  }
  process.exitCode = 1;
} else {
  console.log('\nErrors (0): None');
}
