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

## المرحلة C — العارض ثلاثي الأبعاد (`stage-4`)

**الحالة:** اجتازت القبول المحلي. أُضيف Three.js `0.187.0` وتعريفاته `@types/three@0.187.0` بإصدارات دقيقة. العارض WebGL2 فقط؛ يطلب MSAA عند إنشاء السياق، ويستخدم FXAA مع EffectComposer عند غياب MSAA. العارض مُحمّل ديناميكيًا عند فتح التصميم لتبقى حزمة شاشة المشاريع الأولية خفيفة.

تضيف شاشة التصميم شبكة أرضية وإضاءة بسيطة بلا ظلال آنية، وكاميرا OrbitControls باللمس والماوس والعجلة. يرسم عند الحاجة فقط، ويعيد استخدام عنصر canvas والـrenderer عبر فتح الإعدادات وتغيير اللغة والثيم. الدقة الداخلية محدودة إلى 1280×720 أفقيًا أو 720×1280 عموديًا، وpixel ratio لا يتجاوز 1.5 في وضع الهاتف. تظهر في الإعدادات مقاييس فعلية لـFPS والمثلثات ونداءات الرسم وزمن الرسم والدقة، مع عداد مثلثات مرتبط بحد المشروع. أضيفت رسائل WebGL2 غير المدعوم وفقد/استعادة السياق.

**التحقق:** نجح `npm run typecheck` و`npm run build`، واختبارات Playwright الـ47 (مصفوفة 40 حالة للمقاسات الخمسة × اللغتين × الثيمات الأربعة، واختبار IME، وستة اختبارات للعارض: MSAA/FXAA، حدود الدقة، إعادة استخدام canvas، WebGL2 غير المدعوم، فقد السياق، وCPU throttling)، واختبارات PWA الثلاثة (3/3). في محاكاة CDP عند 4× سُجّل زمن رسم 1.1ms، ونداء رسم واحد، و0 مثلث للمشهد الفارغ، ودقة داخلية 567×820 عند ratio 1.5؛ زمن تفاعل Playwright الكلي 656ms. هذه محاكاة Chromium وليست قياسًا على جهاز Redmi 14C فعلي.

