# نشر Nexora AI Model3D على Cloudflare Pages

مشروع Pages هو `mcp-nexora-ai-model3d`، وفرع الإنتاج المضبوط في Cloudflare هو `main`. نشر فرع `preview` يحدّث رابط المعاينة، ونشر `main` يحدّث رابط Pages الثابت ونطاق الإنتاج. يتم النشر مباشرةً باستخدام Wrangler؛ لا يلزم دفع commit إلى GitHub لهذا المسار.

## بناء ونشر commit محدد

ابدأ من نسخة العمل عند الـ commit المراد نشره، وتأكد أن متغير البيئة `CLOUDFLARE_API_TOKEN` متاح محليًا بصلاحية Cloudflare Pages. لا تضع قيمة التوكن في الأمر أو هذا الملف.

```sh
npm ci
npm run build

./node_modules/.bin/wrangler pages deploy dist \
  --project-name mcp-nexora-ai-model3d \
  --branch preview \
  --commit-hash 712f92a016f45c6269fe819f990ec692f350288e \
  --commit-message "feat: add Web modeling and local surface fill"

./node_modules/.bin/wrangler pages deploy dist \
  --project-name mcp-nexora-ai-model3d \
  --branch main \
  --commit-hash 712f92a016f45c6269fe819f990ec692f350288e \
  --commit-message "feat: add Web modeling and local surface fill"
```

لإعادة الاستخدام، استبدل قيمة `--commit-hash` برسالة الـ commit وSHA المطلوبين، وابنِ `dist` من ذلك الـ commit قبل النشر. نفّذ نشر preview ثم main؛ لا تعتبر نجاح أمر واحد تأكيدًا لنجاح الآخر.

## تحقق بعد النشر

تحقق من معرّف البناء في `sw.js`، ومن HTTP 200 للصفحة الرئيسية ومسارات الواجهة والوثائق، ومن صحة Worker وCORS:

```sh
curl -fsS https://preview.mcp-nexora-ai-model3d.pages.dev/sw.js | grep -F '<build-id>'
curl -fsS https://mcp-nexora-ai-model3d.pages.dev/sw.js | grep -F '<build-id>'
curl -fsS -o /dev/null -w '%{http_code}\n' https://preview.mcp-nexora-ai-model3d.pages.dev/ai/
curl -fsS -o /dev/null -w '%{http_code}\n' https://preview.mcp-nexora-ai-model3d.pages.dev/llms.txt
curl -fsS -o /dev/null -w '%{http_code}\n' https://mcp-nexora-ai-model3d.pages.dev/ai/
curl -fsS -o /dev/null -w '%{http_code}\n' https://mcp-nexora-ai-model3d.pages.dev/llms.txt
curl -fsS https://nexora-ai-bridge.jdkssjjxsi.workers.dev/health
```

للتحقق من Origins، أرسل `OPTIONS /api/sessions` إلى Worker مع ترويسة `Origin` لكل من `https://preview.mcp-nexora-ai-model3d.pages.dev` و`https://mcp-nexora-ai-model3d.pages.dev`؛ المتوقع HTTP 204 و`Access-Control-Allow-Origin` يطابق النطاق. Origin غير مصرح به يجب ألا يُعكس في الترويسة.

نشر Pages لا يحدّث Worker؛ لا تنشره ما لم يتطلب تغيير في كوده أو إعداداته.
