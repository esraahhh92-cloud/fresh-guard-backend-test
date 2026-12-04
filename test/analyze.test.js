const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");

const ctx = require("../test-utils/context");
const db = require("../database/db");
const { startMockAi } = require("../scripts/mock-ai");

let mock;

before(async () => {
    await ctx.start();
    mock = await startMockAi();
    process.env.AI_SERVICE_URL = mock.url;
});

after(async () => {
    process.env.AI_SERVICE_URL = "";
    process.env.AI_TIMEOUT_MS = "";
    await mock.close();
    await ctx.stop();
});

const analyze = (form) => ctx.postForm("/api/cv/analyze", form);
const inspections = () => db.prepare("SELECT COUNT(*) AS n FROM inspections").get().n;

test("نجاح: يرجع نتيجة الموديل ولا يحفظ شيئًا في القاعدة أو على القرص", async () => {
    mock.state.mode = "ok";
    const before = { rows: inspections(), files: ctx.uploadCount() };

    const response = await analyze(ctx.form({}));

    assert.equal(response.status, 200);

    const data = await response.json();
    assert.equal(data.analysis.status, "good");
    assert.equal(data.analysis.model_version, "mock-v1");

    assert.equal(inspections(), before.rows);
    assert.equal(ctx.uploadCount(), before.files);
});

test("فشل خدمة الموديل (500) يرجع 502", async () => {
    mock.state.mode = "error";
    const before = inspections();

    const response = await analyze(ctx.form({}));

    assert.equal(response.status, 502);
    assert.equal(inspections(), before);
});

test("رد غير JSON من الموديل يرجع 502", async () => {
    mock.state.mode = "invalid";

    assert.equal((await analyze(ctx.form({}))).status, 502);
});

test("مهلة الموديل تنتهي بـ 504", async () => {
    mock.state.mode = "slow";
    mock.state.delayMs = 1000;
    process.env.AI_TIMEOUT_MS = "100";

    try {
        assert.equal((await analyze(ctx.form({}))).status, 504);
    } finally {
        process.env.AI_TIMEOUT_MS = "";
    }
});

test("الموديل مقفول تمامًا يرجع 502", async () => {
    const original = process.env.AI_SERVICE_URL;
    process.env.AI_SERVICE_URL = "http://127.0.0.1:1/analyze";

    try {
        assert.equal((await analyze(ctx.form({}))).status, 502);
    } finally {
        process.env.AI_SERVICE_URL = original;
    }
});

test("خدمة الموديل غير مضبوطة ترجع 503", async () => {
    const original = process.env.AI_SERVICE_URL;
    process.env.AI_SERVICE_URL = "";

    try {
        assert.equal((await analyze(ctx.form({}))).status, 503);
    } finally {
        process.env.AI_SERVICE_URL = original;
    }
});

test("صورة مرفوضة (ملف نصي متنكر) لا تُرسل للموديل", async () => {
    mock.state.mode = "ok";
    const requestsBefore = mock.state.requests;

    const response = await analyze(ctx.form({}, Buffer.from("not an image at all")));

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Invalid image content/);
    assert.equal(mock.state.requests, requestsBefore);
});

test("بدون صورة يرجع 400", async () => {
    const response = await analyze(ctx.form({}, null));

    assert.equal(response.status, 400);
});

test("صورة أكبر من 5MB تُرفض", async () => {
    const response = await analyze(ctx.form({}, Buffer.alloc(5 * 1024 * 1024 + 1)));

    assert.equal(response.status, 400);
    assert.match((await response.json()).message, /Maximum size is 5MB/);
});
