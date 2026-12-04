const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ctx = require("../test-utils/context");
const db = require("../database/db");

before(() => ctx.start());
after(() => ctx.stop());

function writeJob(id, job) {
    fs.writeFileSync(path.join(ctx.VIDEO_JOBS_DIR, `${id}.json`), JSON.stringify(job));
}

const importJob = (id, body = {}) => ctx.post(`/api/cv/video/${id}/import`, body);
const count = (sql, ...params) => db.prepare(sql).get(...params).n;

function sampleJob(extra = {}) {
    return {
        status: "completed",
        started_at: "2026-12-01T10:00:00Z",
        line: "A",
        model_version: "cv-v1",
        items: [
            { fruit_id: 1, crossed_line: true, t_seconds: 0, damage_type: "none", size: "large", confidence: 0.97 },
            { fruit_id: 2, crossed_line: true, t_seconds: 2.5, damage_type: "mold", confidence: 0.6 },
            { fruit_id: 3, crossed_line: false, t_seconds: 3, confidence: 0.9 },
            { fruit_id: null, crossed_line: true, t_seconds: 4, confidence: 0.9 },
            { fruit_id: 5, crossed_line: true, t_seconds: 5, confidence: 1.7 }
        ],
        ...extra
    };
}

test("يحوّل البرتقال اللي عدّى الخط لفحوصات ويرجع ملخصًا", async () => {
    writeJob("job1", sampleJob());

    const response = await importJob("job1");
    assert.equal(response.status, 200);

    const summary = await response.json();
    assert.equal(summary.new, 2);
    assert.equal(summary.duplicate, 0);
    assert.equal(summary.rejected, 2);
    assert.equal(summary.skipped, 1);
    assert.ok(summary.batch_id);

    const rows = db.prepare(
        "SELECT * FROM inspections WHERE batch_id = ? ORDER BY id"
    ).all(summary.batch_id);

    assert.equal(rows.length, 2);

    assert.equal(rows[0].status, "good");
    assert.equal(rows[0].size_category, "large");
    assert.equal(rows[0].needs_review, 0);
    assert.equal(rows[0].line, "A");
    assert.equal(rows[0].model_version, "cv-v1");
    assert.equal(rows[0].product, "Orange");
    assert.equal(rows[0].created_at, "2026-12-01 10:00:00");

    assert.equal(rows[1].status, "defective");
    assert.equal(rows[1].needs_review, 1);
    assert.equal(rows[1].created_at, "2026-12-01 10:00:02");

    assert.equal(
        summary.rejected_items.some(r => /fruit_id/.test(r.reason)),
        true
    );
});

test("تشغيله مرتين على نفس المهمة لا يكرر", async () => {
    writeJob("job2", sampleJob());

    const first = await (await importJob("job2")).json();
    const total = count("SELECT COUNT(*) AS n FROM inspections");

    const second = await (await importJob("job2")).json();

    assert.equal(first.new, 2);
    assert.equal(second.new, 0);
    assert.equal(second.duplicate, 2);
    assert.equal(count("SELECT COUNT(*) AS n FROM inspections"), total);
});

test("نفس رقم الثمرة في مهمتين مختلفتين لا يُعتبر تكرار", async () => {
    writeJob("job3a", sampleJob());
    writeJob("job3b", sampleJob());

    const a = await (await importJob("job3a")).json();
    const b = await (await importJob("job3b")).json();

    assert.equal(a.new, 2);
    assert.equal(b.new, 2);
});

test("تكرار نفس fruit_id داخل المهمة الواحدة يُحسب مكرر", async () => {
    writeJob("job4", {
        status: "completed",
        items: [
            { fruit_id: 1, crossed_line: true, t_seconds: 1, confidence: 0.9 },
            { fruit_id: 1, crossed_line: true, t_seconds: 2, confidence: 0.9 }
        ]
    });

    const summary = await (await importJob("job4")).json();

    assert.equal(summary.new, 1);
    assert.equal(summary.duplicate, 1);
});

test("مهمة غير موجودة 404، غير مكتملة 409، معرّف غلط 400", async () => {
    assert.equal((await importJob("missing")).status, 404);

    writeJob("running", { status: "running", items: [] });
    assert.equal((await importJob("running")).status, 409);

    assert.equal((await importJob("bad.id")).status, 400);
});

test("مهمة بدون items أو ملف JSON فاسد يرجع 422", async () => {
    writeJob("noitems", { status: "completed" });
    assert.equal((await importJob("noitems")).status, 422);

    fs.writeFileSync(path.join(ctx.VIDEO_JOBS_DIR, "broken.json"), "{not json");
    assert.equal((await importJob("broken")).status, 422);
});

test("مهمة بدون ثمار عابرة لا تفتح دفعة", async () => {
    writeJob("empty", { status: "completed", items: [] });
    const before = count("SELECT COUNT(*) AS n FROM inspection_batches");

    const summary = await (await importJob("empty")).json();

    assert.equal(summary.new, 0);
    assert.equal(summary.batch_id, null);
    assert.equal(count("SELECT COUNT(*) AS n FROM inspection_batches"), before);
});

test("يرفض الاستيراد لدفعة مقفولة (409) أو غير موجودة (404) أو خط مختلف (409)", async () => {
    writeJob("job5", sampleJob());

    const closed = await ctx.openBatch("A");
    await ctx.closeBatch(closed);
    assert.equal((await importJob("job5", { batch_id: closed })).status, 409);

    assert.equal((await importJob("job5", { batch_id: 999999 })).status, 404);

    const otherLine = await ctx.openBatch("B");
    assert.equal((await importJob("job5", { batch_id: otherLine })).status, 409);
    assert.equal(
        count("SELECT COUNT(*) AS n FROM inspections WHERE batch_id = ?", otherLine),
        0
    );

    await ctx.closeBatch(otherLine);
});

test("يستورد لدفعة محددة من نفس الخط", async () => {
    writeJob("job6", sampleJob());

    const batchId = await ctx.openBatch("A");
    const summary = await (await importJob("job6", { batch_id: batchId })).json();

    assert.equal(summary.batch_id, batchId);
    assert.equal(summary.new, 2);

    await ctx.closeBatch(batchId);
});

test("الاستيراد يطلق تنبيهات الفحوصات التالفة", async () => {
    writeJob("job7", sampleJob());

    const summary = await (await importJob("job7")).json();
    const alerts = count(
        `SELECT COUNT(*) AS n FROM alerts
         WHERE inspection_id IN (SELECT id FROM inspections WHERE batch_id = ?)`,
        summary.batch_id
    );

    assert.equal(alerts >= 1, true);
});
