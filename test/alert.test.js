const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");

const ctx = require("../test-utils/context");
const db = require("../database/db");

before(() => ctx.start());
after(() => ctx.stop());

function withEnv(values, fn) {
    const originals = {};

    for (const [key, value] of Object.entries(values)) {
        originals[key] = process.env[key];
        process.env[key] = value;
    }

    const restore = () => {
        for (const [key, value] of Object.entries(originals)) {
            if (value === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = value;
            }
        }
    };

    return Promise.resolve(fn()).finally(restore);
}

const item = (status, extra = {}) => ({
    product: "Rate Apple",
    status,
    confidence: 0.95,
    ...extra
});

async function postBulk(batchId, items) {
    const response = await ctx.ingest("/inspections/batch", {
        inspections: items.map(i => ({ ...i, batch_id: batchId }))
    });

    assert.equal(response.status, 201);
    return (await response.json()).alerts;
}

const rateAlert = /Defective rate exceeded threshold/;

test("نسبة التلف بالظبط على الحد (40%) لا تطلق، والتجاوز يطلق مرة واحدة", async () => {
    await withEnv(
        { DEFECT_RATE_THRESHOLD: "0.4", MIN_INSPECTIONS_FOR_DEFECT_RATE: "5" },
        async () => {
            const batchId = await ctx.openBatch();
            const alerts = await postBulk(batchId, [
                item("good"), item("good"), item("good"),
                item("defective"), item("defective"), // 2/5 = 40% بالظبط
                item("defective"),                     // 3/6 = 50% تجاوز
                item("defective")                      // 4/7 بعد التجاوز
            ]);

            assert.doesNotMatch(alerts[4].message, rateAlert);
            assert.match(alerts[5].message, rateAlert);
            assert.doesNotMatch(alerts[6].message, rateAlert);

            await ctx.closeBatch(batchId);
        }
    );
});

test("لا تنبيه نسبة تحت الحد الأدنى للفحوصات", async () => {
    await withEnv(
        { DEFECT_RATE_THRESHOLD: "0.4", MIN_INSPECTIONS_FOR_DEFECT_RATE: "5" },
        async () => {
            const batchId = await ctx.openBatch();
            const alerts = await postBulk(batchId, [
                item("defective"), item("defective"),
                item("defective"), item("defective")
            ]);

            for (const alert of alerts) {
                assert.doesNotMatch(alert.message, rateAlert);
            }

            await ctx.closeBatch(batchId);
        }
    );
});

test("كل دفعة تُحسب لوحدها", async () => {
    await withEnv(
        { DEFECT_RATE_THRESHOLD: "0.4", MIN_INSPECTIONS_FOR_DEFECT_RATE: "2" },
        async () => {
            const first = await ctx.openBatch();
            const second = await ctx.openBatch();

            const firstAlerts = await postBulk(first, [item("defective"), item("defective")]);
            const secondAlerts = await postBulk(second, [item("defective")]);

            assert.match(firstAlerts[1].message, rateAlert);
            assert.doesNotMatch(secondAlerts[0].message, rateAlert);

            await ctx.closeBatch(first);
            await ctx.closeBatch(second);
        }
    );
});

test("حد الثقة: 0.8 لا يطلق و0.79 يطلق", async () => {
    const batchId = await ctx.openBatch();
    const alerts = await postBulk(batchId, [
        item("good", { confidence: 0.8 }),
        item("good", { confidence: 0.79 })
    ]);

    assert.equal(alerts[0].alert, false);
    assert.equal(alerts[1].alert, true);
    assert.match(alerts[1].message, /needs review/);

    await ctx.closeBatch(batchId);
});

test("needs_review=true يطلق تنبيه حتى مع ثقة عالية", async () => {
    const batchId = await ctx.openBatch();
    const alerts = await postBulk(batchId, [
        item("good", { confidence: 0.99, needs_review: true })
    ]);

    assert.equal(alerts[0].alert, true);

    await ctx.closeBatch(batchId);
});

test("إعداد بيئة غلط يرجع 500 عام بدون تسريب ولا يحفظ الفحص", async () => {
    const original = console.error;
    console.error = () => {};

    try {
        await withEnv({ ALERT_THRESHOLD: "2" }, async () => {
            const before = db.prepare("SELECT COUNT(*) AS n FROM inspections").get().n;
            const response = await ctx.ingest("/inspection-json", item("good"));

            assert.equal(response.status, 500);
            assert.equal((await response.json()).message, "Internal server error");
            assert.equal(
                db.prepare("SELECT COUNT(*) AS n FROM inspections").get().n,
                before
            );
        });
    } finally {
        console.error = original;
    }
});
