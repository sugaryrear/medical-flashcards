import {execFileSync} from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const projectDirectory = resolve(scriptDirectory, '..');
const sourceOption = process.argv.find(value => value.startsWith('--source='));
const outputOption = process.argv.find(value => value.startsWith('--out='));
const studyIndex = resolve(sourceOption?.slice('--source='.length) ??
    join(scriptDirectory, '../../../../genesonafork-private/study-index'));
const publicDirectory = resolve(outputOption?.slice('--out='.length) ??
    join(projectDirectory, 'public'));
const figuresDirectory = join(publicDirectory, 'assets', 'figures');
const outputData = join(publicDirectory, 'data', 'outlines.json');
const imagePattern = /^kix\.[a-zA-Z0-9_-]+\.(png|jpg|gif|webp)$/i;
const excludedTopLevelSections = new Map([
    ['respiratory system', new Set([
        'practice',
        'external resources',
        'practice and external resources',
    ])],
    ['molecular biology', new Set([
        'practice',
        'external resources',
        'practice and external resources',
    ])],
]);
const excludedFlashcards = new Map([
    ['cardiovascular-system', new Set([
        'precordial catch syndrome',
        'precordial catch syndrome:',
    ])],
    ['gastrointestinal-system', new Set([
        'transverse colon:',
    ])],
    ['genitourinary-system', new Set([
        'symptoms: thirsty, dizzy, fast hr, dry skin, twitches.',
        'thc and eating and pee:',
    ])],
]);
const removedTextFragments = [
    'Omg this is what happens when you smoke weed from the chillum!',
    '**extra stuff**',
    'Biochemistry – Mid - Doctor 2024',
    'Biochemistry – Final - Doctor 2024',
    'full video: Updated MCAT Biochemistry - YouTube',
    'Yeah I took a LOT of acetaminophen in 2021 ? to 2023/2024? Like every morningish.',
    'wait...is that why i pee so much after weed LMFAOOOOO no way.',
    'like you know what im talking about omg hahaha you get it ALL the time like RANDOMLY YOU GET IT YOU JUST IGNORE IT LMFAO BECAUSE ITS NOT HAPPENING “DIRECTLY” DURING SMOKING WEED/FOOD EATING AT NIGHT',
    'i guess this is what i had after smoking weed from chillum',
    '(e.g. to groin or inner thigh - is this not what you had before you stopped smoking weed?)',
];
let removedTextFragmentsCount = 0;
let removedFlashcardsCount = 0;
let redactedPersonalReferenceCount = 0;

function redactPersonalReferences(value) {
    if (typeof value !== 'string') return value;
    let redacted = value
        .replace(/\b(?:sister|mom|mother|lesha)\b/giu, '[redacted]')
        .replace(/\b\d{1,2}\/\d{1,2}\/(?:\d{2}|\d{4})\b/g, '[redacted]');
    redacted = redacted.replace(/\bme\b/giu, '[redacted]');
    if (redacted !== value) redactedPersonalReferenceCount++;
    return redacted;
}

function removeConfiguredText(blocks) {
    for (const block of blocks ?? []) {
        if (typeof block.title === 'string') block.title = redactPersonalReferences(block.title);
        if (Array.isArray(block.runs)) {
            block.runs = block.runs.flatMap(run => {
                if (typeof run.alt === 'string') run.alt = redactPersonalReferences(run.alt);
                if (typeof run.text !== 'string') return [run];
                let text = run.text;
                let removed = false;
                for (const fragment of removedTextFragments) {
                    if (text.includes(fragment)) {
                        text = text.replace(fragment, '').replace(/^[,;:\s]+/, '');
                        removed = true;
                        removedTextFragmentsCount++;
                    }
                }

                function redactEveryString(value) {
                    if (typeof value === 'string') return redactPersonalReferences(value);
                    if (Array.isArray(value)) {
                        for (let index = 0; index < value.length; index++) value[index] = redactEveryString(value[index]);
                        return value;
                    }
                    if (value && typeof value === 'object') {
                        for (const [key, child] of Object.entries(value)) value[key] = redactEveryString(child);
                    }
                    return value;
                }
                if (!text.trim() && removed) return [];
                return [{...run, text: redactPersonalReferences(text)}];
            });
        }
        if (block.type === 'section') removeConfiguredText(block.blocks);
        if (block.type === 'table') {
            for (const row of block.cells ?? block.rows ?? []) {
                for (const [cellIndex, cell] of row.entries()) {
                    if (typeof cell === 'string') {
                        row[cellIndex] = redactPersonalReferences(cell);
                    } else {
                        removeConfiguredText(cell.blocks);
                    }
                }
            }
        }
    }
}

