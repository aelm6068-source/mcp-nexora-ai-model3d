# لقطات Nexora Facet — المرحلة الثالثة

هذه اللقطات تعرض واجهات المرحلة الثالثة بعد إعادة التصميم، من دون محرك 3D أو وظائف المرحلة الرابعة. التقطت عبر Chromium وPlaywright على نسب عرض 1×؛ لم يُجرَ اختبار على هاتف Android فعلي.

## اللقطات

| الملف | المحتوى |
|---|---|
| [01-projects-empty-ar-coral-360x800.png](./01-projects-empty-ar-coral-360x800.png) | المشاريع الفارغة — العربية |
| [02-new-project-ar-coral-360x800.png](./02-new-project-ar-coral-360x800.png) | إنشاء مشروع — العربية، لقطة الصفحة كاملة لعرض النموذج القابل للتمرير |
| [03-design-scene-ar-coral-360x800.png](./03-design-scene-ar-coral-360x800.png) | التصميم العمودي وتبويب المشهد |
| [04-design-properties-ar-coral-360x800.png](./04-design-properties-ar-coral-360x800.png) | التصميم العمودي وتبويب الخصائص |
| [05-projects-populated-ar-coral-360x800.png](./05-projects-populated-ar-coral-360x800.png) | قائمة مشاريع محفوظة وFAB واحد |
| [06-settings-portrait-ar-coral-360x800.png](./06-settings-portrait-ar-coral-360x800.png) | لوحة الإعدادات العمودية |
| [07-design-landscape-ar-coral-800x360.png](./07-design-landscape-ar-coral-800x360.png) | التصميم الأفقي واللوحتان الجانبيتان |
| [08-settings-landscape-ar-coral-800x360.png](./08-settings-landscape-ar-coral-800x360.png) | الإعدادات الأفقية وتغطية الطبقة المعتمة |
| [09-missing-project-ar-coral-360x800.png](./09-missing-project-ar-coral-360x800.png) | حالة المشروع غير الموجود |
| [11-projects-empty-en-coral-412x915.png](./11-projects-empty-en-coral-412x915.png) | المشاريع الفارغة — الإنجليزية |
| [12-new-project-en-coral-412x915.png](./12-new-project-en-coral-412x915.png) | إنشاء مشروع — الإنجليزية |
| [13-design-scene-en-coral-412x915.png](./13-design-scene-en-coral-412x915.png) | التصميم العمودي — الإنجليزية |
| [14-projects-populated-en-coral-412x915.png](./14-projects-populated-en-coral-412x915.png) | قائمة مشاريع محفوظة — الإنجليزية |
| [theme-paper-projects-ar-360x800.png](./theme-paper-projects-ar-360x800.png) | ثيم الورق |
| [theme-sun-projects-ar-360x800.png](./theme-sun-projects-ar-360x800.png) | ثيم الشمس |
| [theme-night-projects-ar-360x800.png](./theme-night-projects-ar-360x800.png) | ثيم الليل |

## التحقق

اجتازت 32 تركيبة رئيسية (4 مقاسات × لغتين × 4 ثيمات) و64 حالة إضافية لفحص العرض الأفقي وفتح/إغلاق الإعدادات. شمل الاختبار 432 تدقيقًا، ولم يسجل أخطاء متصفح أو تجاوزًا أفقيًا. في اختبار منفصل، بقي موضع المحتوى ثابتًا أثناء فتح الإعدادات عند تمرير الصفحة إلى 140px، ثم استُعيد الموضع نفسه بعد الإغلاق. كما اجتاز اختبار قفل التكبير محاكاة الانتقال من 2.5× إلى 1×، واجتاز فحص التباين الآلي للألوان المقاسة حد WCAG AA البالغ 4.5:1. هذه النتائج من محاكاة المتصفح، وليست بديلًا عن اختبار Android Chrome على جهاز فعلي.
