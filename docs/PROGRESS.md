# سجل التقدم

## المرحلة A — إصلاحات الواجهة (`stage-3b`)

**الحالة:** اجتازت التحقق المحلي ونُشرت بنجاح.

عولج حقل اسم المشروع بوصفه إدخالًا غير متحكم به أثناء الكتابة؛ لا يعاد بناء الواجهة لكل حرف، وتُحفظ قيمة المسودة، وتُؤجَّل إعادة العرض أثناء IME. عند الإرسال يُقصّ الفراغ المحيط ويُرفض الاسم الفارغ أو الأطول من 60 حرفًا برسالة واضحة بالعربية والإنجليزية. أضيف اختبار IME عبر `Input.imeSetComposition` وكتابة نص عادية، والتحقق من القيمة العربية المحفوظة.

أُعيد تنظيم التصميم الأفقي القصير ليستخدم شريطًا علويًا 40px ومساحة عرض منفصلة عن لوحة واحدة بتبويبي المشهد والخصائص وتمرير داخلي. خُفيت الشروح الطويلة في الأفقي، ووُضع شريط الأدوات عموديًا على حافة مساحة العرض. أزيل تكرار اسم المشروع، وأُعد تخطيط الشاشات العريضة بثلاثة أعمدة للمشهد والعرض والخصائص، مع تخطيط متعدد الأعمدة لمشاريع المستخدم وإنشاء المشروع. أضيف معرّف بناء في أسفل الإعدادات يتكون من هاش Git القصير وتاريخ الالتزام.

**التحقق:** نجح `npm run typecheck` و`npm run build` و41 اختبار Playwright: 40 تركيبة (المقاس × اللغة × الثيم) واختبار IME. فُحص عرض الصفحة واحتواء اللوحات وعدم تداخل مساحة العرض والمفتش. هذه محاكاة متصفح وليست اختبارًا على هاتف Redmi 14C فعلي.

**قرارات ومراجع:** استُخدم CSS وDOM الحاليان بدل إضافة إطار واجهة أو مكتبة تخطيط إضافية. أضيفت Playwright بالإصدار المثبت `1.65.2` لأنها مطلوبة للاختبارات. لم تتغير الظلال أو تضاف تأثيرات blur. المراجع الرسمية: [Playwright emulation](https://playwright.dev/docs/emulation)، [Playwright CDPSession](https://playwright.dev/docs/api/class-cdpsession)، [Chrome DevTools Protocol Input](https://chromedevtools.github.io/devtools-protocol/tot/Input/)، [MDN وحدات viewport](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/length)، [MDN `minmax()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/minmax)، [Vite `define`](https://vite.dev/config/shared-options#define).

**الالتزام والوسم:** [`856fdc4`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/856fdc4)، [`stage-3b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-3b). أضيف بعدها commit توثيق النشر `66b119f`.

**النشر:** نُشرت المرحلة مرة واحدة بنجاح عبر Wrangler `4.172.0`. رابط المعاينة: https://2c6a8662.mcp-nexora-ai-model3d.pages.dev

## المرحلة B — التثبيت PWA (`stage-3c`)

**الحالة:** اجتازت القبول المحلي؛ commit وtag دُفعا. محاولة النشر الوحيدة لهذه المرحلة فشلت بسبب مشكلة اتصال، لذلك لم يتولد رابط معاينة جديد. لن تُعاد المحاولة الآن، والمحاولة النهائية الوحيدة محفوظة لنهاية الطابور.

أضيف manifest باسم Nexora 3D وبحقول التشغيل والنطاق والعرض المستقل والاتجاه والألوان واللغة والاتجاه الكتابي المطلوبة. أضيفت أيقونة SVG ومصادر PNG بمقاسات 192 و512 وmaskable، وأيقونة Apple بمقاس 180 وfavicon. تحققت الأبعاد الفعلية بأداة `file`.

أضيف Service Worker لتخزين app-shell بهوية كاش مؤرخة ومرتبطة بهاش Git، مع واجهة واضحة للتحديث الاختياري، وزر تثبيت يستفيد من `beforeinstallprompt` حين يتيحه المتصفح، وتعليمات يدوية لـiOS والمتصفحات الأخرى. اختبارات التشغيل تتحقق من manifest وأيقوناته عبر Chromium CDP، ومن فتح app-shell دون اتصال، ومن واجهتي التثبيت والتحديث. بعد اكتشاف عدم استرجاع بعض الأصول دون اتصال عُدّل `Cache.match` إلى `ignoreVary: true` للأصول الثابتة المحلية؛ واجتازت الاختبارات بعد ذلك.

**التحقق:** نجح `npm run typecheck` و`npm run build`، واختبارات PWA الثلاثة (3/3)، واختبارات Playwright الـ41 (40 تركيبة للمقاسات 360×800 و412×915 و800×360 و1280×720 و1920×1080 مع اللغتين والثيمات الأربعة، واختبار IME). اختبارات PWA فحصت Chromium المكتبي ومحاكاة Android على المقاس 360×800، بما فيها حالة العمل دون اتصال؛ هذه ليست تجربة على جهاز Android فعلي. لم يُستخدم Lighthouse لأن تدقيق PWA في Lighthouse متقادم، واستخدم فحص manifest وService Worker عبر CDP بدلًا منه. لا توجد مشكلة قبول محلية مفتوحة.

**الالتزام والوسم:** [`ac6bd46`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/ac6bd46)، [`stage-3c`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-3c). يتضمن commit ميزات المرحلة واختباراتها وسجل التحقق المحلي.

**النشر:** بعد `npm run build` على commit المرحلة، نُفذت محاولة واحدة عبر Wrangler `4.172.0`، لكنها أعادت `fetch failed` مع تحذير اتصال؛ لم تتم إعادة المحاولة. آخر معاينة منشورة ومتحقق منها تخص المرحلة A: https://2c6a8662.mcp-nexora-ai-model3d.pages.dev. [مرجع Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/).

**مراجع رسمية وقرارات:** [معايير تثبيت Chrome](https://web.dev/articles/install-criteria) تشرح حقول manifest والأهلية، و[تنبيه Chrome بشأن تدقيق Lighthouse](https://developer.chrome.com/docs/lighthouse/pwa/installable-manifest) يوضح تقادم تدقيق PWA. تشرح [نافذة التثبيت](https://web.dev/learn/pwa/installation-prompt) حفظ `beforeinstallprompt` واستدعاءه من اختيار المستخدم، وتشرح [دورة Service Worker](https://web.dev/learn/pwa/service-workers) تحديث العامل وانتظاره، وتعرض [Apple خطوات الإضافة من Safari](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios). يحدد [W3C Web App Manifest](https://www.w3.org/TR/appmanifest/) الحقول وأغراض الأيقونات ومنها `maskable`. وُلد ملف العامل من قائمة أصول البناء عبر [Vite Plugin API](https://vite.dev/guide/api-plugin). ووفق [MDN `Cache.match()`](https://developer.mozilla.org/en-US/docs/Web/API/Cache/match)، يتجاوز `ignoreVary: true` مطابقة ترويسة `Vary` عند استرجاع المورد المخزن إذا طابق عنوانه.

## المراحل التالية

- المرحلة C (`stage-4`): قيد الانتظار.
- المرحلة D (`stage-5`): قيد الانتظار.
- المرحلة E (`stage-5b`): قيد الانتظار.

لا يبدأ MCP أو Cloudflare Workers أو تسجيل Google.
