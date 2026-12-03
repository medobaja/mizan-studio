import { compileKit, presets } from './kit.js';
import { initWelcome } from './welcome.js';
import { initSuggestions } from './ai.js';

const byId = id => document.getElementById(id);
const colors = ['paper', 'ink', 'accent'];
const fields = ['nameAr', 'nameEn', ...colors];
const initial = { nameAr: 'واحة', nameEn: 'Oasis', ...presets.oasis };
const draftKey = 'mizan:proof:1';
const preview = byId('preview');
const notice = byId('notice');
const download = byId('download');
let motionTimer;
let exporting = false;
let guestDraft = true;

function values() {
  return Object.fromEntries(fields.map(field => [field, byId(field).value]));
}

function restore() {
  let saved = initial;
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey));
    if (draft) saved = compileKit(draft);
  } catch { /* The editor also works with browser storage disabled. */ }
  setDraft(saved);
}

function setDraft(draft) {
  for (const field of fields) byId(field).value = draft[field];
  update();
}

function update() {
  const current = values();
  for (const color of colors) {
    const hex = current[color].toUpperCase();
    preview.style.setProperty('--proof-' + color, hex);
    document.querySelector('[data-hex="' + color + '"]').textContent = hex;
  }
  byId('preset').value = Object.keys(presets).find(key =>
    colors.every(color => current[color].toUpperCase() === presets[key][color])
  ) || 'custom';
  for (const language of ['ar', 'en']) {
    const field = language === 'ar' ? 'nameAr' : 'nameEn';
    document.querySelector('[data-name="' + language + '"]').textContent = current[field].trim() || '—';
  }
  // Color checks remain live while the user is partway through typing a name.
  const { checks } = compileKit({ ...current, nameEn: initial.nameEn, nameAr: initial.nameAr });
  for (const [key, label] of [['ink', 'Ink'], ['accent', 'Accent']]) {
    const { ratio, pass } = checks[key];
    // Floor to 2 decimals so that a value below 4.5 never appears to meet it.
    byId('ratio' + label).textContent = (Math.floor(ratio * 100) / 100).toFixed(2) + ':1';
    const status = byId('status' + label);
    status.textContent = pass ? 'يجتاز' : 'تباين ضعيف';
    status.dataset.pass = String(pass);
  }
  try {
    compileKit(current);
    download.disabled = exporting;
    notice.textContent = '';
    if (guestDraft) {
      try { localStorage.setItem(draftKey, JSON.stringify(current)); } catch { /* Optional draft. */ }
    }
  } catch {
    download.disabled = true;
    notice.textContent = 'أدخل اسمًا صالحًا في كل لغة لتصدير الحزمة.';
  }
}

for (const field of fields) byId(field).addEventListener('input', update);

byId('preset').addEventListener('change', event => {
  const preset = presets[event.target.value];
  if (preset) {
    for (const color of colors) byId(color).value = preset[color];
    update();
  } else {
    byId('paper').focus();
    notice.textContent = 'اختر لون الورق أو الحبر أو التمييز لتخصيص اللوحة.';
  }
});

function changeView() {
  const view = byId('view').value;
  for (const card of preview.querySelectorAll('[data-card]')) {
    card.hidden = view !== 'both' && card.dataset.card !== view;
  }
}
byId('view').addEventListener('change', changeView);

function playMotion() {
  preview.dataset.motion = byId('motionType').value;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    notice.textContent = 'الحركة مخفّضة حسب إعدادات جهازك.';
    return;
  }
  clearTimeout(motionTimer);
  preview.classList.remove('is-playing');
  void preview.offsetWidth;
  preview.classList.add('is-playing');
  motionTimer = setTimeout(() => preview.classList.remove('is-playing'), 1600);
}
byId('play').addEventListener('click', playMotion);
byId('motionType').addEventListener('change', playMotion);

download.addEventListener('click', async () => {
  const draft = values();
  exporting = true;
  download.disabled = true;
  try {
    let kit = compileKit(draft);
    const endpoint = document.querySelector('meta[name="kit-api"]')?.content;
    if (endpoint) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
        signal: AbortSignal.timeout(8000)
      });
      if (!response.ok) throw new Error('Export request failed');
      kit = await response.json();
    }
    const file = new Blob([JSON.stringify(kit, null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mizan-brand-kit.json';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notice.textContent = 'تم تجهيز ملف الهوية بصيغة JSON مع الألوان ونتيجة فحص التباين.';
  } catch {
    notice.textContent = 'تعذّر تصدير الحزمة. أعد المحاولة بعد التأكد من تشغيل الخادم المحلي.';
  } finally {
    exporting = false;
    try { compileKit(values()); download.disabled = false; } catch { download.disabled = true; }
  }
});

restore();
changeView();
initWelcome({
  readDraft: values,
  setDraft,
  restoreGuest: restore,
  setUser(user) { guestDraft = !user; }
});
initSuggestions({
  readDraft: values,
  applyColors(palette) {
    for (const color of colors) byId(color).value = palette[color].toLowerCase();
    update();
    playMotion();
  }
});
