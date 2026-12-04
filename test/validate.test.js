const { test } = require("node:test");
const assert = require("node:assert/strict");

const {
    getInspectionValidationError: validate
} = require("../middleware/validate");

const valid = () => ({ product: "Apple", status: "good", confidence: 0.9 });

test("فحص صحيح بالحقول الإجبارية فقط", () => {
    assert.equal(validate(valid()), null);
});

test("كل حقل إجباري ناقص يُرفض", () => {
    for (const field of ["product", "status", "confidence"]) {
        const data = valid();
        delete data[field];
        assert.match(validate(data), /Missing or invalid required fields/, field);
    }
});

test("data فاضية أو undefined تُرفض ولا تكسر", () => {
    assert.match(validate(undefined), /Missing or invalid/);
    assert.match(validate({}), /Missing or invalid/);
});

test("product أو status مسافات فقط يُرفض", () => {
    assert.match(validate({ ...valid(), product: "   " }), /Missing or invalid/);
    assert.match(validate({ ...valid(), status: " " }), /Missing or invalid/);
});

test("confidence خارج 0..1 أو غير رقم يُرفض", () => {
    for (const confidence of [-0.1, 1.1, "0.5", Number.NaN, Infinity]) {
        assert.match(
            validate({ ...valid(), confidence }),
            /Confidence must be a number between 0 and 1/,
            String(confidence)
        );
    }
});

test("حدود confidence (0 و1) مقبولة", () => {
    assert.equal(validate({ ...valid(), confidence: 0 }), null);
    assert.equal(validate({ ...valid(), confidence: 1 }), null);
});

test("status خارج القائمة المسموحة يُرفض", () => {
    assert.match(validate({ ...valid(), status: "abc" }), /status must be one of/);
});

test("needs_review لازم يكون boolean (و null مقبول)", () => {
    assert.match(validate({ ...valid(), needs_review: "yes" }), /needs_review/);
    assert.equal(validate({ ...valid(), needs_review: null }), null);
    assert.equal(validate({ ...valid(), needs_review: true }), null);
});

test("الحقول النصية الاختيارية: null مقبول وغير النص يُرفض", () => {
    for (const field of ["size_category", "model_version", "line"]) {
        assert.equal(validate({ ...valid(), [field]: null }), null, field);
        assert.match(validate({ ...valid(), [field]: 3 }), /must be a string/, field);
    }
});

test("image_url: مسار uploads أو http(s) فقط", () => {
    assert.equal(validate({ ...valid(), image_url: "/uploads/a.jpg" }), null);
    assert.equal(validate({ ...valid(), image_url: "https://x.com/a.jpg" }), null);
    assert.match(validate({ ...valid(), image_url: "javascript:alert(1)" }), /image_url/);
    assert.match(validate({ ...valid(), image_url: "../etc/passwd" }), /image_url/);
});

test("batch_id: رقم صحيح موجب فقط (وفاضي مقبول)", () => {
    for (const batch_id of [0, -1, 1.5, "abc"]) {
        assert.match(
            validate({ ...valid(), batch_id }),
            /batch_id must be a positive integer/,
            String(batch_id)
        );
    }

    assert.equal(validate({ ...valid(), batch_id: 5 }), null);
    assert.equal(validate({ ...valid(), batch_id: "" }), null);
    assert.equal(validate({ ...valid(), batch_id: null }), null);
});

test("الأطوال القصوى", () => {
    assert.match(validate({ ...valid(), product: "x".repeat(101) }), /at most/);
    assert.match(validate({ ...valid(), line: "x".repeat(51) }), /line/);
});
