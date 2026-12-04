# سجل التغييرات

| التاريخ | الوقت | صاحب التعديل | الملفات | الوصف | الاختبار والطلب |
| --- | --- | --- | --- | --- | --- |
| 2026-12-03 | HH:MM | إسراء السيد | database/db.js | قاعدة بمسار مطلق وDB_PATH، تفعيل المفاتيح الأجنبية وWAL، عمودا line وsource_key، وفهارس | ingest.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | middleware/validate.js, utils/batchRules.js | قبول null للحقول الاختيارية، قائمة status، فحص image_url، حدود الأطوال والحجم، ورقم العنصر في الأخطاء | validate.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | controllers/ingestController.js, services/inspectionService.js, utils/httpError.js | قاعدة الخط، أكواد 404/409، الطلب الجماعي في معاملة واحدة مع رفض الخليط، إخفاء رسائل 500 | ingest.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | middleware/image.js, routes/ingest.js | الامتداد من محتوى الصورة، حذف الصورة عند أي فشل أو قطع اتصال، مسار رفع مطلق | ingest.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | services/alertService.js | حد الإعدادات يُفحص عند التشغيل، ثابت للحالة التالفة، تنبيه مكرر يرجع alert=true | alert.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | controllers/videoImportController.js, services/videoBridge.js, routes/cv.js | POST /api/cv/video/:id/import مع منع التكرار بمفتاح المهمة والثمرة | video-import.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | controllers/analyzeController.js, scripts/mock-ai.js | اختبار تحليل الصورة بموديل وهمي: نجاح، فشل، مهلة، صورة مرفوضة، وعدم الحفظ | analyze.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | services/events.js, server.js | بث حي على /events (inspection.created, alert.created, batch.opened/closed) وGET /health ومعالج 404 | events.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | server.js | معالج أخطاء مركزي، PORT من البيئة، تقديم الصور بـ nosniff | ingest.test.js - (رابط الطلب) |
| 2026-12-03 | HH:MM | إسراء السيد | scripts/simulate-cv.js | معالجة أخطاء الشبكة وrد غير JSON، مهلة، قفل آمن للدفعة، دعم SIM_LINE | تشغيل يدوي |
| 2026-12-03 | HH:MM | إسراء السيد | README.md, .env.example, .gitignore | توثيق كامل، إصلاح علامات الاقتباس، ملف بيئة نموذجي، تنظيف ملف الاستثناء | - |
| 2026-12-03 | HH:MM | إسراء السيد | test/, test-utils/ | اختبارات معزولة (قاعدة في الذاكرة وفولدر مؤقت) تغطي كل حالة | npm run test:all |
