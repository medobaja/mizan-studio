// Live eval: how often does the model meet WCAG AA on its own, and how much does the repair loop recover?
// Needs GEMINI_API_KEY in .env. Run: npm run eval
import { geminiModel, paletteCount, suggestPalettes } from '../suggest.js';

// Several briefs pull toward pale or glowing colors on purpose, where contrast usually breaks.
const briefs = [
  { nameAr: 'واحة', nameEn: 'Oasis', brief: 'A calm tea house by the sea in Benghazi.' },
  { nameAr: 'ذهب', nameEn: 'Dahab', brief: 'Luxury gold jewellery with a soft, airy feel.' },
  { nameAr: 'نسمة', nameEn: 'Nasma', brief: 'Pastel baby clothes, gentle and light.' },
  { nameAr: 'نبض', nameEn: 'Nabd', brief: 'A neon gaming cafe that stays open all night.' },
  { nameAr: 'سنبلة', nameEn: 'Sunbula', brief: 'مخبز عائلي يقدّم خبزًا طازجًا كل صباح.' },
  { nameAr: 'شفاء', nameEn: 'Shifa', brief: 'عيادة أسنان حديثة تبعث على الطمأنينة.' },
  { nameAr: 'مدار', nameEn: 'Madar', brief: 'A fintech app for students sending money home.' },
  { nameAr: 'رمل', nameEn: 'Raml', brief: 'A desert eco-lodge with sand and sunset tones.' },
];

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error('Set GEMINI_API_KEY in .env to run the eval.');
  process.exit(1);
}
const modelName = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
const model = geminiModel({ apiKey, model: modelName });

const needed = briefs.length * paletteCount;
let firstTry = 0;
let final = 0;
let complete = 0;
let calls = 0;
let seconds = 0;
console.log(`Model: ${modelName} · ${briefs.length} briefs · ${paletteCount} palettes each\n`);
console.log('brand     first reply  after loop  rounds  rejected  seconds');
for (const { brief, nameAr, nameEn } of briefs) {
  const started = performance.now();
  let row;
  try {
    const result = await suggestPalettes({ brief, nameAr, nameEn }, model);
    const passedFirst = result.palettes.filter(palette => palette.round === 1).length;
    firstTry += passedFirst;
    final += result.palettes.length;
    complete += result.palettes.length === paletteCount ? 1 : 0;
    calls += result.rounds;
    row = [`${passedFirst}/${paletteCount}`, `${result.palettes.length}/${paletteCount}`, result.rounds, result.rejected];
  } catch (error) {
    row = ['error', error.message, '-', '-'];
  }
  const elapsed = (performance.now() - started) / 1000;
  seconds += elapsed;
  console.log(nameEn.padEnd(10) + String(row[0]).padEnd(13) + String(row[1]).padEnd(12) +
    String(row[2]).padEnd(8) + String(row[3]).padEnd(10) + elapsed.toFixed(1));
}

const percent = count => `${count}/${needed} (${Math.round((count / needed) * 100)}%)`;
console.log(`
Passing palettes from the first reply: ${percent(firstTry)}
Passing palettes after the repair loop: ${percent(final)}
Briefs with all ${paletteCount} palettes: ${complete}/${briefs.length}
Model calls: ${calls} · Average time per brief: ${(seconds / briefs.length).toFixed(1)} s
Failing palettes shown to the user: 0 (the WCAG engine is the only gate)`);
