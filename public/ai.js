// AI palette suggestions. They need the local server and a Gemini key; the static demo says so.
const el = id => document.getElementById(id);

const errors = {
  422: 'اكتب وصفًا قصيرًا واسمًا صالحًا للعلامة باللغتين.',
  429: 'هناك اقتراح قيد التنفيذ. انتظر لحظة.',
  502: 'لم تصل إجابة من خدمة الذكاء الاصطناعي. حاول مجددًا.',
  503: 'أضف GEMINI_API_KEY إلى ملف .env ثم أعد تشغيل الخادم.',
};

const ratio = value => (Math.floor(value * 100) / 100).toFixed(2) + ':1';

function card(palette, onPick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'suggestion';
  const swatches = document.createElement('span');
  swatches.className = 'swatches';
  swatches.setAttribute('aria-hidden', 'true');
  for (const color of ['paper', 'ink', 'accent']) {
    const chip = document.createElement('i');
    chip.style.background = palette[color];
    swatches.append(chip);
  }
  const name = document.createElement('strong');
  name.dir = 'auto';
  name.textContent = palette.name;
  const reason = document.createElement('span');
  reason.dir = 'auto';
  reason.textContent = palette.reason;
  const checks = document.createElement('small');
  checks.dir = 'ltr';
  checks.textContent = `${ratio(palette.checks.ink.ratio)} · ${ratio(palette.checks.accent.ratio)}`;
  button.append(swatches, name, reason, checks);
  if (palette.round > 1) {
    const fixed = document.createElement('em');
    fixed.textContent = 'صحّحها النموذج بعد رفض المحرّك';
    button.append(fixed);
  }
  button.addEventListener('click', () => onPick(palette));
  const item = document.createElement('li');
  item.append(button);
  return item;
}

export function initSuggestions({ readDraft, applyColors }) {
  const form = el('suggestForm');
  const status = el('suggestStatus');
  const list = el('suggestions');
  const submit = el('suggestSubmit');
  if (!document.querySelector('meta[name="kit-api"]')) {
    form.hidden = true;
    status.textContent = 'تعمل الاقتراحات على الخادم المحلي بمفتاح Gemini مجاني. التفاصيل في ملف README.';
    return;
  }

  function pick(palette) {
    applyColors(palette);
    status.textContent = `طُبّقت لوحة «${palette.name}».`;
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const { nameAr, nameEn } = readDraft();
    submit.disabled = true;
    list.replaceChildren();
    status.textContent = 'يقترح النموذج ألوانًا، ويفحص المحرّك تباين كل لوحة…';
    try {
      const response = await fetch('./api/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: el('brief').value, nameAr, nameEn }),
        signal: AbortSignal.timeout(120000),
      });
      if (!response.ok) throw Object.assign(new Error('Request failed'), { status: response.status });
      const { palettes, rejected } = await response.json();
      status.textContent = palettes.length
        ? `لوحات اجتازت فحص التباين: ${palettes.length}` + (rejected ? ` · اقتراحات رفضها المحرّك وأُعيد طلبها: ${rejected}` : '')
        : 'لم يقترح النموذج لوحة تجتاز الفحص. جرّب وصفًا آخر.';
      list.replaceChildren(...palettes.map(palette => card(palette, pick)));
    } catch (error) {
      status.textContent = errors[error.status] || 'تعذّر الحصول على اقتراحات. حاول مجددًا.';
    } finally {
      submit.disabled = false;
    }
  });
}