function isWithin(parent, target) {
    const path = relative(parent, target);
    return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function readJson(file) {
    return JSON.parse(readFileSync(file, 'utf8'));
}

function normalizedName(value) {
    return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('en-US');
}

function removeConfiguredFlashcards(blocks, excludedTitles) {
    return (blocks ?? []).filter(block => {
        if (block.type === 'section' && excludedTitles.has(normalizedName(block.title ?? ''))) {
            removedFlashcardsCount++;
            return false;
        }
        if (block.type === 'section') {
            block.blocks = removeConfiguredFlashcards(block.blocks, excludedTitles);
        }
        if (block.type === 'table') {
            for (const row of block.cells ?? block.rows ?? []) {
                for (const cell of row) {
                    if (cell && typeof cell === 'object' && Array.isArray(cell.blocks)) {
                        cell.blocks = removeConfiguredFlashcards(cell.blocks, excludedTitles);
                    }
                }
            }
        }
        return true;
    });
}

function visitRuns(blocks, callback) {
    for (const block of blocks ?? []) {
        for (const run of block.runs ?? []) callback(run);
        if (block.type === 'section') visitRuns(block.blocks, callback);
        if (block.type === 'table') {
            for (const row of block.cells ?? block.rows ?? []) {
                for (const cell of row) {
                    if (typeof cell !== 'string') visitRuns(cell.blocks, callback);
                }
            }
        }
    }
}

if (!existsSync(join(studyIndex, 'outlines')) || !existsSync(join(studyIndex, 'sync'))) {
    throw new Error(`Study index not found or incomplete: ${studyIndex}`);
}
if (!isWithin(projectDirectory, publicDirectory)) {
    throw new Error('Public output must remain inside the flashcards-site project.');
}

const activeFile = join(studyIndex, 'sync', 'active.json');
const activeVersions = existsSync(activeFile) ? readJson(activeFile) : {};
if (!activeVersions || Array.isArray(activeVersions) || typeof activeVersions !== 'object') {
    throw new Error('The active study versions file must contain an object.');
}

const legacyFiles = readdirSync(join(studyIndex, 'outlines'))
    .filter(file => file.endsWith('.json'))
    .sort();
const keys = [...new Set([
    ...legacyFiles.map(file => basename(file, '.json')),
    ...Object.keys(activeVersions),
])].sort();
const outlineRecords = [];
const imageSources = new Map();
let removedGoogleDocLinks = 0;
let removedTopLevelSections = 0;

for (const key of keys) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) throw new Error(`Invalid outline key: ${key}`);
    let outline;
    let imageDirectory;
    const version = activeVersions[key];
    if (version !== undefined) {
        if (typeof version !== 'string' || !/^[a-f0-9]{32}$/.test(version)) {
            throw new Error(`Invalid active version for ${key}.`);
        }
        const versionDirectory = resolve(studyIndex, 'sync', 'versions', key, version);
        if (!isWithin(studyIndex, versionDirectory)) throw new Error(`Invalid version path for ${key}.`);
        outline = readJson(join(versionDirectory, 'outline.json'));
        imageDirectory = join(versionDirectory, 'images');
        outline.key = key;
        outline.version = version;
    } else {
        outline = readJson(join(studyIndex, 'outlines', `${key}.json`));
        imageDirectory = join(studyIndex, 'outline-images', key);
        outline.key = key;
    }

    if (typeof outline.system !== 'string' || !Array.isArray(outline.blocks)) continue;
    if (normalizedName(outline.system) === 'bacteriology') continue;
    outlineRecords.push({outline, imageDirectory});
}

const activeSystems = new Set(outlineRecords.filter(({outline}) => outline.version).map(({outline}) =>
    normalizedName(outline.system)));
