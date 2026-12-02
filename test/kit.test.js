import assert from 'node:assert/strict';
import test from 'node:test';
import { compileKit, presets } from '../public/kit.js';

const sample = { nameAr: 'حبر', nameEn: 'Ink', ...presets.oasis };

test('compiles Arabic names, normalizes color case and exports copyable CSS', () => {
  const kit = compileKit({ ...sample, nameAr: '  حبر  ', accent: '#00665a' });
  assert.equal(kit.nameAr, 'حبر');
  assert.equal(kit.accent, '#00665A');
  assert.ok(kit.css.includes('--brand-accent: #00665A;'));
  assert.ok(!kit.css.includes('حبر'));
  assert.equal(compileKit({ ...sample, nameAr: 'ن'.repeat(60) }).nameAr.length, 60);
});

test('uses WCAG luminance and the raw 4.5 threshold', () => {
  const extremes = compileKit({ ...sample, paper: '#FFFFFF', ink: '#000000', accent: '#FFFFFF' });
  assert.deepEqual(extremes.checks, {
    ink: { ratio: 21, pass: true },
    accent: { ratio: 1, pass: false },
  });
  const near = compileKit({ ...sample, paper: '#FFFFFF', ink: '#767676', accent: '#697B70' });
  assert.ok(near.checks.ink.pass);
  assert.equal(near.checks.accent.ratio.toFixed(2), '4.50');
  assert.equal(near.checks.accent.pass, false);
  assert.ok(near.checks.accent.ratio < 4.5);
});

test('all included themes pass both normal-text checks', () => {
  for (const preset of Object.values(presets)) {
    const { checks } = compileKit({ ...sample, ...preset });
    assert.ok(checks.ink.pass);
    assert.ok(checks.accent.pass);
  }
});

test('rejects invalid names, color formats and unexpected payload shapes', () => {
  for (const value of [
    null, [], {}, { ...sample, extra: 1 }, { ...sample, paper: '#fff' },
    { ...sample, accent: '#009900\n' }, { ...sample, ink: 42 },
    { ...sample, nameAr: '  ' }, { ...sample, nameEn: 'x'.repeat(61) },
    { ...sample, nameEn: 'first\nsecond' }, { ...sample, nameAr: 0 },
    { ...sample, nameEn: 'first\u2028second' }, { ...sample, nameAr: 'سطر\u2029ثانٍ' },
  ]) assert.throws(() => compileKit(value), TypeError);
});
