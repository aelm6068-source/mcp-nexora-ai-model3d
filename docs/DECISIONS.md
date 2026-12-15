# سجل القرارات التقنية

## المرحلة N — ملء الشاشة وتخطيط الهاتف (`stage-7a`)

- **وضع التطبيق المثبّت:** اخترنا `display: "fullscreen"` مع `display_override` بالترتيب `fullscreen`, `standalone`, `minimal-ui` و`orientation: "any"`. البديل الأبسط كان الإبقاء على `standalone`، لكنه لا يحقق طلب التشغيل fullscreen. يحدد W3C سلسلة الرجوع من fullscreen إلى standalone ثم minimal-ui ثم browser. هذا إعداد للتطبيق المثبّت وليس بديلًا عن Fullscreen API.
- **زر ملء الشاشة داخل المتصفح:** استخدمنا Fullscreen API الأصلية فقط، مع فحص `document.fullscreenEnabled` ووجود `requestFullscreen()`، ورسائل فشل/عدم دعم. لم نضف مكتبة أو shim، لأن استخدام واجهة المتصفح الأصلية أقل تكلفة وأخف وأوضح؛ وتظل العملية نتيجة تفاعل المستخدم.
- **مناطق الشاشة الآمنة:** احتفظنا بـ`viewport-fit=cover` الموجود في `index.html`، وباستخدام قيم `safe-area-inset-*` الأربع الموجودة في غلاف التطبيق، وأضفنا الاحتياطات اللازمة للقائمة المنبثقة في الاتجاهين بدل اعتماد قيم ثابتة أو مكتبة تخطيط.
- **تخطيط الموبايل:** أبقينا DOM وCSS الحاليين، وأضفنا نقاط توقف وقواعد للـtoolbar والقائمة والدرج بدل إضافة framework أو مكتبة. شريط الأدوات الأساسي محدود بأربع أدوات، والقائمة المنبثقة تجمع الإجراءات الثانوية. عداد المثلثات واحد داخل رأس التصميم ويستخدم حدود الجودة الموجودة لتلوينه عند 70% و90% من الميزانية.
- **طبقة قائمة الإجراءات:** كشف اختبار النقر أن الـcanvas كان يغطي عناصر القائمة غير المنسّقة. أُبقيت القائمة داخل viewport مع `position:absolute` و`z-index:4` (فوق طبقة الـcanvas)، وأضيف إزاحة مناسبة للأفقي والعمودي مع حد أقصى للارتفاع وتمرير داخلي. هذا أبسط وأخف من نقل العناصر إلى portal أو إدخال Popover API/JavaScript، ويعتمد قاعدة ترتيب الطبقات الموثقة في [W3C CSS 2.2، القسم 9.9.1](https://www.w3.org/TR/CSS22/visuren.html#z-index).
- **المراجع الرسمية:** [W3C Web App Manifest](https://www.w3.org/TR/appmanifest/)، [W3C CSS 2.2، z-index](https://www.w3.org/TR/CSS22/visuren.html#z-index)، [MDN Fullscreen API](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API)، [MDN CSS `env()`](https://developer.mozilla.org/en-US/docs/Web/CSS/env)، [MDN viewport meta](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport)، [Playwright emulation](https://playwright.dev/docs/emulation).

- **الأفقي القصير:** كشف اختبار `800×360` و`640×360` قاعدة CSS متأخرة تفرض toolbar أفقيًا؛ أزلنا override بدل إضافة قاعدة أعلى specificity أو JavaScript، لتبقى أدوات اللمس الأربع وزر القائمة رأسيًا بأقل تعقيد وأفضل مساحة عرض.
- **القائمة والدرج:** حُصرت القائمة الثانوية داخل viewport مع تمرير داخلي وإزاحات آمنة RTL/LTR؛ اختير `position:absolute` وCSS الحالي بدل portal أو مكتبة. درج المشهد والخصائص له حالات مطوي/نصف/كامل، وتحافظ حالة النصف على مساحة 3D المرئية. المصفوفة تختبر الاحتواء ونسب مساحة العرض.
- **الصورة المرجعية والعداد:** تبقى لوحة المرجع مخفية افتراضيًا ولا تُفتح إلا من قائمة الإجراءات أو عند استعادة مرجع محفوظ؛ أزيلت العدادات المكررة وأُبقي عداد مثلثات واحد في رأس التصميم، مع تلوين متدرج عند 70% و90% من حدود المستوى.
- **التحقق:** لا مكتبات جديدة. أُعيد تشغيل Playwright الكامل على سبعة مقاسات، ولغتين، وأربعة ثيمات، وأضيف اختبار دخول/خروج Fullscreen API واختبار عدم الدعم. المراجع الرسمية أعلاه تشمل [W3C CSS Logical Properties](https://www.w3.org/TR/css-logical-1/#inset-properties)، [W3C CSS 2.2، التموضع المطلق](https://www.w3.org/TR/CSS22/visudet.html#abs-non-replaced-height)، [Playwright رفع الملفات والتمرير](https://playwright.dev/docs/input#upload-files)، و[Playwright Touchscreen](https://playwright.dev/docs/api/class-touchscreen#touchscreen-tap).


## المرحلة O — التصدير (`stage-7b`)

- **التصدير المحلي أولًا:** صيغ GLB وglTF وOBJ/MTL وSTL وPLY تُنتج في المتصفح بلا رفع ملفات أو خدمة إضافية. حُمّلت مصدّرات Three.js عند الطلب (`import()`)، لتقليل كلفة التحميل الأولي على الأجهزة الضعيفة. لم نضف USDZ أو اعتمادًا آخر؛ لم يتوفر ضمن مسار الإصدارات المستخدم مصدّر Three.js مناسب ومستقر يبرر زيادة الحزم.
- **OBJ مع MTL:** وثائق `OBJExporter` لا تعد بتوليد ملف MTL مستقل، لذلك أُنشئ MTL محليًا من خصائص الخامة، وأُدرج `mtllib` و`usemtl` المطابقان. عُقّمت أسماء الخامات وجُعلت فريدة؛ عند إيقاف الخامات يخرج OBJ وحده دون مراجع MTL. البديل كان مكتبة تصدير إضافية، وهو أثقل وأغلى دون حاجة.
- **خيارات النسخة المصدّرة:** طُبقت الوحدة ومحور Z-up على مجموعة تصدير مستنسخة بدل تعديل المشهد الحي. هذا يحمي حالة المحرر ويجنب إعادة الرسم أو عمليات تحويل عكسية على أجهزة محدودة. تظل قيمة Y-up والوحدة مترًا هي الافتراضية.
- **تحويل FBX:** اختير Blender بدل Assimp لأن واجهة Blender الرسمية تدعم تصدير FBX مباشرة وتتيح إعداد المحاور والمقياس والخامات؛ وهو مشروع مجاني مفتوح المصدر ومتوافر كأداة مستقلة. الخدمة تشغله دون واجهة مع سكربت ثابت و`spawn` دون shell، وبيئة محدودة، وحاوية غير جذرية للقراءة فقط بحدود موارد. لم تُضف خدمة استضافة أو مزوّد مدفوع.
- **حدود الخدمة والخصوصية:** يظل حد GLB ثابتًا 25 MiB، ويكون التزامن محدودًا (افتراضيًا مهمتان، وواحدة في Compose)، وروابط التنزيل صالحة 30 دقيقة؛ تنظف الملفات المؤقتة بعد انتهاء المدة ولا تسجل محتوى الملفات. يُرفض أي URI خارجي في GLB بدل جلبه من الشبكة، للحد من SSRF وتسريب الملفات. لا تُغيّر واجهة API حدود الحجم أو مدة التنزيل عبر متغيرات غير مستخدمة.
- **الوصول من المتصفح:** يسمح CORS بالأصول المضبوطة فقط. مفتاح API اختياري؛ تحفظ الواجهة قيمته محليًا على الجهاز وترسله في ترويسة Authorization عند الرفع والاستعلام والتنزيل، ولا تضعه في URL. عند تركه فارغًا لا ترسل ترويسة مصادقة. بديل تقديم الخدمة دون مفتاح أبسط، لكنه لا يحقق خيار المصادقة لمن يريد تفعيله؛ لا يتطلب المفتاح إذا كانت الخدمة عامة بلا مصادقة.
- **الحاوية والتوثيق:** اختير Docker Compose لتشغيل محمول ومنخفض التكلفة مع قيود CPU/ذاكرة/PID وملفات مؤقتة محدودة، دون نشرها نيابة عن المستخدم. أزيلت متغيرات Compose التي لا يقرأها الخادم؛ ثُبت الحجم ومدة الانتهاء في التطبيق لتجنب إعدادات زائفة. Docker غير متاح في بيئة التحقق، لذا لم يُختبر بناء الصورة فعليًا.
- **المراجع الرسمية:** [Three.js GLTFExporter](https://threejs.org/docs/pages/GLTFExporter.html)، [OBJExporter](https://threejs.org/docs/pages/OBJExporter.html)، [STLExporter](https://threejs.org/docs/pages/STLExporter.html)، [PLYExporter](https://threejs.org/docs/pages/PLYExporter.html)، [Blender FBX export API](https://docs.blender.org/api/current/bpy.ops.export_scene.html)، [Blender command line](https://docs.blender.org/manual/en/latest/advanced/command_line/arguments.html)، [Docker Compose container spec](https://docs.docker.com/reference/compose-file/services/#container)، [Node.js child_process](https://nodejs.org/api/child_process.html)، [MDN CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)، و[Khronos glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html).

## المرحلة P — قياس تطابق الصورة المرجعية (`stage-7c`)

- **الرسم ومعالجة الصورة:** أُعيد استخدام WebGL renderer الموجود وهدف رسم صغير مؤقت بدل إنشاء سياق WebGL إضافي أو إضافة مكتبة. سيستخدم الهدف RGBA وعمقًا لإخفاء الأسطح المحجوبة، بلا stencil أو mipmaps أو MSAA؛ وتُقرأ البكسلات بـ`readRenderTargetPixelsAsync` مع قلب صفوف GPU لتطابق ترتيب ImageData من أعلى اليسار. اختيرت دقة تحليل محدودة قدرها 256×256 لتقليل كلفة الرسم والذاكرة على الهواتف.
- **الكاميرا والتطبيع:** تُستخدم كاميرا Orthographic للحد من تأثير المنظور، ثم تُقصّ حدود silhouette وتُوسّط وتُطبع الأقنعة على إطار مشترك مع الحفاظ على نسبة الأبعاد؛ المنظور لا يغيّر الحجم في الإسقاط المتعامد وفق Three.js.
- **استخراج القناع والمقياس:** تستعمل الصور ذات الشفافية قناة alpha؛ وإلا يُقدّر لون الخلفية من الحواف، ويُفصل المتصل بالخلفية ضمن عتبة RGB قابلة للتعديل. تُعرض درجة IoU كدرجة التشابه من 0 إلى 1، وتظل نسبة الأبعاد معلومة منفصلة؛ لا تُقاس الألوان أو التفاصيل الداخلية. الفرق أحمر للجزء الموجود في المرجع والغائب من المجسم، وأزرق للجزء الزائد في المجسم.
- **المراجع الرسمية:** [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) يعرّف إدارة render target ويوصي بقراءة البكسلات غير المتزامنة عند الإمكان؛ [Three.js WebGLRenderTarget](https://threejs.org/docs/pages/WebGLRenderTarget.html) و[RenderTarget options](https://threejs.org/docs/pages/RenderTarget.html) يشرحان إعدادات الهدف والعمق والتخلص من الموارد؛ [Three.js OrthographicCamera](https://threejs.org/docs/pages/OrthographicCamera.html) يوضح ثبات الحجم مع المسافة وضرورة تحديث مصفوفة الإسقاط؛ [MDN ImageData](https://developer.mozilla.org/en-US/docs/Web/API/ImageData) يحدد ترتيب RGBA والصفوف من أعلى اليسار؛ و[MDN Canvas getImageData](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData) يوثق قراءة ورسم بيانات البكسل.


- **حدود القياس:** الدرجة هي IoU لقناع silhouette بعد قص حدود كل شكل وتوسيطه وملاءمته على إطار 256×256؛ لذلك لا تقيس الحجم الفيزيائي أو موضع المجسم المطلق أو المنظور. نسبة الأبعاد والتشابه بينها معلومات منفصلة وليسا جزءًا من IoU. لا تدخل الألوان والخامات والأنسجة والتفاصيل الداخلية والإضاءة والظلال في القياس.
- **استخراج الخلفية:** عند غياب الشفافية، يقدّر لون الحافة الوسيط ثم يزيل فقط البكسلات القريبة المتصلة بحواف الصورة، بحد RGB موحد قابل للضبط (0–128). قد تبقى الظلال أو الخلفيات المتدرجة، وقد يُزال جزء من مجسم يشبه لون الخلفية؛ وهذا قيد متوقع لا يدّعي عزلًا دلاليًا.
- **التغطية والدقة:** يُعامل سطح المجسم المرئي كقناع opaque بغض النظر عن شفافية خامته أو قنواتها الداخلية. البحث الاختياري يقارن اتجاهات front/back/left/right/top/three_quarter القياسية فقط؛ قد لا تطابق زاوية المرجع الفعلية. دقة 256 والملاءمة المستقلة تجعلان الأداة مؤشر شكل سريعًا لا فحصًا هندسيًا تفصيليًا.
- **الأداء والخصوصية:** لم نضف مكتبات أو خدمة خارجية؛ أُعيد استخدام WebGLRenderer الحالي وهدف 256×256 مؤقت، وتعمل المعالجة على صورة مصغرة فقط عند طلب المقارنة. خُفّض تجاوز شريط الشفافية الافتراضي بمسح الهامش وتثبيت box sizing بدل قصّ التحكم أو إدخال مكوّن واجهة.


## المرحلة R — نتائج مراجعة المراجع الرسمية قبل التنفيذ

- **MCP وCloudflare:** اعتمدنا Streamable HTTP للموصلات البعيدة؛ وثائق Cloudflare الحالية توضح أن `createMcpHandler` stateless ولا يحتاج Durable Object ما لم توجد حالة طويلة العمر، لذا سيستخدم هذا المشروع Durable Object مخصصًا لحالة الجلسة وقناة المتصفح، لا لتشغيل محرك ثانٍ. وثائق [Cloudflare Remote MCP](https://developers.cloudflare.com/agents/model-context-protocol/guides/remote-mcp-server/) و[transport](https://developers.cloudflare.com/agents/model-context-protocol/protocol/transport/) هي المرجع.
- **WebSocket hibernation:** توصي Cloudflare بـHibernation API لخوادم Durable Objects، مع إعادة بناء الحالة من WebSocket attachments بعد الاستيقاظ. المصدر: [Cloudflare WebSocket Hibernation example](https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/).
- **SDK الرسمي المثبّت:** استخدمنا حزمة `@modelcontextprotocol/sdk` بإصدار دقيق، عبر Web Standard Streamable HTTP transport لأنه مناسب لبيئات Workers. مستودع SDK يبيّن أن v1.x خط صيانة مطابق لمواصفة MCP 2025-11-25 ومدعوم بتحديثات أمان لمدة لا تقل عن ستة أشهر بعد إطلاق v2 في 2026-07-27؛ وثائق v1.x: [README الرسمي](https://github.com/modelcontextprotocol/typescript-sdk/blob/v1.x/README.md) و[مصدر Streamable HTTP](https://raw.githubusercontent.com/modelcontextprotocol/typescript-sdk/v1.x/src/server/streamableHttp.ts). وثائق Cloudflare لـ[v2](https://developers.cloudflare.com/agents/model-context-protocol/guides/migrate-to-mcp-sdk-v2/) تعتبر v2 أحدث خط مستقر؛ اخترنا حزمة v1 للصيانة المدعومة والتوافق مع عميل المشروع، وسجلنا هذا القرار صراحةً.
- **مصادقة Claude:** تدعم وثائق Claude الرسمية OAuth و`static_headers` للموصلات المخصصة على Free وPro وMax وUltra وTeam وEnterprise، وكذلك عدم المصادقة؛ وتنص على عدم قبول الأسرار في URL. سنُبقي رابط المسار السري الخيار الافتراضي بطلب المالك، مع Bearer header بديل لنفس الجلسة، ونوضح أن السر في الرابط يعامل ككلمة مرور ولا يشارك ويُلغى بعد الاستخدام. المصدر: [Claude connector authentication](https://claude.com/docs/connectors/building/authentication).
- **مصادقة ChatGPT:** توثيق OpenAI الحالي يذكر موصلات MCP مخصصة مع OAuth أو بلا مصادقة أو وضع مختلط، بينما مقالة المساعدة تحدد توافر إنشاء اتصالات مخصصة في Business وEnterprise/Edu على الويب. لم نتحقق من إتاحة إدخال Bearer ثابت في الحساب المجاني، لذلك لا ندعي دعم ذلك للحسابات المجانية. المصدران: [OpenAI custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) و[ChatGPT custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).
- **SQLite وخطة Workers Free:** توثيق Cloudflare يقول إن Durable Objects متاحة على Free وإن SQLite هو backend الوحيد المتاح عليها. الجدول الحالي يذكر 100,000 طلب و13,000 GB-s يوميًا، و5 ملايين صف قراءة و100,000 صف كتابة يوميًا، و5 GB إجمالي تخزين SQLite على Free؛ ويدعم دليل WebSocket فكرة hibernation لتقليل مدة التشغيل. المصادر: [DO pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) و[DO limits](https://developers.cloudflare.com/durable-objects/platform/limits/). يذكر قسم FAQ في صفحة الحدود حدًا مختلفًا قدره 1 GB للكائن على Free بينما جدول الحدود يذكر 10 GB لكل كائن؛ هذا تعارض رسمي لم نحسمه، لكن النظام يخزن بيانات الجلسات الصغيرة فقط ولا يعتمد على الحد الأعلى.
- **اختبارات Workers:** توصي Cloudflare بـ`@cloudflare/vitest-plugin` للاختبار داخل `workerd`/Miniflare؛ تُستخدم اختبارات وحدات مع WebSocket وهمي، إضافةً إلى عميل MCP SDK حقيقي ضد `wrangler dev`. المصدر: [Cloudflare Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/).

- **اختيار بيئة اختبار Worker:** توصي وثائق Cloudflare بـ`@cloudflare/vitest-pool-workers`، لكن إصدارها الحالي `0.23.0` يعلن peer dependency `vitest ^4.1.0` بينما المشروع مثبت على `vitest 5.1.2`. لتجنب ترقية غير مطلوبة وتعطيل مصفوفة المشروع، ثُبت `miniflare@5.20261207.0` مباشرةً (نفس الإصدار الموجود لدى Wrangler) للاختبارات المحلية، مع WebSocket harness وهمي. المصدران: [Cloudflare Vitest integration](https://developers.cloudflare.com/workers/testing/vitest-integration/) وبيانات [`@cloudflare/vitest-pool-workers@0.23.0`](https://www.npmjs.com/package/@cloudflare/vitest-pool-workers).


## المرحلة R — تنفيذ جسر MCP والاختبارات

- **حدود المعمارية:** التطبيق المفتوح وحده يملك `CommandEngine` والعارض؛ Worker وDurable Object يوجهان الطلبات عبر WebSocket ولا ينشئان مشهدًا أو محركًا ثانيًا. الحالة التشغيلية للجلسة وهاش السر في DO `Session` باستخدام SQLite، مع سجل نشاط مختصر لا يحتفظ بمحتوى الطلب أو الاستجابة.
- **المصادقة:** رابط MCP بسر 128 بت هو الخيار الافتراضي، وBearer على `/mcp/<sessionId>` بديل لنفس الجلسة. لا يُخزّن السر الخام في DO أو سجل التوجيه؛ تُخزن تجزئة SHA-256. يتلقى الواجهة مفتاح الإدارة عبر استجابة إنشاء جلسة فقط؛ سيبقى حفظه في الجلسة المؤقتة للمتصفح. صدر تحذير حرفي «عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام». OAuth مع تسجيل Google مسجل كخطة لاحقة، وليس ضمن R/S/T الحالية.
- **الاختبارات:** أُثبت `@modelcontextprotocol/sdk@1.32.2` و`miniflare@5.20261207.0`. اختبر عميل SDK ضد `wrangler dev` استكشاف الأدوات عبر مسار السر وعبر Bearer. يشرح [دليل MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector) تشغيل واجهة Inspector، ويشرح [دليل عميل الويب](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/web) شاشة Servers وإدارة قائمة الخوادم. اختبارات الجسر المحلية لا تعادل نشرًا حيًا؛ محاولة النشر الوحيدة ستنفذ بعد دفع المرحلة.
- **مخرجات التحقق:** `npm run typecheck` و`npm run test:unit` (33) و`npm run test:worker` (4) و`npm run typecheck:worker` و`npm run worker:smoke` (8 أدوات، مساران) و`npm run worker:build` dry-run نجحت. حجم Worker المحاكى 916.53 KiB / 175.87 KiB gzip.


### نتيجة النشر للمرحلة R

بعد دفع commit `0174816` والوسم `stage-8a` والتحقق من البناء، نُفذت محاولة نشر واحدة عبر Wrangler. رفضت Cloudflare طلب مورد أسرار Worker برسالة `No access to the specified resource.`؛ لم ينتج Worker منشور أو رابط حي، ولم تُكرر المحاولة. يظل جسر MCP مقبولًا محليًا فقط. طُبقت قاعدة التوقف عند تعذر صلاحية النشر، ولم تبدأ مرحلتا S أو T.

### استئناف R بعد حل صلاحية Cloudflare

سُجل الرفض السابق كتاريخ للمحاولة قبل تحديث الصلاحية. بعد التحقق من وجود نطاق `workers.dev` للحساب وإضافة Origin المعاينة إلى قائمة السماح، نُفذت محاولة نشر واحدة جديدة ونجحت. Worker الحالي على `https://nexora-ai-bridge.jdkssjjxsi.workers.dev`. لم نضف سرًا ثابتًا عبر `wrangler secret put`؛ كل أسرار الجلسات تُنشأ وقت التشغيل عشوائيًا وتُخزن مجزأة. تظل مراحل S وT ضمن الطابور المصرح به.

### مراجع Cloudflare التشغيلية

- [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/): النطاق الفرعي يُدار من Workers & Pages في لوحة Cloudflare، ويأخذ Worker عنوان `<name>.<account-subdomain>.workers.dev`. أكد API أن نطاق الحساب موجود مسبقًا. توضح الصفحة أيضًا أن Browser Integrity Check قد يرفض بعض User-Agent الافتراضية للأدوات الآلية على `workers.dev`؛ لذلك يرسل اختبار MCP الحي User-Agent وصفيًا.
- [Workers roles and permissions](https://developers.cloudflare.com/workers/authorization/workers/): نشر Worker موجود يتطلب Editor؛ إنشاء Worker جديد يتطلب Workers Admin على مستوى المنتج. كان Worker غير موجود قبل المحاولة الناجحة.
- [Cloudflare Workers observability](https://developers.cloudflare.com/workers/observability/): إعدادات logs وtraces والقياسات جزء من observability؛ بقي `observability.enabled = false` في إعداد Wrangler.


## المرحلة S — واجهة العميل وربط التطبيق المفتوح

- **السر وطول عمر الجلسة:** يظل رابط MCP بسر الجلسة الخيار الافتراضي بناءً على طلب المالك، بينما `/mcp/<session-id>` مع `Authorization: Bearer <secret>` طريقة بديلة للجلسة ذاتها. مفاتيح الجلسة والإدارة تبقى في `sessionStorage` للتبويب الحالي فقط، ولا تُكتب في `localStorage`؛ رابط MCP ورأس Bearer مخفيان حتى يكشفهما المستخدم. التجديد التلقائي يعمل عند انتهاء مهلة الجلسة في Worker ويستبدل السر، ثم يحدّث اعتماد WebSocket ويعيد الاتصال. الإلغاء يطلب الحذف من Worker ويمسح الحالة والمخزن المؤقت محليًا. التحذير الظاهر: «عامله زي كلمة مرور، متشاركوش، ألغِه بعد الاستخدام».
- **مصدر الحقيقة وترتيب الأوامر:** لا ينشئ Worker محركًا أو مشهدًا. التطبيق المفتوح وحده ينفذ عبر `CommandEngine` والعارض؛ يستخدم المستخدم والذكاء الاصطناعي `enqueueEditorCommand` والطابور نفسه لتسلسل التغييرات. تبقى عمليات التقاط الزوايا ومقارنة المرجع معلّقة حتى يعيد العارض النتيجة، وتُحدّث الشجرة والعداد وسجل النشاط بعد نجاح الأوامر.
- **استيراد GLB عن بُعد:** يسمح فقط بـHTTPS، دون credentials أو Referer، ويرفض التحويلات؛ تُرفض loopback وعناوين الشبكات الخاصة والمضيفات المحلية، ويجري التحضير والتحقق من ميزانية المستوى قبل اعتماد الاستيراد محليًا.
- **قنوات المساعدة:** `/ai/` شرح ثنائي اللغة و`/llms.txt` إرشاد نصي، وكلاهما يستخدم شكل عنوان عام `https://<worker-host>/mcp/<session-secret>` بلا جلسة فعلية. `index.html` يضبط `Referrer-Policy: no-referrer`.
- **إصلاحا القبول:** فصلنا `hasReadyAiBridgeDesign()` عن `canConnectAiBridge()` بعد أن أظهر Playwright أن استخدام شرط الاتصال عند إنشاء الجلسة يمنعها دائمًا قبل وجود session. ولأن قائمة إجراءات التصميم أضيف إليها عنصر جسر جديد، أضيفت قاعدة landscape للشاشات بعرض 1024px فما فوق لتوسيط القائمة رأسيًا وحصر ارتفاعها داخل العارض مع التمرير؛ اختبارات الـ1280×720 تثبت الحدود.
- **OAuth المخطط:** OAuth مع تسجيل الدخول بجوجل هو المسار المخطط له لاحقًا، وليس جزءًا من R/S/T الحالية؛ لا نطلب Google Sign-In ولا نسجل حسابات في هذا التنفيذ.
- **التحقق:** Playwright ‏75/75 يغطي 56 تركيبًا (7 مقاسات × لغتين × أربعة ثيمات) واختبار الجسر، وPWA ‏5/5. التفاصيل والأحجام في `docs/PROGRESS.md`؛ قيود الأسرار والتسجيل في `docs/SECURITY_NOTES.md`.


## المرحلة T — قرار نطاق CORS والتحقق الحي — 2026-12-13

- **الخلل:** نجح preflight لإدارة الجلسة بينما خلا رد POST الفعلي من `Access-Control-Allow-Origin`، فحجب Chromium الرد عن التطبيق. أصلح `workers/bridge/src/worker.ts` ذلك بتغليف ردود `/api/sessions` ومساراتها، بما يشمل الردود المبكرة والاستثناءات.
- **قرار النطاق:** يضيف الرد `Vary: Origin` دائمًا على مسارات إدارة الجلسة، ويضيف `Access-Control-Allow-Origin` فقط إذا طابق Origin قائمة السماح. يستمر الأصل غير المسموح في تلقي 403 بلا ACAO. لا يُضاف CORS إلى مسارات MCP أو WebSocket؛ تبقى هذه القنوات خارج الإصلاح.
- **الاختبارات المحلية:** شملت POST فعلية بأصل مسموح ومرفوض ونجاح 201، وردود 4xx و429 و5xx، والتحقق من الترويسات؛ نجح Worker tests ‏9/9 وtypecheck الخاص بـWorker والمشروع. نجح Chromium المحلي من Pages إلى `wrangler dev` في إنشاء جلسة محلية وإلغائها قبل النشر، وأعيد بعد النشر بنجاح.
- **النشر والتحقق المباشر المحدود:** نُشر Worker مرة واحدة بعد الاختبار المحلي، بالإصدار `3b56b905-5af2-4fbd-b3fb-0a650abc5554`، مع بقاء `observability.enabled = false`. `/health` أعاد 200، وGET لإدارة جلسة مجهولة من Origin مسموح أعاد 404 مع ACAO وVary؛ Origin غير المسموح أعاد 403 بلا ACAO ومع Vary.
- **حالة T:** تعذر تنقل Chromium إلى Pages الإنتاجية، ثم فشل تشغيل سيناريو T على preview برسالة عامة عند مرحلة التصميم/الجلسة. لا توجد نتيجة MCP أو بيانات جلسة أو سجل يؤكد الإلغاء؛ لا نستنتج أن POST لم يصل أو أن جلسة لم تُنشأ. لذلك T الوظيفية الحية غير مكتملة، ولا تُرسل محاولة إنشاء أخرى. لم تُنشر Pages لعدم تغير كودها.
- **ما لا تثبته هذه النتائج:** لم يُشغّل MCP SDK ضد جلسة حية، ولم تُختبر أدوات الأشكال والخامات و`capture_views` و`undo` و`compare_to_reference` و`import_glb` أو حالات الفشل على Worker المنشور. نجحت فحوص `/health` وUser-Agent ومسارات المساعدة السابقة، لكنها لا تعوض ذلك. لم يبدأ أي تكامل إضافي.


## المرحلة U — حسم CPU المجاني قبل اختيار المعمارية — 2026-12-15

- **قراءة حدود Cloudflare:** [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) يحدد 10ms CPU لكل طلب HTTP على Workers Free، مقابل 30 ثانية افتراضيًا على Workers Paid مع قابلية الزيادة إلى 5 دقائق. [Durable Objects Limits](https://developers.cloudflare.com/durable-objects/platform/limits/) يقول صراحةً إن Durable Objects نوع خاص من Workers وتُطبق عليها حدود Workers بحسب الخطة؛ رقم 30 ثانية في جدول DO هو الافتراضي للمنصة وليس ضمانًا لخطة Free. لذلك لا يوجد تعارض تشغيلي: حد الخطة المجانية يظل 10ms. [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/) يذكر حد CPU نفسه، وأن الخطة المدفوعة تبدأ بحد أدنى 5 دولارات شهريًا. [Durable Objects Pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) يجيز DO بقاعدة SQLite على Free.
- **قياس محلي عبر `wrangler dev`/Workerd وSQLite:** مشهد 50 كرة (48,000 مثلث)، 30 تشغيلًا لكل حجم دفعة، مع إنشاء المحرك من اللقطة، تنفيذ الأوامر، تسلسل سجل الأمر واللقطة، وكتابة السجل واللقطة في SQLite. p95/الحد الأقصى الكلي بالمللي ثانية: دفعة 1: 2/4؛ 10: 1/2؛ 25: 2/2؛ 50: 1/1؛ 100: 2/2. ملف Wrangler المحلي ضبط `cpu_ms=10`. المخرجات المحفوظة كانت 9.2–21.7KB تقريبًا (لقطة + سجل). القياس توقيت محلي للأقسام المتزامنة داخل Workerd، وليس عدّاد CPU سحابيًا ولا إثباتًا لاستحقاق الخطة؛ لا يُستخدم كقياس إنتاجي.
- **قرار مبدئي:** نتائج القياس المحلي أدنى بوضوح من ميزانية 10ms حتى 100 أمر على المشهد المختبر، لذا لا تفرض شرط التوقف خيار الخطة المدفوعة أو الإبقاء على الجسر الحالي قبل تجربة النموذج المحلي. يجب أن يبقى حد المشهد وحجم JSON والدفعة محدودًا، وأن يسجل التقرير النهائي حدود القياس المحلي مقابل القياس السحابي غير المتاح دون إنشاء جلسة إنتاجية.


- **تحديث مرجع Cloudflare الرسمي — 2026-12-15:** [Workers Limits](https://developers.cloudflare.com/workers/platform/limits/) يذكر أن CPU لكل طلب HTTP هو 10ms على Free و5 دقائق كحد أقصى على Paid (الافتراضي 30 ثانية)، والذاكرة 128MB في الخطتين. [Workers Pricing](https://developers.cloudflare.com/workers/platform/pricing/) يذكر أن Workers Paid يبدأ بحد أدنى قدره 5 دولارات أمريكية شهريًا، وأن Durable Objects متاحة على Free مع SQLite فقط. هذا لا يحوّل قياس Workerd المحلي إلى قياس CPU سحابي؛ تُعرض النتائج المحلية وحدودها منفصلة.


## قرارات تنفيذ المرحلة U — 2026-12-15

- جعل `ProjectState` Durable Object المسلسل الوحيد للمشهد الخفيف؛ SQLite يحمل snapshot الحالي وسجل revisions محدودًا. يستخدم المحرك deterministic نفسه على الخادم والعميل؛ تبقى IndexedDB للنسخة المحلية والعمل بلا اتصال، ويغذي WebSocket التغييرات الفورية.
- حد المشروع المختار 100 كائن و262,144 بايت و200 revision، مع حد 120 طلبًا/دقيقة لكل مشروع؛ حد MCP المنفصل 60 طلبًا/دقيقة. هذه حدود تنفيذ محافظة وليست حصصًا مضمونة من Cloudflare. تم قص سجلات command IDs القديمة مع إبقاء إعادة الإرسال idempotent ضمن حد الاحتفاظ.
- تحفظ أوامر offline معرفًا ثابتًا وbase revision؛ يعيد DO تطبيق الأوامر على أحدث snapshot ما دامت المراجع موجودة، ويعيد قائمة تخطٍ واضحة عندما يحذف تعديل متزامن الهدف. تُحفظ الصور المرجعية والأصول في IndexedDB ولا ترفعها مزامنة U.
- يوّجه `capture_views` و`compare_to_reference` و`import_glb` إلى طابور العارض. يعاد استخدام job ID نفسه بعد الانقطاع؛ بعد 25 ثانية يعيد MCP الحالة ومعرّف `get_job`. الوظائف والبيانات المحفوظة محلية فقط ضمن اختبارات القبول.
- قبول Free اعتمد على قياس Workerd محلي دون 10ms في جميع أحجام الدفعات المختبرة، لا على قياس سحابي. مراجع Cloudflare وحدود المقارنة مسجلة أعلاه في قسم حسم CPU.


## المرحلة V — تحليل المرجع والمعايرة — 2026-12-15

- بقيت صور المراجع كـBlob محلي في IndexedDB، بينما يقتصر مستند المشهد والسيرفر على metadata، لتجنب رفع الصور أو تحويلها إلى سجل مشهد. رُفعت القاعدة إلى v5 بهجرة أمامية صريحة للمرجع القديم من v4، وأُبقيت إمكانية قراءة سجل front القديم للتوافق.
- يستخدم التحليل فصل alpha عند وجود الشفافية؛ وإلا يزيل الخلفية المتصلة بالحواف اعتمادًا على وسيط ألوان الحافة. الحدود والإحداثيات normalized إلى إطار الصورة، y للمحيط موجب للأعلى، وتُحسب عروض القطاعات بصورة حتمية. يُبسّط المحيط بخوارزمية Douglas–Peucker إلى 64 نقطة كحد أقصى، وتستخدم لوحة الألوان k-means حتمية حتى خمسة مراكز. قد تتأثر الخلفيات المتدرجة والظلال ولون المجسم القريب من الخلفية بحد الفصل؛ التحليل أداة قياس هندسي سريعة لا فصل دلالي.
- تحدد `set_reference_frame` ارتفاع الصورة بوحدات المشهد، والارتكاز bottom أو center، وتحوّل كل دور إلى مستوى صورة متمركز؛ ارتكاز bottom يجعل أسفل الصورة على الأرض `y=0`. يحذر MCP عند تفاوت مقياس الإطارات الأمامية/الجانبية عن tolerance المطلوب. يبقى الاختيار قابلًا للضبط لكل إطار بدل استنتاج طول جسم حقيقي من pixels وحدها.
- خياري `overlay_reference` و`grid` يضافان إلى نسخة الالتقاط المؤقتة فقط؛ كاميرا المستخدم وحالة المشهد لا تتغير. حافظ إصلاح تخطيط المرجع على مساحة عرض دنيا 200px بدل نقل القائمة إلى طبقة JavaScript إضافية.
- التحقق المولد يختبر دائرة شفافة ومستطيلًا بخلفية معتمة ومزهرية ثنائية اللون؛ لا يعتمد على تحميل صورة من الشبكة أو خدمة خارجية. اجتازت مصفوفة Chromium 7 مقاسات × لغتين × 4 ثيمات (56 تركيبة)، وMCP smoke محليًا عبر `wrangler dev`.


### نتيجة V التشغيلية وحدود التحقق

ثُبتت V في `6087014` مع الوسم `stage-9b`؛ ظهر build ID بعد البناء اللاحق للالتزام. نُشر Worker وPages مرة واحدة لكل منهما، وكانت فحوص health والمعاينة والـalias HTTP فقط (200). لا تُفسر هذه الاستجابة على أنها اختبار MCP أو Chromium حي؛ التحقق الوظيفي لأدوات MCP جرى محليًا مع `wrangler dev`.


## المرحلة W — تكوين Web وملء السطح — 2026-12-15

- اختير `web_create` و`web_edit` مع مخططات Zod صارمة بدل واجهة أوامر متعددة متفرقة؛ تنفذ قائمة عمليات التحرير داخل نسخة عمل واحدة حتى يرفض المحرك التغيير كله عند الفشل، وتسجل كتغيير undo/redo واحد. تُنشأ عقد المرآة من graph الأصلي وتُدمج المتطابقات ضمن tolerance. حدود الرسم: 16 Web للمشهد، وحتى 128 عقدة و256 حافة لكل Web.
- `skin` يستخدم حقول SDF لكرات العقد والكبسولات للروابط، و`revolve` يحول العقد أو silhouette الأمامية إلى profile دائري، و`visual_hull` يقطع الأقنعة ثنائية/ثلاثية الزوايا. استُخدم Surface Nets على شبكة voxel محدودة؛ تُحسب normals ثم يُبسط mesh بـMeshoptSimplifier الموجود أصلًا. يتحقق العامل من إغلاق الحواف وميزانية المثلثات بعد التبسيط، ويرفض النتيجة بدل حفظ شبكة غير محكمة. لا أضيف اعتمادًا جديدًا.
- تبقى bytes الخاصة بالصور في تخزين المشروع المحلي؛ تقرأ محليًا وتُصغّر إلى 512px كحد للضلع قبل حساب visual hull، ولا تُرسل إلى Worker السحابي أو مزود خارجي. الأصول الناتجة GLB تُحفظ محليًا وتُربط بمعرّف Web وبنمط/دقة/smooth، ويستبدل الملء اللاحق الناتج السابق لذلك الـWeb مع بقاء undo/redo.
- تختبر IoU للمزهرية المولدة قيمة 0.9510558، وقياس Worker تحت محاكاة CPU 4× هو 80ms، والطلب كاملًا 436ms؛ هذه أزمنة Chromium محلية وليست قياس CPU سحابي أو هاتف فعلي. تقرير الاختبار في `docs/PROGRESS.md`.


إعادة التشغيل النهائية بعد تقوية التحقق من أسماء Web أعادت 78/78 Playwright و5/5 PWA؛ IoU للمزهرية 0.9510558، وبلغ Worker ‏98ms والطلب الكلي 670ms عند throttling ‏4× (resolution 96، 2304 مثلثات). نعتمد هذه القراءة الأحدث بدل 80/436ms المذكورة أعلاه.


نشرنا Worker وPages بعد commit مرة واحدة لكل مورد؛ تأكدت استجابة Pages وWorker `/health` بـHTTP 200. اقتصر التحقق على HTTP health، ولم نرسل MCP أو Chromium إلى الإنتاج ولم نقس CPU سحابيًا؛ تظل اختبارات القبول وقياس 4× محاكاة محلية. انتهى الطابور عند W كما طُلب.
