# ميزان · Mizan Studio

مختبر هوية بصرية للمصمّم والمطوّر. اكتب اسم العلامة بالعربية والإنجليزية، وجرّب ألوانها على ملصقين، ثم نزّل نفس القيم التي اعتمدتها في ملف واحد.

An Arabic-first brand proofing tool. Compare an Arabic and an English poster side by side, check text contrast, and export a JSON handoff containing the approved palette, contrast results, and ready-to-use CSS variables.

![Arabic editor showing the Oasis palette on two posters in Arabic and English](docs/preview.png)

## جرّبه على جهازك

يتطلب Node.js بإصدار 24.2 أو أحدث. من مجلد المشروع شغّل الأمر التالي. يعتمد التطبيق على إمكانيات المتصفح وNode.js المدمجة، لذلك يمكنك تشغيله مباشرة بعد تنزيله.

```sh
npm start
```

افتح [المحرّر المحلي](http://127.0.0.1:4173/). ابدأ بتوليفة «واحة»، واكتب اسمك باللغتين. اجعل لون الحبر قريبًا من لون الورق لترى نتيجة التباين تتغيّر. بعد اختيار الألوان اضغط **تنزيل الحزمة**.

## What the export contains

- The two brand names and three normalized hex colors for paper, ink, and accent.
- Two contrast checks against the paper color. Each includes the full ratio and a pass result for normal text at the WCAG AA threshold of **4.5:1**. This measures those two text pairs only. [W3C contrast criteria](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- A `css` string containing `--brand-paper`, `--brand-ink`, and `--brand-accent`. Copy the string to a stylesheet to use the same colors in another project.

## How it works

The editor stores the most recent valid draft in the browser’s local storage. Each poster has an explicit writing direction. Motion is user-triggered and respects the device’s reduced-motion preference.

The local Node server serves the editor and a stateless `POST /api/kit` endpoint. When served as static files, the editor uses the same compilation function in the browser. All asset URLs are relative, so the editor can also be served from a subdirectory.

| Component | Responsibility |
| --- | --- |
| [Editor](public/app.js) | Preview, local draft, motion and download |
| [Kit engine](public/kit.js) | Input validation, relative luminance, contrast and CSS output |
| [Local API](server.js) | Loopback-only HTTP service, 4 KiB body limit, explicit public file list and security headers |
| [Tests](test/) | Engine behavior and HTTP integration |

### Try the API

With the local server running, use this PowerShell example to compile a palette.

```powershell
$kit = @{
  nameAr = 'واحة'
  nameEn = 'Oasis'
  paper  = '#F5F1E6'
  ink    = '#182823'
  accent = '#006653'
}
Invoke-RestMethod -Uri 'http://127.0.0.1:4173/api/kit' -Method Post -ContentType 'application/json; charset=utf-8' -Body ($kit | ConvertTo-Json)
```

### Run the checks

```sh
npm test
```

The HTTP integration tests start a temporary server on the loopback interface. The sample artwork is drawn in CSS. The app loads its code and assets from the same origin.
