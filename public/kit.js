// Shared by the in-browser editor and the optional local API.
export const presets = Object.freeze({
  oasis: Object.freeze({ paper: '#F5F1E6', ink: '#182823', accent: '#006653' }),
  ember: Object.freeze({ paper: '#FFF1E5', ink: '#2E211E', accent: '#B33317' }),
  cobalt: Object.freeze({ paper: '#EDF3FF', ink: '#19263F', accent: '#254BC0' }),
});

const fieldNames = ['nameAr', 'nameEn', 'paper', 'ink', 'accent'];

function readName(value, field) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text.`);
  const name = value.trim().normalize('NFC');
  // Reject control characters and directional overrides while allowing Arabic joining marks.
  if (!name || [...name].length > 60 || /[\u0000-\u001F\u007F-\u009F\u2028-\u202E\u2066-\u2069]/u.test(name)) {
    throw new TypeError(`${field} must be one line of 1 to 60 characters.`);
  }
  return name;
}

function readColor(value, field) {
  if (typeof value !== 'string' || value.length !== 7 || !/^#[0-9a-f]{6}$/i.test(value)) {
    throw new TypeError(`${field} must be a color in #RRGGBB format.`);
  }
  return value.toUpperCase();
}

function luminance(hex) {
  const [red, green, blue] = hex.slice(1).match(/../g).map(pair => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function compareColors(foreground, background) {
  const first = luminance(foreground);
  const second = luminance(background);
  const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  return { ratio, pass: ratio >= 4.5 };
}

export function compileKit(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== fieldNames.length ||
      !fieldNames.every(field => Object.hasOwn(input, field))) {
    throw new TypeError('Provide nameAr, nameEn, paper, ink and accent.');
  }
  const nameAr = readName(input.nameAr, 'nameAr');
  const nameEn = readName(input.nameEn, 'nameEn');
  const paper = readColor(input.paper, 'paper');
  const ink = readColor(input.ink, 'ink');
  const accent = readColor(input.accent, 'accent');
  const checks = { ink: compareColors(ink, paper), accent: compareColors(accent, paper) };
  const css = `:root {\n  --brand-paper: ${paper};\n  --brand-ink: ${ink};\n  --brand-accent: ${accent};\n}\n`;
  return { nameAr, nameEn, paper, ink, accent, checks, css };
}