**قرارات ومراجع:** لا يوجد loop مستمر أو ظلال لحظية؛ القياس يعتمد `renderer.info`، وFPS يُحسب من الرسم الفعلي ثم يعود إلى صفر عند السكون. اختُبر مسار FXAA بمحاكاة غياب MSAA، كما اختُبر مسار WebGL2 غير المتاح. مراجع Three.js الرسمية: [WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) لخصائص السياق والدقة والإحصاءات وفقد السياق، و[OrbitControls](https://threejs.org/docs/pages/OrbitControls.html) لإيماءات الإصبع الواحد والإصبعين والماوس، و[FXAAShader](https://threejs.org/docs/pages/module-FXAAShader.html) و[EffectComposer](https://threejs.org/docs/pages/EffectComposer.html) للبديل الاحتياطي؛ كذلك [MDN حدث فقد السياق](https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/webglcontextlost_event)، و[CDP CPU throttling](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setCPUThrottlingRate)، و[Three.js على npm](https://www.npmjs.com/package/three).

**ملاحظة معروفة:** يظهر تحذير build لحجم chunk العارض المنفصل (575.11KB غير مضغوط، 142.53KB gzip)؛ لا يُحمّل إلا داخل شاشة التصميم. لا توجد نتيجة اختبار على هاتف Android فعلي.

**الالتزام والوسم:** [`e8debf6`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/e8debf6)، [`stage-4`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-4).

**النشر:** نجحت المحاولة الوحيدة بعد دفع commit ووسمه عبر Wrangler `4.172.0`. رابط المعاينة: https://81fbdab0.mcp-nexora-ai-model3d.pages.dev. تظل محاولة النشر النهائية الإضافية محفوظة لنهاية الطابور بسبب فشل اتصال نشر B.

## المرحلة D — محرك الأوامر (`stage-5`)

**الحالة:** اجتازت القبول المحلي. أضيفت حزمة TypeScript مستقلة عن DOM، مع إعداد typecheck منفصل يستخدم مكتبات ES فقط. نموذج المشهد يحفظ معرّفات الكائنات وتحولاتها وخامات PBR؛ ويدعم المكعب والكرة والأسطوانة والمخروط والمستوى والحلقة مع أعداد مثلثات محددة. أضيفت أوامر add_primitive وset_transform وset_material وrename وduplicate وdelete، ومعاملات batch ذرية، وUndo/Redo، وملخص بعد كل أمر.

تتحقق مخططات Zod الصارمة من الحقول والقيم، وتُولّد منها مخططات JSON Schema Draft 2020-12 وصفحة عربية/إنجليزية على `#/docs`. رسائل الرفض تعرض القيم المسموحة أو أرقام الحد والحالي والمطلوب. تُستخدم حدود الجودة المشتركة نفسها في الواجهة والمحرك، وتشمل حد المجسم والمشهد وأقصى ضلع للصورة. يوفّر `get_environment` المستوى والحدود والعدادات والأوامر ووضع `local/guest/mcp` من دون تشغيل أي اتصال MCP.

**التحقق:** نجح `npm run typecheck` (بما فيه التحقق المعزول بلا DOM)، و`npm run test:unit` (12/12)، و`npm run build`، واختبارات Playwright الـ47 (40 تركيبة المقاس × اللغة × الثيم، إضافةً إلى IME واختبارات العارض الستة). نجحت اختبارات PWA الـ3/3، وتأكدت إمكانية فتح صفحة المخططات دون اتصال بعد تخزين الملفات مسبقًا. أظهر البناء حزمة البداية 46.84KB (15.06KB gzip)، وحزمة التوثيق المحمّلة عند فتحها فقط 97.60KB (28.33KB gzip)؛ يظل تحذير حجم حزمة العارض السابقة قائمًا. كل القياسات المتجاوبة محاكاة Chromium وليست اختبارًا على هاتف Android فعلي.

**قرارات ومراجع:** حدود الجودة مصدر واحد في `src/engine/limits.ts` بدل نسخها بين المحرك والواجهة. الحد الأقصى للدفعة 100 أمر، وعمق سجل Undo/Redo حتى 100 عملية. لا توجد أوامر لاستيراد الصور في هذه المرحلة؛ تحقق أبعاد الصورة متاح في المحرك، ويعرض `get_environment` الحد لكن لا توجد أصول صور مخزنة. استُخدم [Zod v4 وتحويل JSON Schema](https://zod.dev/json-schema) مع [معيار JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core)، وتهيئة الاختبارات من [دليل Vitest الرسمي](https://vitest.dev/guide/). الإصدارات مثبتة: `zod@4.6.7` و`vitest@5.1.2`؛ بيئة Node هي `v24.22.1` ومتوافقة مع متطلبات Vitest المنشورة.

**الالتزام والوسم:** [`c00a030`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/c00a030)، [`stage-5`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-5).

**النشر:** نجحت المحاولة الوحيدة بعد دفع commit ووسمه عبر Wrangler `4.172.0`. رابط المعاينة: https://43b50253.mcp-nexora-ai-model3d.pages.dev. تظل محاولة النشر الإضافية الوحيدة محفوظة لنهاية الطابور بسبب فشل B.

## ملخص طابور F–H

اكتملت F (`stage-5b`) وG (`stage-6a`) وH (`stage-6b`) على `main` ضمن الطابور المصرح به؛ دُفع commit H والوسم إلى GitHub. لم يبدأ أي مزوّد 3D أو MCP إضافي أو Workers أو تسجيل Google.

- **F:** commit [`f879e50`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/f879e50)، الوسم [`stage-5b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-5b)، والمعاينة الناجحة https://ac67e47a.mcp-nexora-ai-model3d.pages.dev.
- **G:** commit [`c1fdcbb`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/c1fdcbb)، الوسم [`stage-6a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-6a). فشلت محاولة النشر الوحيدة أثناء رفع الملفات عند 14/37 (`Failed to upload files`) ولم تُكرر؛ نُشرت H والمحاولة النهائية لاحقًا بنجاح.
- **H:** commit [`daa930a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/daa930a)، والوسم [`stage-6b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-6b). نجح نشر H على https://201c0527.mcp-nexora-ai-model3d.pages.dev، كما نجحت المحاولة النهائية على https://e879470c.mcp-nexora-ai-model3d.pages.dev؛ كلا الرابطين أعاد HTTP 200.

## سجل تاريخي — توقف E قبل استكمالها ضمن F — 2026-12-10

**الحالة حينها:** توقّف الطابور في ذلك اليوم ولم تجتز المرحلة القبول؛ لم يكن قد أُنشئ commit أو tag أو نشر لاستكمال E.

**السبب:** تعذّر إثبات إعادة تسمية العنصر من شجرة المشهد؛ ظل الاسم `Cube A` بدل `Renamed Cube` بعد محاولتي إصلاح. نجح اختبار حدود الدفعات، وفحوص TypeScript والبناء واختبارات الوحدة (12/12)، لكن مصفوفة Playwright الكاملة واختبارات PWA للمرحلة E لم تكتمل.

**التغييرات المحلية في ذلك التاريخ:** شملت `playwright.config.ts` و`src/main.ts` و`src/renderer.ts` و`src/styles.css` و`src/design-bridge.ts` و`src/design-storage.ts` و`tests/responsive.spec.ts` و`tests/editor.spec.ts`. حُفظت هذه التغييرات لاحقًا على `wip/stage-5b`، ثم اجتازت معايير F واندُمجت في `main`.

**مشكلة معروفة:** تحذير حجم حزمة العارض `649.08KB` غير مضغوطة (`162.15KB` gzip). لم يحدث اختبار على هاتف فعلي. لم تُنفذ محاولة النشر النهائية الإضافية المحفوظة بسبب توقف الطابور عند E.


## المرحلة F — استكمال محرر المشهد وإصلاح الواجهة (`stage-5b`) — 2026-12-11

**الحالة:** اجتازت القبول، ووسمها `stage-5b`، ودُفعت إلى GitHub ثم دُمجت في `main` بالتقديم السريع. استُكمل ضمنها العمل الذي توقّف سابقًا في E.

أُصلح سبب تعطل إعادة التسمية: حقل اسم الكائن يرسل `data-object-name-id` بينما كان المعالج يقرأ `data-object-id` فقط؛ أصبح المعالج يقبل المعرّفين، وبقي مفتش شجرة المشهد مفتوحًا بعد إعادة التسمية. اكتملت شجرة المشهد (تحديد، تسمية، إخفاء وإظهار، حذف)، والتحويلات والخامات الرقمية، وأدوات التحويل، وسجل أوامر JSON مع التراجع، والحفظ المحلي في IndexedDB، وتصدير GLB ورسائل حدود المستوى. اختبر Playwright التسمية والحذف والتراجع والإخفاء والحفظ والتصدير.

أزيلت تسميات المراحل الداخلية من الواجهة، وحذفت جملة التوصية المكررة في صفحة الإنشاء، وأزيل وصف العنوان الزائد. توسعت لوحة التشخيص لتكشف العناصر التي تتجاوز حدود الشاشة أو صندوقها، وأضيف اختبار لها على 360×800. أُعيد ترتيب اسم المشروع وشارة مستواه في صف واحد.

**التحقق:** نجح `npm run typecheck` و`npm run test:unit` (12/12) و`npm run build` وPlaywright الكامل (50/50). تتضمن المصفوفة 40 تركيبة من المقاسات 360×800 و412×915 و800×360 و1280×720 و1920×1080، واللغتين العربية والإنجليزية، والثيمات الأربعة، مع فحص مسارات المشاريع والإنشاء والتصميم ذي المعرّف، وتساوي العرض القابل للتمرير والعرض الداخلي، واحتواء اللوحات وعدم التداخل. نجحت اختبارات PWA الثلاثة (3/3)، بما فيها ظهور شريط التحديث وتشغيل «تحديث الآن» وإرسال `SKIP_WAITING` والعمل دون اتصال في محاكاة Chromium. لم يظهر استخدام blur في CSS. هذه محاكاة متصفح وليست اختبارًا على Redmi 14C فعلي.

**الالتزام والوسم:** [`f879e50`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/f879e50)؛ [`stage-5b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-5b). دُفع فرع `wip/stage-5b` والوسم، ثم دُمج الفرع في `main` ودُفع.

**النشر:** نجحت محاولة النشر الوحيدة للمرحلة عبر Wrangler `4.172.0`. المعاينة: https://ac67e47a.mcp-nexora-ai-model3d.pages.dev.

**ملاحظة معروفة:** ما زال البناء يحذر من حجم chunk العارض المنفصل (649.08KB غير مضغوط، 162.15KB gzip)، ولا يُحمّل إلا في شاشة التصميم. لم يُجر اختبار على هاتف فعلي.

## المرحلة G — استيراد GLB (`stage-6a`) — 2026-12-11

**الحالة:** اجتازت القبول المحلي، وثُبتت على `main` ودُفعت إلى GitHub مع الوسم `stage-6a`. تدعم `import_glb` ملف الجهاز بالاختيار أو السحب والإفلات ورابط URL؛ يظهر توضيح عند منع CORS. التحليل يعرض عدد المثلثات لكل شبكة وللمشهد، وأحجام الصور، والخامات الناقصة، وحجم الملف وحده حسب المستوى (8/24/48 MiB). يُطبّع النموذج إلى Y-up ويُوسّط على الأرض، ويُضبط أكبر بُعد افتراضيًا إلى مترين مع خيار تغييره.

عند `optimize: auto` تُجرب نسخة meshoptimizer WASM التبسيط ببيانات السمات، بما فيها UV، وتُصغّر الصور إلى الحد المناسب للمستوى؛ وتعرض المعاينة الأرقام قبل/بعد، وترفض النموذج برسالة رقمية إذا بقي خارج الحدود. `optimize: off` يعطل المحاولة. يحفظ الملف الأصلي في IndexedDB لإعادة معالجته لاحقًا. أضيف زر الاستيراد ومعاينة التحليل قبل التأكيد، وحُمّلت GLTF/Draco/meshopt/KTX2 وأصول مفككاتها على نحو كسول؛ فحص `dist/sw.js` لم يجد أي روابط مفككات في precache.

**التحقق:** نجح `npm run typecheck` و`npm run test:unit` (19/19) و`npm run build`. اجتاز Playwright الكامل 53/53، بما فيها مصفوفة 40 تركيبة (5 مقاسات × لغتين × 4 ثيمات)، ومسارات المشاريع والإنشاء والتصميم، وفحص `scrollWidth`/`clientWidth` وعدم القص أو التداخل وظهور معرّف البناء. نجحت اختبارات PWA 3/3، بما فيها شريط التحديث والعمل دون اتصال. أثبت اختبار Vitest المولّد لشبكة كبيرة أن WASM يبسّطها لتدخل ميزانية المستوى. لم يظهر `blur` أو `backdrop-filter` في CSS. البناء يخرج chunk الاستيراد منفصلًا (`320.50KB`، `90.66KB` gzip) فلا يدخل في app shell الأولي.

**مراجع رسمية وقرارات:** [Three.js GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html)، [DRACOLoader](https://threejs.org/docs/pages/DRACOLoader.html)، [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html)، و[meshoptimizer JavaScript README](https://raw.githubusercontent.com/zeux/meshoptimizer/master/js/README.md). ثُبت `meshoptimizer@1.1.1` بدقة. يصف المصدر الرسمي التبسيط بأنه تقريبي وفاقد، لذلك لا يضمن بلوغ عدد المثلثات المطلوب؛ يرفض التطبيق النموذج إذا لم يفِ بالحد بعد المحاولة. اختبار CORS يحاكي خطأ المتصفح `Failed to fetch` ولا يمثل اختبارًا على خادم خارجي فعلي.

**الالتزام والوسم:** [`c1fdcbb`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/c1fdcbb)، [`stage-6a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-6a). دُفع `main` والوسم.

**النشر:** نُفذت المحاولة الوحيدة بعد إعادة البناء على commit المرحلة؛ فشلت أثناء رفع الملفات (`Failed to upload files` عند 14/37). لم تُكرر. في ذلك الوقت كانت معاينة F آخر معاينة ناجحة؛ ثم نجح نشر H ومحاولة الطابور النهائية كما هو موثق أدناه.

**مشكلة معروفة:** لم يُختبر الأداء على هاتف Redmi 14C فعلي. التبسيط مع UV محاولة محسوبة وليست ضمانًا للحفاظ التام على UV أو بلوغ الحد. لا تُختبر خوادم CORS خارجية فعليًا في بيئة الاختبار.

## المرحلة H — لقطات متعددة الزوايا ومرجع بصري (`stage-6b`) — 2026-12-11

**الحالة:** اكتملت التغييرات واجتازت القبول المحلي. أضيف `capture_views` إلى مخططات محرك الأوامر والتحقق والتنفيذ والتوثيق المولد. يلتقط المشهد كله أو مجسمًا محددًا من front/back/left/right/top/three_quarter، بأبعاد افتراضية 512×512 وحدود الصورة الخاصة بمستوى المشروع، بصيغة PNG أو JPEG data URL. يجري الرسم على render target منفصل بخلفية محايدة وإضاءة مسطحة، ويعيد بيانات الكاميرا وخيار contact sheet من دون تغيير كاميرا العارض. يمنع التحقق وضع الأمر ضمن `batch`.

أضيفت قاعدة IndexedDB `references` مع ترقية قاعدة البيانات إلى الإصدار 3، وواجهات رفع صورة المرجع وعرضها فوق المشهد، وإظهارها أو إخفائها وحذفها والتحكم في شفافيتها؛ تُستعاد بعد فتح المشروع وتُحذف عند حذفه. تعرض الواجهة خيارات الالتقاط والنتائج والصور وبيانات الكاميرا، مع تنزيل صورة منفردة أو metadata JSON. لم تُضف مكتبات أو اتصالات خارجية.

**التحقق:** نجح `npm run typecheck`، و`npm run test:unit` (20/20)، و`npm run build`، واختبارات Playwright الكاملة (54/54)، و`npm run test:pwa` (3/3). شملت المصفوفة 40 تركيبة من خمسة مقاسات × لغتين × أربعة ثيمات على المسارات المطلوبة؛ نجح فحص تساوي `scrollWidth` و`clientWidth` والاحتواء وعدم التداخل، واختبار اللمس في 800×360 و1280×720، وظهور رقم البناء في الإعدادات. اختبر PWA ظهور شريط «يتوفر تحديث» واختيار «تحديث الآن» ورسالة `SKIP_WAITING`. شملت اختبارات H صيغتي PNG/JPEG وcontact sheet وثبات الكاميرا وحفظ المرجع واستعادته وحذفه. اكتُشف خلال القبول أن أقسام H كانت تضغط ارتفاع العارض في landscape، وأن الشريط يغطي نقطة اللمس؛ عُدّل تدفق الصفحة وارتفاع العارض وموضع الشريط، ثم اجتازت المصفوفة كاملة. هذه محاكاة Chromium وليست اختبارًا على Redmi 14C فعلي.

**مراجع رسمية وقرارات:** لا مكتبات جديدة. راجعت وثائق Three.js الرسمية لـ[WebGLRenderTarget](https://threejs.org/docs/pages/WebGLRenderTarget.html) للرسم خارج الشاشة، و[WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) لقراءة pixels وإدارة حالة target/viewport، و[PerspectiveCamera](https://threejs.org/docs/pages/PerspectiveCamera.html) لحساب الإسقاط. لا توجد تأثيرات blur ثقيلة.

**الالتزام والوسم:** [`daa930a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/daa930a)، [`stage-6b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-6b). دُفع `main` والوسم إلى GitHub.

**النشر:** نجحت محاولة H الوحيدة عبر Wrangler `4.172.0` على https://201c0527.mcp-nexora-ai-model3d.pages.dev واستجاب الرابط بـHTTP 200. ثم نجحت المحاولة النهائية الوحيدة للطابور على https://e879470c.mcp-nexora-ai-model3d.pages.dev واستجاب الرابط بـHTTP 200؛ هذه هي أحدث معاينة.

**المشكلات المعروفة:** لم يُختبر الأداء على هاتف Redmi 14C فعلي؛ قد تختلف الذاكرة والأداء على الجهاز الحقيقي عن محاكاة Chromium.


## المرحلة N — ملء الشاشة وتخطيط الهاتف (`stage-7a`) — 2026-12-11

**الحالة:** اجتازت القبول المحلي الكامل؛ ثبتت على `main` ودُفعت إلى GitHub مع الوسم `stage-7a`.

أصبح manifest يستخدم `fullscreen` مع ترتيب `display_override` المطلوب و`orientation: any`. أضيف زر Fullscreen API في الإعدادات مع رسائل الدعم والفشل، وملاحظة حذف التطبيق المثبت وإعادة تثبيته. احتفظنا بـ`viewport-fit=cover` وsafe-area على الجهات الأربع. شاشة التصميم تضع شارة المستوى وعدّاد مثلثات واحدًا في الرأس؛ شريط الأدوات الأساسي أربع أدوات مع قائمة إجراءات ثانوية محددة داخل viewport؛ قسم المرجع مخفي افتراضيًا؛ ودرج المشهد والخصائص ثلاثي الحالات. أصلح الاختبار تدفق فتح المرجع قبل رفع الملف وتمرير canvas قبل اختبار اللمس؛ وأزيلت قاعدة CSS متأخرة كانت تفرض toolbar أفقيًا عند 800×360 و640×360.

**التحقق:** نجح `npm run typecheck` (exit 0)، و`npm run test:unit` (20/20)، و`npm run build`، و`npm run test:e2e` (70/70)، و`npm run test:pwa` (5/5). تضمنت Playwright مصفوفة 56 تركيبة من 7 مقاسات (360×800، 412×915، 360×640، 800×360، 640×360، 1280×720، 1920×1080) × لغتين × أربعة ثيمات، إضافة إلى المحرر والعارض وتشخيص القياسات وIME. تحقق الاختبار من مساحة 3D والعداد الواحد وفتح القائمة وتفاعل عناصرها ودورة حالات الدرج؛ واختبر PWA manifest والعمل دون اتصال وتثبيت التطبيق، ودخول/خروج Fullscreen والمسار غير المدعوم. عرض البناء قبل commit المعرّف `36ea9bd · 2026-12-11` في الإعدادات؛ سيعاد البناء بعد تثبيت commit المرحلة. لا يوجد اختبار على هاتف فعلي، والقياسات محاكاة Chromium.

**القرارات والمراجع:** لا مكتبات أو اتصالات جديدة؛ استخدمنا Fullscreen API الأصلية وCSS/DOM الحاليين مع safe-area وطبقة قائمة قابلة للتمرير. راجع [W3C Web App Manifest](https://www.w3.org/TR/appmanifest/)، و[MDN Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API)، و[MDN CSS `env()`](https://developer.mozilla.org/en-US/docs/Web/CSS/env)، و[MDN viewport meta](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport)، و[W3C CSS 2.2 z-index](https://www.w3.org/TR/CSS22/visuren.html#z-index)، و[Playwright emulation](https://playwright.dev/docs/emulation). التفاصيل في `docs/DECISIONS.md`.

**الالتزام والوسم:** [`01b526f`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/01b526f)، [`stage-7a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-7a). دُفع `main` والوسم بنجاح.

**النشر:** أُعيد البناء بعد commit وتحقق وجود `01b526f` في ملفات الإنتاج. نُفذت محاولة النشر الوحيدة عبر Wrangler `4.172.0`، لكنها انتهت بمهلة انتظار رمز التفويض في OAuth قبل رفع الملفات؛ لم تُكرر، ولم يتولد رابط معاينة جديد. آخر معاينة ناجحة: https://e879470c.mcp-nexora-ai-model3d.pages.dev.


## المرحلة O — التصدير (`stage-7b`) — 2026-12-11

**الحالة:** اجتازت القبول المحلي؛ دُفع commit `6ad3ac6` والوسم `stage-7b` إلى GitHub، ونُشرت معاينة التطبيق بنجاح بعد البناء. خدمة التحويل لم تُنشر.

أضيفت نافذة تصدير موحدة لـGLB وglTF وOBJ/MTL وSTL وPLY، مع الاسم ومحور Y-up/Z-up والوحدة وتضمين الخامات. تُحمّل مصدّرات Three.js عند الطلب. أُنشئ MTL محليًا بأسماء خامات فريدة، ويطابق `usemtl` الملف؛ وعند تعطيل الخامات لا يصدر OBJ ملف MTL. لم يُضف USDZ لعدم اختيار مصدّر Three.js مستقر مناسب في هذا المسار.

أضيفت `services/converter` لتحويل GLB إلى FBX عبر Blender دون واجهة، بحد 25 MiB وتزامن محدود وCORS بقائمة أصول ومفتاح API اختياري، ورفض المراجع الخارجية، وسكربت ثابت عبر `spawn` دون shell. ملفات المهام مؤقتة وتُنظف بعد 30 دقيقة، ومحتواها لا يسجل. صورة Docker غير جذرية وتحدد موارد الحاوية. يدعم الموقع حفظ رابط الخدمة ومفتاح اختياري محليًا، ورفع GLB ثم متابعة المهمة وتنزيل FBX، مع رسائل أخطاء وإعادة محاولة عند انقطاع الاتصال. أضيف أمر `export` إلى المحرك والتوثيق، وأظهرت `get_environment` الصيغ المحلية/البعيدة. حدث README لتوثيق التشغيل المحلي وCompose؛ لم تُنشر خدمة التحويل.

**التحقق:** نجح `npm run typecheck`، و`npm run test:unit` (21/21)، و`npm run test:converter` (5/5؛ شمل تحويلًا حقيقيًا بBlender 4.0.2)، و`npm run test:e2e` (73/73)، و`npm run test:pwa` (5/5 مع بناء الإنتاج). تضمنت Playwright مصفوفة 56 تركيبة من 7 مقاسات × لغتين × أربعة ثيمات، وبينها المقاسات المطلوبة 360×800 و412×915 و800×360 و1280×720 و1920×1080، واختبارات التصدير وإعداد المفتاح وإعادة المحاولة. تحقق اختبار المتصفح من إرسال ترويسة Authorization بمفتاح وهمي، ومن استمرار المهمة وتنزيل FBX بعد ثلاث محاولات حالة فاشلة للشبكة. مخرجات التصدير المنفصلة محملة كسولًا؛ حزمة البداية 216.69KB (62.95KB gzip)، والعارض 426.05KB (102.89KB gzip). لم يُبنَ Dockerfile لأن Docker غير متاح. الاختبارات محاكاة Chromium وليست اختبارًا على هاتف فعلي.

**القرارات والمراجع:** سُجلت الاختيارات والبدائل وروابط المراجع الرسمية في `docs/DECISIONS.md`؛ وتضم مراجع Three.js exporters وBlender FBX وNode child_process وDocker Compose وMDN CORS وKhronos glTF.


**الالتزام والوسم والنشر:** [`6ad3ac6`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/6ad3ac6)، [`stage-7b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-7b). دُفع `main` والوسم إلى GitHub. بعد إعادة بناء الإنتاج والتحقق من معرّف البناء `6ad3ac6`، نجحت محاولة النشر الوحيدة عبر Wrangler `4.172.0` على https://e0020d2f.mcp-nexora-ai-model3d.pages.dev؛ تحقق HTTP 200. رابط الفرع: https://preview.mcp-nexora-ai-model3d.pages.dev. لم تُنشر خدمة التحويل.


## المرحلة P — قياس التطابق مع الصورة المرجعية (`stage-7c`) — 2026-12-11

**الحالة:** اجتازت القبول المحلي؛ دُفع commit `01ab500` والوسم `stage-7c` إلى GitHub. نجح بناء الإنتاج بعد الالتزام.

أضيف `compare_to_reference` إلى المخططات والتحقق والتنفيذ والتوثيق. يستخدم الصورة المحفوظة من H؛ يختار قناع alpha عند وجود الشفافية، وإلا يفصل الخلفية المتصلة بالحواف بقيمة RGB قابلة للضبط. يرسم المشهد من front افتراضيًا بكاميرا Orthographic، ويطبع القناعين بعد قصهما وتوسيطهما على 256×256، ثم يعرض IoU من 0 إلى 1 ونسب الأبعاد وصورة فرق حمراء للجزء الناقص وزرقاء للزائد. خيار البحث يقارن ست زوايا قياسية ويعرض درجاتها. بقي المشهد وكاميرا المستخدم دون تغيير في اختبار المحرر.

**التحقق:** نجح `npm run typecheck`، و`npm run test:unit` (27/27، منها cube مقابل cube وcube مقابل sphere واستخراج alpha/الخلفية واختبار ألوان الفرق)، و`npm run test:converter` (5/5 مع Blender 4.0.2)، و`npm run test:e2e` (74/74)، و`npm run test:pwa` (5/5 مع بناء الإنتاج). شملت Playwright مصفوفة 56 تركيبة من 7 مقاسات × لغتين × أربعة ثيمات، بينها كل المقاسات المطلوبة، واختبار واجهة المقارنة والنتيجة والاتجاهات الست وثبات المشهد والكاميرا. كشف القبول تجاوز شريط الشفافية الافتراضي بمقدار 2px؛ ضُبط الهامش وقياس الصندوق، ثم اجتازت المصفوفة بالكامل. رقم البناء ظاهر في إعدادات كل حالة بالمصفوفة. هذه محاكاة Chromium وليست قياسًا على هاتف فعلي.

**الالتزام والوسم:** [`01ab500`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/01ab500)، [`stage-7c`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-7c). دُفع `main` والوسم إلى GitHub.

**البناء والنشر:** أُعيد بناء الإنتاج بعد commit، وظهر معرّف البناء `01ab500` في `dist`. فشلت محاولة النشر الوحيدة عبر Wrangler `4.172.0` أثناء رفع الملفات عند 36/41 (`Failed to upload files`)، ولم تُكرر. لا توجد معاينة منشورة لـP؛ رابط فرع المعاينة السابق https://preview.mcp-nexora-ai-model3d.pages.dev أعاد HTTP 200 لكنه ما زال يحتوي build المرحلة O (`6ad3ac6`) لا P.

**الأسرار:** استُخدمت مراجع الاعتماد المحفوظة للمصادقة المصرح بها إلى GitHub وCloudflare فقط؛ لم تُقرأ أو تُطبع القيم، ولم تُحفظ في ملفات المشروع أو commits أو السجلات.

**القرارات والمراجع:** خيارات استخراج القناع والقص والتطبيع ودقة 256×256 وإعادة استخدام العارض وحدود IoU مسجلة في `docs/DECISIONS.md`. تُعرض نسبة الأبعاد منفصلة ولا تُقاس الألوان أو التفاصيل الداخلية أو الموقع الفيزيائي أو المنظور. قد تؤثر الخلفيات المتدرجة والظلال أو تشابه لون المجسم مع الخلفية على الفصل، والبحث يقتصر على ست اتجاهات قياسية.


## المرحلة R — جسر MCP عبر Worker وDurable Object (`stage-8a`) — 2026-12-12

**الحالة:** اجتازت التحقق المحلي ونُشر Worker بنجاح بعد استئناف المرحلة بالتوكن الجديد. المحاولة القديمة المرفوضة موثقة أدناه كتاريخ قبل حل الصلاحية.

أضيف Worker `workers/bridge` وDurable Object `Session` بترحيل SQLite (`new_sqlite_classes`) وقناة WebSocket عبر hibernation. تنشأ الجلسة بسر عشوائي 128 بت مخزّن كتجزئة فقط، افتراضيًا 24 ساعة وبحد أقصى 7 أيام، مع bearer endpoint للجلسة نفسها، وتجديد وإلغاء، و3 جلسات/ساعة لكل IP مُجزّأ وحد 60 نداء/دقيقة لكل سر. فُرض Origin مسموح وHTTPS على الشبكة العامة، وحد 1MB للطلب والنتيجة، نداءان معلّقان، ومهلة 25 ثانية، وسجل نشاط محدود بلا محتوى أو أسرار. التسجيل الرصدي في Wrangler معطّل.

سجّل MCP SDK المثبّت ثماني أدوات وموردًا يولّد مخططات JSON من Zod. يُعاد الالتقاط عبر صور MCP JPEG حتى 512px. أضيف README لاختبار MCP Inspector، واختبار SDK ضد `wrangler dev` يتحقق من إتاحة الأدوات عبر مسار السر وعبر Authorization: Bearer.

**التحقق المحلي والحي:** نجح `npm run typecheck`، و`npm run test:unit` (33/33)، و`npm run test:worker` (4/4)، و`npm run typecheck:worker`، و`npm run worker:smoke` (8 أدوات عبر طريقي السر وBearer)، و`npm run worker:build` (dry-run: ‏916.53 KiB، منها 175.87 KiB gzip). يعمل smoke test الآن على إيقاف شجرة Wrangler بعد النجاح. معرّف بناء التطبيق الذي تحققنا منه هو `0174816`. بعد نشر R أعاد `/health` حالة HTTP 200؛ preflight من نطاق preview والإنتاج أعاد 204، وOrigin غير المصرح أعاد 403.

**مراجع وقرارات:** سجل `docs/DECISIONS.md` مراجع Cloudflare وMCP وClaude وChatGPT وحدود SQLite وخطة OAuth اللاحقة مع تسجيل Google. اختير Miniflare مباشرةً للاختبارات بسبب تعارض peer dependency بين إضافة Cloudflare Vitest وVitest المثبتة في المشروع. انظر دليل [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) الرسمي.


**الالتزام والوسم والبناء:** دُفع commit [`0174816`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/0174816) والوسم [`stage-8a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-8a) إلى `origin/main`؛ تحقق تطابق الفرع والوسم البعيدين. نجح `npm run build` بعد التثبيت وظهر معرّف البناء `0174816` في `dist`.

**محاولة النشر الوحيدة:** بعد الدفع نُفذت محاولة واحدة لـ`wrangler deploy`؛ ردت Cloudflare: “No access to the specified resource.” عند مورد أسرار Worker. لم يُنشر العامل ولم تُكرر المحاولة. تنطبق قاعدة توقف المصادقة/الصلاحية، لذلك لم يبدأ S أو T. لم يتوفر رابط Worker حي.

### استئناف R بعد حل صلاحية Cloudflare

أضيف Origin المعاينة صراحةً إلى `ALLOWED_ORIGINS` بجوار نطاق Pages الإنتاجي، مع إبقاء `observability.enabled = false`. فحوص الإعداد بعد التعديل: `typecheck:worker` و`test:worker` (4/4) و`worker:build` dry-run نجحت. Worker لم يكن موجودًا قبل النشر؛ كان نطاق `workers.dev` للحساب موجودًا بالفعل.

دُفع commit [`52f32bc`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/52f32bc) والوسم [`stage-8a-resumed`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-8a-resumed). نُفذت محاولة نشر واحدة بعد توفير الصلاحية ونجحت؛ رابط Worker هو `https://nexora-ai-bridge.jdkssjjxsi.workers.dev`، ومعرّف النسخة `7db4e553-5ef9-4c02-bba1-16fb8392cf70`. فحص `/health` الحي أعاد 200. لم تُضف أسرار Worker ثابتة لأن التصميم يولّد مفاتيح الجلسات عشوائيًا وقت التشغيل.


## المرحلة S — واجهة الجلسة وربط المتصفح المفتوح (`stage-8b`) — 2026-12-12

**الحالة:** اجتازت القبول المحلي؛ دُفع commit `d8ae29d` والوسم `stage-8b`، ونُشرت Pages مرة واحدة بنجاح. تعذّر إكمال التحقق الحي للمرحلة T بسبب CORS في إدارة الجلسات وحد إنشاء الجلسات؛ التفاصيل أدناه.

أضيفت إعدادات جسر MCP بالعربية والإنجليزية من Settings أو قائمة التصميم: إنشاء جلسة، عرض/نسخ رابط السر المخفي افتراضيًا، خيار Bearer للجلسة نفسها، حالة الاتصال والنشاط والمهلة، تجديد يدوي وتلقائي للسر عند انتهاء الصلاحية، وإلغاء فوري يمسح بيانات الجلسة من `sessionStorage`. يبقى رابط `/mcp/<secret>` الخيار الافتراضي؛ نقطة `/mcp/<session-id>` تقبل `Authorization: Bearer` كبديل للجلسة نفسها. يظهر التحذير الحرفي «عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام». سر الجلسة ومفتاح الإدارة لا يُحفظان في `localStorage`، ويظل كشف الرابط ورأس المصادقة مطويًا حتى اختيار المستخدم.

يرتبط العميل عبر `wss:` مع heartbeat وإعادة اتصال بتأخير تصاعدي؛ يمرر الطلبات الثمانية فقط إلى المحرك والعارض المحليين، ويجمع تنفيذ أوامر المستخدم وAI في الطابور الواحد. ينتظر استدعاء الالتقاط والمقارنة حتى اكتمال النتيجة، ويحدّث الرسم وشجرة المشهد وحالة النشاط. استيراد GLB من AI يقتصر على HTTPS بلا credentials أو Referer أو redirects، ويرفض المضيفات المحلية والخاصة، ثم يخضع لتحضير GLB وحدود المحرك والتخزين المحلي. أضيفت صفحات مساعدة `/ai/` و`/llms.txt` بقالب رابط عام بلا بيانات اعتماد حقيقية، وأضيفت سياسة `no-referrer` إلى صفحة التطبيق.

كشفت الاختبارات أن شرط إنشاء الجلسة كان يعتمد على وجود جلسة مسبقًا، فأُصلح بفصل جاهزية التصميم عن حالة الاتصال. كما كشف إدراج إجراء الجسر في القائمة تجاوزها العارض عند 1280×720؛ وُسّطت القائمة أفقيًا مع تحديد ارتفاع قابل للتمرير. أضيفت assertions للجسر إلى مصفوفة المقاسات واللغتين والثيمات الأربع: 7 مقاسات × لغتان × 4 ثيمات، مع فحص الظهور وعدم كشف مسار السر والحجم والاحتواء.

**القبول المحلي:** نجح `npm run typecheck`؛ Vitest ‏33/33؛ `npm run test:worker` ‏4/4؛ `npm run typecheck:worker`؛ اختبارات التحويل ‏5/5؛ `npm run worker:build` dry-run ‏916.53 KiB / ‏175.87 KiB gzip؛ و`npm run worker:smoke` بعميل MCP SDK حقيقي (الأدوات الثماني عبر رابط السر وBearer). نجح Playwright الكامل ‏75/75، بما فيه اختبار الجسر الاصطناعي ومصفوفة الاستجابة ذات 56 حالة، واختبار PWA ‏5/5. هذه محاكاة Chromium، وليست اختبارًا على هاتف Android فعلي. فُحصت صفحات المساعدة محليًا ضمن ملفات المصدر، والتحقق الحي منها على Pages محفوظ لمرحلة T بعد نشر نهاية S.

**الأمن والقرارات:** Observability في Worker ما زالت معطلة، وHTTPS/WebSocket الآمن فقط؛ لا تُسجل بيانات اعتماد أو محتوى أو مسارات MCP. يفحص اختبار الجسر الافتراضي إخفاء السر، و`sessionStorage`، و`no-referrer`، والتدوير والإلغاء والنسخ. لا تزال مراجعة سجلات التشغيل السحابية المباشرة غير منفذة؛ لم يُستخدم `wrangler tail`. القرارات ومراجع Cloudflare وOAuth المستقبلي مسجلة في `docs/DECISIONS.md`، والقيود الأمنية في `docs/SECURITY_NOTES.md`.

**رقم البناء والنشر:** سيعاد بناء الإنتاج بعد commit المرحلة لإثبات معرّف البناء النهائي. تُحفظ محاولة نشر Pages الوحيدة لـS إلى نهاية المرحلة؛ رابط Pages والتحقق من `/ai/` و`/llms.txt` سيضافان بعد النشر. Worker المنشور لا يعاد نشره.


## المرحلة T — إصلاح CORS والتحقق الحي من جسر MCP (`stage-8c`) — 2026-12-13

**الحالة:** أُصلح CORS ونُشر Worker مرة واحدة واجتازت الاختبارات المحلية. اختبار T الحي غير مكتمل: لم تصل المحاولة إلى نتيجة MCP قابلة للتأكيد، ولا يمكن الجزم إن كان طلبها قد أنشأ جلسة أو إن كانت قد أُلغيت.

**الخلل والإصلاح:** كان preflight لإدارة الجلسات ينجح بينما رد POST الفعلي لا يحمل `Access-Control-Allow-Origin`، فيمنع Chromium قراءة النتيجة. أضيفت طبقة CORS لكل ردود `/api/sessions` ومساراتها: الأصل المسموح يأخذ `Access-Control-Allow-Origin` مطابقًا و`Vary: Origin` على النجاح و4xx و429 و5xx؛ الأصل غير المسموح يأخذ 403 بلا ACAO ومع `Vary: Origin`. لم يتسع CORS لمسارات MCP أو WebSocket.

**التحقق المحلي:** نجح `npm run test:worker` ‏9/9، و`npm run typecheck:worker`، و`npm run typecheck`. شملت الاختبارات POST فعليًا بأصل مسموح ومرفوض وردود 201 و400 و401 و403 و404 و405 و413 و429 و500 و503. نجح اختبار Chromium حقيقي من Pages المحلية إلى `wrangler dev` ‏1/1، وأنشأ جلسة محلية وألغىها. أُعيد الاختبار بعد النشر ونجح أيضًا.

**نشر Worker وفحصه:** نُفذت محاولة نشر واحدة بعد نجاح Chromium المحلي؛ إصدار Worker هو `3b56b905-5af2-4fbd-b3fb-0a650abc5554` وحجمه 917.63 KiB (176.06 KiB gzip). بقي `observability.enabled = false`. بعد النشر أعاد `/health` ‏200؛ وأعاد طلب إدارة GET لأصل مسموح 404 مع ACAO و`Vary: Origin`، ولأصل غير مسموح 403 بلا ACAO ومع `Vary: Origin`. لم يُنشر Worker ثانيةً.

**محاولة T الحية:** Chromium لم يكمل التنقل إلى نطاق الإنتاج من بيئة الاختبار؛ أمكن تحميل واجهة التطبيق وأصولها على Origin المعاينة المسموح. انتهى تشغيل سيناريو T برسالة `FAIL Pages design and one session` قبل أي نتيجة قبول، ولم يطبع بيانات جلسة أو نتيجة إلغاء؛ لذلك لا يمكن تأكيد هل أُرسل POST إنشاء أو هل توجد جلسة تحتاج الإلغاء. التزمنا بعدم إنشاء جلسة حية إضافية. لم تُختبر أدوات MCP SDK الحية أو الأشكال والخامات أو `capture_views` أو `undo` أو `compare_to_reference` أو `import_glb` أو حالات الفشل على Worker المنشور.

لم يتغير كود Pages لذلك لم يُنشر Pages مرة أخرى. فحوص `/ai/` و`/llms.txt` السابقة تظل موثقة في نهاية S. لم يبدأ أي عمل على Tripo أو Meshy أو تسجيل Google أو Guest API أو تكامل آخر.


## المرحلة U — حالة المشهد السحابية (`stage-9a`) — 2026-12-15

**الحالة:** اجتازت القبول المحلي، ولم يُختبر Chromium على الإنتاج. يضم Worker الآن Durable Object `ProjectState` كمرجع المشهد: محرك أوامر deterministic، snapshots وسجل revisions في SQLite، تحميل/بث أحدث لقطة، والتخزين المحلي في IndexedDB للعمل دون اتصال. مُيّز Project ID الدائم عن توكن الوصول والسر المؤقت لـMCP؛ يخزن الخادم التجزئات فقط. أضيف حذف النسخة السحابية، انتهاء بعد 30 يوم خمول، إعادة أساس أوامر offline مع تخطي/إبلاغ الأهداف المحذوفة، ومؤشر الحفظ والوقت والrevision. حدود المشروع: 100 كائن، 262,144 بايت، 200 revision محفوظة، و120 طلبًا/دقيقة لكل مشروع؛ حد MCP المستقل 60 طلبًا/دقيقة.

تُنقل الأدوات المعتمدة على العارض إلى طابور Durable Object؛ ينتظر نداء MCP حتى 25 ثانية ثم يعيد job ID وتتيحه `get_job`. تحفظ الوظائف وتُعاد بالمعرّف نفسه بعد إعادة اتصال العارض، مع تنظيف بعد 7 أيام ورسالة انتظار عربية/إنجليزية عند غياب العارض.

**قياس CPU وقرار Free:** في قياس Workerd المحلي الموثق في `docs/DECISIONS.md`، على مشهد 50 كرة (48,000 مثلث) و30 تشغيلًا لكل حجم دفعة، كان p95/الأقصى (ms): دفعة 1 ‏2/4؛ 10 ‏1/2؛ 25 ‏2/2؛ 50 ‏1/1؛ 100 ‏2/2. النتائج المحلية أقل من حد Free المنشور 10ms؛ لذلك لا تتطلب هذه المرحلة الانتقال إلى Paid، مع بقاء القياس محليًا لا سحابيًا.

**التحقق المحلي:** `npm run typecheck`؛ Vitest ‏47/47؛ `npm run test:worker` ‏18/18؛ `typecheck:worker`؛ التحويل ‏5/5؛ MCP SDK smoke المحلي ‏9 أدوات على مساري المصادقة؛ Worker dry-run ‏972.93 KiB (186.68 KiB gzip)؛ Playwright ‏75/75 على 7 مقاسات × لغتين × 4 ثيمات مع اختبارات المحرر؛ PWA ‏5/5؛ واختبار Cloud E2E المحلي عبر `wrangler dev` ‏1/1، يغلق الصفحة وينفذ MCP ثم يعيد فتح التصميم ويتحقق من الكائن والrevision. اكتُشف انتظار غير حتمي في اختبار إعادة إرسال المهمة بعد انقطاع WebSocket، واستُبدل بانتظار شرطي؛ أعيدت المجموعة بنجاح.

**البناء والالتزام والنشر:** بعد commit سيعاد بناء الإنتاج للتحقق من build ID، ثم يسجل commit والوسم والدفع. تُنفذ محاولة نشر واحدة لكل مورد تغيّر في U بعد الدفع؛ لا يستخدم Chromium الحي على الإنتاج. تُضاف النتيجة والرابط بعد محاولة النشر.


### نتيجة الالتزام والبناء والنشر لـU — 2026-12-15

دُفع commit [`91f7a42`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/91f7a42) والوسم [`stage-9a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-9a) إلى `origin/main`. أعيد بناء الإنتاج بعد الالتزام، وأُثبت معرّف البناء `91f7a42` داخل `dist`. نجحت محاولة Worker الوحيدة: الإصدار `ee7b46d4-9af1-48b0-aa12-892bb05634a7` على https://nexora-ai-bridge.jdkssjjxsi.workers.dev، بحزمة 972.93 KiB (186.68 KiB gzip). نجحت محاولة Pages preview الوحيدة على https://22f0fade.mcp-nexora-ai-model3d.pages.dev، alias https://preview.mcp-nexora-ai-model3d.pages.dev؛ أعادت الروابط الثلاثة للـWorker health والـpreview والـalias HTTP 200. لم يُجر اختبار MCP أو Chromium حي على الإنتاج؛ التحقق الوظيفي الكامل بقي محليًا ضد `wrangler dev`.


## المرحلة V — تحليل المرجع والمعايرة (`stage-9b`) — 2026-12-15

**الحالة:** اجتازت القبول المحلي. أضيف دعم حتى أربع صور مرجعية محلية بأدوار front/back/left/right/top/three_quarter، مع تخزين الصور في IndexedDB v5 وهجرة مرجع v4 القديم إلى front، وحفظ metadata داخل مستند المشهد. أضيفت أداتا MCP `analyze_reference` و`set_reference_frame`؛ الأولى تعيد القناع والحدود بالبكسل وبالنسب، المركز والنقاط القصوى، نسبة الأبعاد، عروض القطاعات الأفقية والرأسية، محيطًا مبسطًا لا يتجاوز 64 نقطة بإحداثيات معيارية وy للأعلى، ولوحة ألوان حتمية حتى خمسة ألوان، وملخصًا وصورة شبكة مرقمة كل 10% اختياريًا. المعايرة تربط الصورة بوحدات المشهد وتضع الأرض عند y=0 وتتمركز؛ وتعيد تحذيرًا عند اختلاف مقياس الإطارات فوق tolerance قابل للضبط.

تدعم `capture_views` خياري `overlay_reference` و`grid`، ويعرض العارض الصور كطبقات شفافة. أصلح تخطيط لوحة المرجع بحيث تحتفظ مساحة العارض بحد أدنى 200px ولا تُقص قائمة الإجراءات.

**التحقق المحلي:** نجح `npm run typecheck` و`npm run typecheck:worker`، واختبارات الوحدة 53/53 (بما فيها 4 اختبارات لصور دائرة ومستطيل ومزهرية مولدة)، واختبارات Worker ‏18/18، و`worker:smoke` مع 11 أداة عبر مساري رابط السر وBearer على `wrangler dev`، وPlaywright الكامل 76/76، وPWA ‏5/5. شملت مصفوفة الاستجابة 56 تركيبة من 7 مقاسات × لغتين × 4 ثيمات. الاختبار المحدد `capture_views exports PNG and JPEG offscreen without moving the user camera; reference images persist and delete locally` اجتاز 1/1، ويتضمن فتح قائمة الإجراءات بالنقر الفعلي بعد إعادة التحميل، وليس استدعاء DOM مباشرًا.

**البناء والالتزام والنشر:** سيعاد بناء الإنتاج بعد الالتزام للتحقق من معرّف البناء، ثم يُدفع commit والوسم [`stage-9b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-9b). تحفظ محاولة نشر واحدة لكل من Worker وPages إلى ما بعد الدفع. لا يُجرى Chromium أو MCP حيًا على الإنتاج؛ التحقق الوظيفي يستخدم `wrangler dev` محليًا.


### نتيجة الالتزام والبناء والنشر لـV — 2026-12-15

دُفع commit [`6087014`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/6087014) والوسم [`stage-9b`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-9b) إلى `origin/main`. نجح `npm run build` بعد الالتزام، وظهر build ID `6087014` في حزمة التطبيق و`dist/sw.js`. نجحت محاولة Worker الوحيدة بالإصدار `f7d9e955-98fc-436f-88c2-98e23e1b17d0` على https://nexora-ai-bridge.jdkssjjxsi.workers.dev، ونجحت محاولة Pages الوحيدة على https://e382030d.mcp-nexora-ai-model3d.pages.dev مع alias https://preview.mcp-nexora-ai-model3d.pages.dev. أعادت health وPages والـalias HTTP 200، وتأكد معرّف البناء داخل حزمة Pages المنشورة. لم يُختبر Chromium أو MCP على الإنتاج؛ الاختبارات الوظيفية اقتصرت على البيئة المحلية.


## المرحلة W — تكوين Web وملء السطح (`stage-9c`) — 2026-12-15

**الحالة:** اجتازت القبول المحلي. أضيفت رسوم Web للعقد والروابط والمرآة، وأوامر Zod ذرية `web_create` و`web_edit` مع add/move/remove/connect/disconnect/radius/mirror، وتراجع/إعادة. يرسم العارض العقد والروابط بكلفة منخفضة ويدعم تحديد العقدة باللمس مع حفظ هوية الرسم عند تكرار معرّف العقدة. أضيف `fill_web` بثلاثة أنماط `skin` و`revolve` و`visual_hull` إلى MCP والجسر؛ الحساب يعمل في Web Worker محلي مع تقدم، ويولد GLB محكمًا ومبسطًا ضمن ميزانية المستوى، ويخزن الأصل محليًا ويربطه بـ`source_web_id` ومعلمات إعادة الملء. أضيف مورد `nexora://playbooks/model-from-image` وخطة رقمية أولًا بحد افتراضي 8 تكرارات.

**الحدود والتحقق الهندسي:** Weak ‏32 دقة و34³ voxels؛ Medium ‏48 و50³؛ Strong ‏64 و66³. يفرض المحرك كذلك سقف عقد وحواف وسقف مثلثات المستوى، ويرفض الشبكة غير المحكمة أو الناتج الذي يتجاوز الميزانية. الصور المرجعية تُقرأ من التخزين المحلي وتُصغّر إلى ضلع أقصى 512px قبل إرسال pixels إلى العامل المحلي؛ لم تُضف خامات من الصورة أو عظام أو مزود 3D خارجي.

**التحقق المحلي:** نجحت اختبارات الوحدة 60/60، واختبارات Worker ‏18/18، وPlaywright الكامل 78/78، بما فيها 56 تركيبة من 7 مقاسات × لغتين × 4 ثيمات، واختبار اختيار عقدة Web باللمس واختبار المزهرية؛ نجحت PWA ‏5/5 بعد تحديث توقع عدد بطاقات التوثيق من 13 إلى 15. نجح `typecheck` و`typecheck:worker` و`worker:smoke` (12 أداة على رابط السر وBearer وفحص مورد Playbook) و`worker:build` dry-run (1004.36 KiB / 192.48 KiB gzip) وبناء الإنتاج. في اختبار المزهرية المولدة برمجيًا، IoU ‏0.9510558؛ عند CPU throttling ‏4× سجّل Worker ‏80ms، ووقت الطلب الكلي ‏436ms، بدقة شبكة 96 و2304 مثلثات ضمن حد 50,000. هذه قياسات محاكاة Chromium وليست اختبار هاتف فعلي أو زمن CPU سحابي.

**المساحة ومعرّف البناء قبل الالتزام:** كان `dist` يعرض build ID ‏`4aeb1b6` قبل الالتزام؛ سيعاد البناء بعد commit للتحقق من معرّف المرحلة. المساحة المتاحة 24GB (67% استخدام) و1,133,010 inode متاحة (40% استخدام). استُبعد ملفا pnpm غير المتتبعين لأن المستودع يستخدم npm و`package-lock.json` القائم، ولم يكونا مطلوبين لـW.

**الالتزام والوسم والنشر:** commit ووسم `stage-9c` والدفع وإعادة البناء بعد الالتزام ومحاولة نشر واحدة لكل من Worker وPages ما زالت خطوات الإنهاء؛ ستضاف نتائجها وروابطها بعد تنفيذها. لم يُختبر Chromium أو MCP على الإنتاج.


**إعادة القبول النهائية بعد تقوية Zod:** نجحت الوحدة 60/60 وWorker 18/18 وPlaywright 78/78 وPWA 5/5، مع مرور حالة اسم Web فارغ دون تغيير المشهد. قياس المزهرية في التشغيل الأخير: IoU ‏0.9510558؛ تحت throttling ‏4× سجّل Worker ‏98ms والطلب الكلي ‏670ms، بدقة 96 و2304 مثلثات. هذه القراءة الأخيرة تستبدل عينة الأداء الأسبق.


### نتيجة الالتزام والبناء والنشر لـW — 2026-12-15

دُفع commit [`712f92a`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/commit/712f92a) والوسم [`stage-9c`](https://github.com/aelm6068-source/mcp-nexora-ai-model3d/tree/stage-9c) إلى `origin/main`. أعيد بناء الإنتاج بعد الالتزام، وظهر build ID `712f92a` في `dist/sw.js` وحزمة التطبيق. نجح Worker deployment مرة واحدة، version ID `0f43e7cd-1e45-40f8-b0a2-84f6dbb012aa`، على https://nexora-ai-bridge.jdkssjjxsi.workers.dev؛ حجم الرفع 1004.37 KiB (192.49 KiB gzip). نجحت محاولة Pages الوحيدة على https://d52aa495.mcp-nexora-ai-model3d.pages.dev. أعاد Pages HTTP 200 وأعاد Worker `/health` HTTP 200. لم يُختبر MCP أو Chromium على الإنتاج، ولم يُجر اختبار هاتف فعلي أو قياس CPU سحابي؛ توقف الطابور هنا بعد W.
