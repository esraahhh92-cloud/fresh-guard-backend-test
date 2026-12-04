const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

const ctx = require("../test-utils/context");
const db = require("../database/db");

before(() => ctx.start());
after(() => ctx.stop());

const goodInspection = (extra = {}) => ({
    product: "Test Apple",
    status: "good",
    confidence: 0.95,
    ...extra
});

const imageFields = (extra = {}) => ({
    product: "Test Tomato",
    status: "good",
    confidence: "0.95",
    ...extra
});

// ---------- فحص JSON ----------

test("يجب حفظ فحص صحيح بنجاح", async () => {
    const response = await ctx.ingest("/inspection-json", goodInspection());

    assert.equal(response.status, 201);

    const data = await response.json();
    assert.equal(data.message, "Inspection saved successfully!");
    assert.ok(data.inspectionId);
    assert.ok(data.batchId);
});

test("يجب رفض confidence أكبر من 1", async () => {
    const response = await ctx.ingest(
        "/inspection-json",
        goodInspection({ confidence: 1.5 })
    );

    assert.equal(response.status, 400);
});

test("يجب رفض confidence كنص في JSON", async () => {
    const response = await ctx.ingest(
        "/inspection-json",
        goodInspection({ confidence: "0.9" })
    );

    assert.equal(response.status, 400);
});

test("يجب رفض البيانات الناقصة", async () => {
    const response = await ctx.ingest("/inspection-json", {
        status: "good",
        confidence: 0.9
    });

    assert.equal(response.status, 400);
});

test("يجب رفض status غير مسموح", async () => {
    const response = await ctx.ingest(
        "/inspection-json",
        goodInspection({ status: "abc" })
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /status must be one of/);
});

test("يجب قبول null في الحقول الاختيارية", async () => {
    const response = await ctx.ingest("/inspection-json", goodInspection({
        size_category: null,
        model_version: null,
        needs_review: null,
        image_url: null,
        line: null
    }));

    assert.equal(response.status, 201);
});

test("يجب رد 400 (مش 500) لو JSON غير صالح", async () => {
    const response = await fetch(`${ctx.base}/api/ingest/inspection-json`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad json"
    });

    assert.equal(response.status, 400);
});

test("يجب رد 404 بصيغة JSON لمسار غير موجود", async () => {
    const response = await fetch(`${ctx.base}/api/nothing`);

    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, "Route not found");
});

test("GET /health", async () => {
    const response = await fetch(`${ctx.base}/health`);

    assert.equal(response.status, 200);
    assert.equal((await response.json()).status, "ok");
});

// ---------- الدفعات ----------

test("يجب فتح Batch وإضافة فحص ثم إغلاقه ورفض الإضافة بعد الإغلاق (409)", async () => {
    const batchId = await ctx.openBatch();

    const inspectionResponse = await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: batchId })
    );
    assert.equal(inspectionResponse.status, 201);

    assert.equal((await ctx.closeBatch(batchId)).status, 200);

    const rejected = await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: batchId })
    );

    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).message, /already closed/);
});

test("يجب رد 404 لفحص مربوط بدفعة غير موجودة", async () => {
    const response = await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: 999999 })
    );

    assert.equal(response.status, 404);
    assert.match((await response.json()).message, /Batch not found/);
});

test("قفل الدفعة: غير موجودة 404، مقفولة 409، رقم غلط 400", async () => {
    assert.equal((await ctx.closeBatch(999999)).status, 404);

    const batchId = await ctx.openBatch();
    assert.equal((await ctx.closeBatch(batchId)).status, 200);
    assert.equal((await ctx.closeBatch(batchId)).status, 409);

    assert.equal((await ctx.closeBatch("abc")).status, 400);
    assert.equal((await ctx.closeBatch(0)).status, 400);
});

test("يجب فتح دفعة تلقائيًا وتجديدها بعد إغلاقها", async () => {
    const first = await (await ctx.ingest(
        "/inspection-json",
        goodInspection({ product: "Auto Batch Apple" })
    )).json();
    assert.ok(first.batchId);

    assert.equal((await ctx.closeBatch(first.batchId)).status, 200);

    const second = await (await ctx.ingest(
        "/inspection-json",
        goodInspection({ product: "Next Batch Apple" })
    )).json();

    assert.notEqual(second.batchId, first.batchId);
    await ctx.closeBatch(second.batchId);
});

// ---------- الخط (line) ----------

test("يجب رفض فحص من خط مختلف عن خط الدفعة (409)", async () => {
    const batchId = await ctx.openBatch("A");

    const response = await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: batchId, line: "B" })
    );

    assert.equal(response.status, 409);
    assert.match((await response.json()).message, /line does not match/);

    await ctx.closeBatch(batchId);
});

