# ميزان · Mizan Studio

مختبر هوية بصرية للمصمّم والمطوّر. اكتب اسم العلامة بالعربية والإنجليزية، وجرّب ألوانها على ملصقين، ثم نزّل نفس القيم التي اعتمدتها في ملف واحد.

An Arabic-first brand proofing tool. Compare an Arabic and an English poster side by side, check text contrast, and export a JSON handoff containing the approved palette, contrast results, and ready-to-use CSS variables.

**[Try the live demo](https://medobaja.github.io/mizan-studio/)** · [جرّب النسخة المباشرة](https://medobaja.github.io/mizan-studio/). The demo is the guest editor, which runs fully in the browser. Accounts need the local server.

![Arabic editor showing the Oasis palette on two posters in Arabic and English](docs/preview.png)

## جرّبه على جهازك

يتطلب Node.js بإصدار 24.2 أو أحدث. من مجلد المشروع شغّل الأمر التالي. يعتمد التطبيق على إمكانيات المتصفح وNode.js المدمجة، لذلك يمكنك تشغيله مباشرة بعد تنزيله.

```sh
npm start
```

افتح [المحرّر المحلي](http://127.0.0.1:4173/). ابدأ بتوليفة «واحة»، واكتب اسمك باللغتين. اجعل لون الحبر قريبًا من لون الورق لترى نتيجة التباين تتغيّر. بعد اختيار الألوان اضغط **تنزيل الحزمة**.

## Run it locally

Requires Node.js 24.2 or newer. There are no packages to install.

```sh
npm start
```

Open the [local editor](http://127.0.0.1:4173/), keep the Oasis preset, and type a brand name in both languages. Move the ink color close to the paper color to watch the contrast check fail. When the colors pass, press **تنزيل الحزمة** (Download kit).

## الحركة والحساب

عند أول زيارة في التبويب تلتقي ورقتان لتشكّلا علامة ميزان، في إشارة إلى معاينة الهوية بالعربية والإنجليزية. اختر **تخطّي** للدخول إلى المحرّر، أو **إنشاء حساب** لحفظ نسخة من هويتك على هذا الخادم. في معاينة الملصق جرّب **شروق** و**كشف جانبي** و**طبعة حبر**، ثم أعد تشغيل الحركة التي تعجبك. يتبع ميزان إعداد تقليل الحركة في الجهاز.

تتيح تجربة الضيف التعديل والتصدير. عند تسجيل الدخول، يمكنك حفظ الهوية الحالية في حسابك أو فتح آخر نسخة حفظتها. يعيد تسجيل الخروج مسودّة الضيف في هذا المتصفح.

<img src="docs/welcome.png" width="260" alt="شاشة ترحيب ميزان على الهاتف وفيها خيارات الدخول وإنشاء حساب والمتابعة كضيف">

[شاهد حركة التقاء الورقتين](docs/welcome-motion.gif)

## What the export contains

- The two brand names and three normalized hex colors for paper, ink, and accent.
- Two contrast checks against the paper color. Each includes the full ratio and a pass result for normal text at the WCAG AA threshold of **4.5:1**. This measures those two text pairs only. [W3C contrast criteria](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)
- A `css` string containing `--brand-paper`, `--brand-ink`, and `--brand-accent`. Copy the string to a stylesheet to use the same colors in another project.

## How it works

The editor keeps the most recent valid guest draft in browser storage. Signed-in edits stay in memory until the user saves them. The Node service stores one saved identity per account in the Git-ignored `.local/accounts.sqlite`. Passwords are hashed using scrypt with individual salts. Sessions use expiring HttpOnly cookies and server-side token digests. Accounts belong to this local server.

The local Node server serves the editor and a stateless `POST /api/kit` export endpoint alongside the account endpoints. When served as static files, the guest editor uses the same compilation function in the browser. All asset URLs are relative, so the guest experience can also be served from a subdirectory.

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

## License

[MIT](LICENSE)
