const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      resolveJsonModule: true,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: filename,
  });
  module._compile(outputText, filename);
};

const loadAssetPath = (module, filename) => {
  module.exports = filename;
};

require.extensions['.png'] = loadAssetPath;
require.extensions['.webp'] = loadAssetPath;

const root = path.resolve(__dirname, '..');
const {
  hashAudioText,
  normalizeAudioText,
  prepareTextForSynthesis,
} = require(path.join(root, 'src/speech/audioHash.ts'));
const { basicEnglishCourse } = require(path.join(root, 'src/content/course.ts'));
const { capabilityChecksByDayId } = require(path.join(root, 'src/content/capabilityChecks.ts'));
const { skillLessonsByDayId } = require(path.join(root, 'src/content/skillLessons.ts'));
const storybookCatalog = require(path.join(root, 'src/content/storybookCatalog.json'));

function collectSpeakableCorpus() {
  const patternWeekById = new Map();
  const dayWeekById = new Map();

  for (const week of basicEnglishCourse.weeks) {
    for (const day of week.days) {
      dayWeekById.set(day.id, week.weekNumber ?? week.number ?? 1);
      for (const patternId of day.patternIds || []) {
        if (!patternWeekById.has(patternId)) {
          patternWeekById.set(patternId, week.weekNumber ?? week.number ?? 1);
        }
      }
    }
  }

  /** @type {Map<string, { hash: string; text: string; synthesisText: string; categories: Set<string>; minWeek: number }>} */
  const byHash = new Map();

  function addEntry(rawText, category, week = 1) {
    if (typeof rawText !== 'string') return;
    const normalized = normalizeAudioText(rawText);
    if (!normalized) return;

    const hash = hashAudioText(normalized);
    const existing = byHash.get(hash);
    if (existing) {
      if (existing.text !== normalized) {
        throw new Error(
          `Audio hash collision detected for ${hash}: "${existing.text}" vs "${normalized}"`,
        );
      }
      existing.categories.add(category);
      if (week < existing.minWeek) existing.minWeek = week;
      return;
    }

    byHash.set(hash, {
      hash,
      text: normalized,
      synthesisText: prepareTextForSynthesis(normalized),
      categories: new Set([category]),
      minWeek: Number.isFinite(week) && week > 0 ? week : 1,
    });
  }

  // 1. Course words (headword, definition, example)
  for (const word of basicEnglishCourse.words) {
    const week = word.weekIntroduced || 1;
    addEntry(word.text, 'word', week);
    addEntry(word.definition, 'definition', week);
    addEntry(word.example, 'example', week);
  }

  // 2. Course patterns (title, structure, examples)
  for (const pattern of basicEnglishCourse.patterns) {
    const week = patternWeekById.get(pattern.id) ?? 1;
    addEntry(pattern.title, 'pattern-title', week);
    addEntry(pattern.structure, 'pattern-structure', week);
    for (const example of pattern.examples || []) {
      addEntry(example, 'pattern-example', week);
    }
  }

  // 3. Ready word stories & story dictation pages
  for (const story of storybookCatalog.filter((item) => item.ready)) {
    const week = story.courseWeek || story.week || 1;
    for (const page of story.pages || []) {
      addEntry(page.text, 'story-page', week);
    }
    for (const support of story.contextSupport || []) {
      addEntry(support.text, 'story-support', week);
    }
    if (story.check?.prompt) {
      addEntry(story.check.prompt, 'story-check', week);
    }
  }

  // 4. Capability checks listening scripts
  for (const [dayId, check] of Object.entries(capabilityChecksByDayId)) {
    if (!check?.listening?.script) continue;
    addEntry(check.listening.script, 'capability-listening', dayWeekById.get(dayId) ?? 1);
  }

  // 5. Skill pilot listening & speaking models
  for (const [dayId, lesson] of Object.entries(skillLessonsByDayId)) {
    if (!lesson) continue;
    const week = dayWeekById.get(dayId) ?? 1;
    for (const item of lesson.listening || []) {
      addEntry(item.script, 'skill-listening', week);
    }
    for (const item of lesson.speaking || []) {
      if (item.model) addEntry(item.model, 'skill-speaking-model', week);
    }
  }

  return [...byHash.values()]
    .map((entry) => ({
      hash: entry.hash,
      text: entry.text,
      synthesisText: entry.synthesisText,
      categories: [...entry.categories].sort(),
      minWeek: entry.minWeek,
    }))
    .sort((left, right) => left.minWeek - right.minWeek || left.hash.localeCompare(right.hash));
}

module.exports = { collectSpeakableCorpus };

if (require.main === module) {
  const items = collectSpeakableCorpus();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(items, null, 2));
  } else {
    const byCategory = {};
    for (const item of items) {
      for (const cat of item.categories) {
        byCategory[cat] = (byCategory[cat] || 0) + 1;
      }
    }
    console.log(`Total unique speakable texts: ${items.length} (0 hash collisions)`);
    console.log('Category counts:', byCategory);
  }
}