test("يجب قبول فحص من نفس الخط، وفحص بدون خط يرث خط الدفعة", async () => {
    const batchId = await ctx.openBatch("A");

    const same = await (await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: batchId, line: "A" })
    )).json();
    const inherited = await (await ctx.ingest(
        "/inspection-json",
        goodInspection({ batch_id: batchId })
    )).json();

    assert.equal(same.line, "A");
    assert.equal(inherited.line, "A");

    await ctx.closeBatch(batchId);
});

test("الدفعة التلقائية منفصلة لكل خط", async () => {
    const a1 = await (await ctx.ingest("/inspection-json", goodInspection({ line: "LA" }))).json();
    const b1 = await (await ctx.ingest("/inspection-json", goodInspection({ line: "LB" }))).json();
    const a2 = await (await ctx.ingest("/inspection-json", goodInspection({ line: "LA" }))).json();

    assert.notEqual(a1.batchId, b1.batchId);
    assert.equal(a1.batchId, a2.batchId);

    await ctx.closeBatch(a1.batchId);
    await ctx.closeBatch(b1.batchId);
});

test("يجب رفض line طويل عند فتح الدفعة", async () => {
    const response = await ctx.ingest("/batches/open", { line: "x".repeat(51) });
    assert.equal(response.status, 400);
});

// ---------- الطلب الجماعي ----------

test("يجب حفظ مجموعة فحوصات Bulk", async () => {
    const response = await ctx.ingest("/inspections/batch", {
        inspections: [
            goodInspection({ product: "Test Peach", confidence: 0.96 }),
            { product: "Test Grape", status: "defective", confidence: 0.6, needs_review: true }
        ]
    });

    assert.equal(response.status, 201);

    const data = await response.json();
    assert.equal(data.count, 2);
    assert.equal(data.inspectionIds.length, 2);
});

test("يجب ربط فحوصات Bulk بالدفعة المفتوحة ورفض المقفولة (409)", async () => {
    const batchId = await ctx.openBatch();

    const response = await ctx.ingest("/inspections/batch", {
        inspections: [
            goodInspection({ batch_id: batchId }),
            goodInspection({ batch_id: batchId })
        ]
    });

    assert.equal(response.status, 201);
    assert.equal((await response.json()).batchId, batchId);

    await ctx.closeBatch(batchId);

    const rejected = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection({ batch_id: batchId })]
    });

    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).message, /already closed/);
});

test("يجب رفض Bulk لدفعة غير موجودة (404)", async () => {
    const response = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection({ batch_id: 999999 })]
    });

    assert.equal(response.status, 404);
});

test("يجب رفض فحوصات Bulk المرتبطة بدفعات مختلفة", async () => {
    const first = await ctx.openBatch();
    const second = await ctx.openBatch();

    const response = await ctx.ingest("/inspections/batch", {
        inspections: [
            goodInspection({ batch_id: first }),
            goodInspection({ batch_id: second })
        ]
    });

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /same batch_id/);

    await ctx.closeBatch(first);
    await ctx.closeBatch(second);
});

test("يجب رفض Bulk فيه فحوصات بعضها بدفعة وبعضها بدون", async () => {
    const batchId = await ctx.openBatch();

    const response = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection({ batch_id: batchId }), goodInspection()]
    });

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /all inspections or none/i);

    await ctx.closeBatch(batchId);
});

test("يجب رفض Bulk بخطوط مختلفة أو بخط يخالف الدفعة", async () => {
    const mixed = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection({ line: "A" }), goodInspection({ line: "B" })]
    });
    assert.equal(mixed.status, 400);
    assert.match((await mixed.json()).message, /same line/);

    const batchId = await ctx.openBatch("A");
    const mismatch = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection({ batch_id: batchId, line: "B" })]
    });
    assert.equal(mismatch.status, 409);

    await ctx.closeBatch(batchId);
});

test("يجب رفض Bulk فاضي أو غير مصفوفة أو عنصر غير صالح", async () => {
    for (const body of [
        { inspections: [] },
        { inspections: "x" },
        {},
        { inspections: [null] },
        { inspections: [[]] },
        { inspections: [{ product: "x" }] }
    ]) {
        const response = await ctx.ingest("/inspections/batch", body);
        assert.equal(response.status, 400, JSON.stringify(body));
    }
});

test("يجب رفض الحقول الاختيارية غير الصحيحة في Bulk مع رقم العنصر", async () => {
    const response = await ctx.ingest("/inspections/batch", {
        inspections: [goodInspection(), goodInspection({ size_category: 3 })]
    });

    assert.equal(response.status, 400);
    assert.match(
        (await response.json()).message,
        /Inspection 1: size_category must be a string/
    );
});