const finalRecords = outlineRecords.filter(({outline}) =>
    outline.version || !activeSystems.has(normalizedName(outline.system)));
finalRecords.sort((a, b) => a.outline.system.localeCompare(b.outline.system));
const finalOutlines = finalRecords.map(({outline, imageDirectory}) => {
    removeConfiguredText(outline.blocks);
    redactEveryString(outline);
    const excludedFlashcardsForOutline = excludedFlashcards.get(outline.key);
    if (excludedFlashcardsForOutline) {
        outline.blocks = removeConfiguredFlashcards(outline.blocks, excludedFlashcardsForOutline);
    }
    const excludedSections = excludedTopLevelSections.get(normalizedName(outline.system));
    if (excludedSections) {
        outline.blocks = outline.blocks.filter(block => {
            const excluded = block.type === 'section' && excludedSections.has(normalizedName(block.title ?? ''));
            if (excluded) removedTopLevelSections++;
            return !excluded;
        });
    }
    if (outline.excerptTopics) delete outline.excerptTopics;
    visitRuns(outline.blocks, run => {
        if (typeof run.link === 'string') {
            try {
                const url = new URL(run.link);
                if (url.hostname === 'docs.google.com' || url.hostname.endsWith('.docs.google.com')) {
                    delete run.link;
                    removedGoogleDocLinks++;
                }
            } catch {
                // Preserve non-URL source text; the renderer will not make it an anchor.
            }
        }
        if (!run.image) return;
        if (typeof run.image !== 'string' || !imagePattern.test(run.image)) {
            throw new Error(`Unexpected figure name in ${outline.key}: ${run.image}`);
        }
        const source = resolve(imageDirectory, run.image);
        if (!isWithin(imageDirectory, source)) throw new Error(`Invalid figure path in ${outline.key}.`);
        imageSources.set(`${outline.key}/${run.image}`, {key: outline.key, name: run.image, source});
    });
    return outline;
});

const figuresManifest = [...imageSources.values()];
const temporaryDirectory = join(tmpdir(), `flashcards-export-${process.pid}`);
const manifestFile = join(temporaryDirectory, 'figures.json');
mkdirSync(temporaryDirectory, {recursive: true});
writeFileSync(manifestFile, JSON.stringify(figuresManifest));
rmSync(figuresDirectory, {recursive: true, force: true});
mkdirSync(dirname(outputData), {recursive: true});

let names = {};
try {
    if (figuresManifest.length) {
        const optimizer = join(scriptDirectory, 'optimize-figures.py');
        const python = process.env.PYTHON ?? 'python';
        const output = execFileSync(python, [optimizer, manifestFile, figuresDirectory], {
            encoding: 'utf8',
            maxBuffer: 8 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'inherit'],
        });
        names = JSON.parse(output);
    }
} finally {
    rmSync(temporaryDirectory, {recursive: true, force: true});
}

for (const outline of finalOutlines) {
    visitRuns(outline.blocks, run => {
        if (!run.image) return;
        const exportedName = names[`${outline.key}/${run.image}`];
        if (!exportedName) throw new Error(`The public figure export is missing ${outline.key}/${run.image}.`);
        run.image = exportedName;
    });
}

writeFileSync(outputData, `${JSON.stringify({outlines: finalOutlines})}\n`);
const outputImageBytes = figuresManifest.reduce((total, item) => {
    const name = names[`${item.key}/${item.name}`];
    return total + statSync(join(figuresDirectory, item.key, name)).size;
}, 0);
const sourceImageBytes = figuresManifest.reduce((total, item) => total + statSync(item.source).size, 0);
console.log(`Exported ${finalOutlines.length} flashcard collections; removed ${removedGoogleDocLinks} Google Docs links.`);
console.log(`Excluded ${removedTopLevelSections} configured top-level subcategories.`);
console.log(`Excluded ${removedFlashcardsCount} configured flashcards.`);
console.log(`Removed ${removedTextFragmentsCount} configured personal-text occurrences.`);
console.log(`Redacted ${redactedPersonalReferenceCount} personal-reference occurrences.`);
console.log(`Copied ${figuresManifest.length} referenced figures: ${sourceImageBytes.toLocaleString()} → ${outputImageBytes.toLocaleString()} bytes.`);