test("Bulk ذري: لو عنصر فشل في القاعدة ما يتحفظش أي حاجة", async () => {
    const before = db.prepare("SELECT COUNT(*) AS n FROM inspections").get().n;

    // دفعة مقفولة تفشل داخل المعاملة بعد ما يعدي الـ validator
    const batchId = await ctx.openBatch();
    await ctx.closeBatch(batchId);

    const response = await ctx.ingest("/inspections/batch", {
        inspections: [
            goodInspection({ batch_id: batchId }),
            goodInspection({ batch_id: batchId })
        ]
    });

    assert.equal(response.status, 409);
    assert.equal(
        db.prepare("SELECT COUNT(*) AS n FROM inspections").get().n,
        before
    );
});

// ---------- الصور (multipart) ----------

test("يجب قبول صورة JPEG سليمة وتخزينها بامتداد من المحتوى", async () => {
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields())
    );

    assert.equal(response.status, 201);

    const data = await response.json();
    assert.match(data.imageUrl, /^\/uploads\/[\w-]+\.jpg$/);
    assert.equal(data.image_url, data.imageUrl);
    assert.equal(ctx.uploadCount() > 0, true);

    const image = await fetch(`${ctx.base}${data.imageUrl}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get("content-type"), "image/jpeg");
});

test("يجب قبول multipart بدون صورة", async () => {
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields(), null)
    );

    assert.equal(response.status, 201);
    assert.equal((await response.json()).imageUrl, null);
});

test("needs_review=false في multipart يتخزن 0 مش 1", async () => {
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ needs_review: "false" }), null)
    );

    assert.equal(response.status, 201);

    const { inspectionId } = await response.json();
    const row = db.prepare("SELECT needs_review FROM inspections WHERE id = ?").get(inspectionId);
    assert.equal(row.needs_review, 0);
});

test("يجب رفض قيمة needs_review غير الصحيحة في multipart وحذف الصورة", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ needs_review: "maybe" }))
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /needs_review must be true or false/);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب حذف الصورة عند رفض بيانات الفحص", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ confidence: "1.5" }))
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Confidence must be a number/);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب رفض confidence نصي أو فاضي في الفورم وحذف الصورة", async () => {
    for (const confidence of ["abc", "", "   "]) {
        const before = ctx.uploadCount();
        const response = await ctx.postForm(
            "/api/ingest/inspection",
            ctx.form(imageFields({ confidence }))
        );

        assert.equal(response.status, 400, JSON.stringify(confidence));
        assert.equal(ctx.uploadCount(), before);
    }
});

test("يجب حذف الصورة لو الدفعة مقفولة (409)", async () => {
    const batchId = await ctx.openBatch();
    await ctx.closeBatch(batchId);

    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ batch_id: String(batchId) }))
    );

    assert.equal(response.status, 409);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب حذف الصورة لو الدفعة غير موجودة (404)", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ batch_id: "999999" }))
    );

    assert.equal(response.status, 404);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب حذف الصورة لو الخط يخالف خط الدفعة", async () => {
    const batchId = await ctx.openBatch("A");
    const before = ctx.uploadCount();

    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ batch_id: String(batchId), line: "B" }))
    );

    assert.equal(response.status, 409);
    assert.equal(ctx.uploadCount(), before);

    await ctx.closeBatch(batchId);
});

test("يجب رفض ملف نصي متنكّر كصورة وحذفه", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields(), Buffer.from("this is plain text, not an image"))
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Invalid image content/);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب رفض نوع ملف معلن غير مسموح", async () => {
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields(), Buffer.from("x"), { type: "text/html", name: "a.html" })
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Only JPG, PNG, and WEBP/);
});

test("يجب رفض صورة أكبر من 5MB ولا يترك ملفًا", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields(), Buffer.alloc(5 * 1024 * 1024 + 1))
    );

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Maximum size is 5MB/);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب رفض اسم حقل صورة غلط", async () => {
    const before = ctx.uploadCount();
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields(), ctx.makeJpeg(), { field: "file" })
    );

    assert.equal(response.status, 400);
    assert.equal(ctx.uploadCount(), before);
});

test("يجب رفض image_url خارجي خطير في multipart بدون صورة", async () => {
    const response = await ctx.postForm(
        "/api/ingest/inspection",
        ctx.form(imageFields({ image_url: "javascript:alert(1)" }), null)
    );

    assert.equal(response.status, 400);
});
