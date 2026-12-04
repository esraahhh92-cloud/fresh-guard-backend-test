const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");
const WebSocket = require("ws");

const ctx = require("../test-utils/context");

before(() => ctx.start());
after(() => ctx.stop());

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function connect() {
    const socket = new WebSocket(`ws://localhost:${ctx.port}/events`);
    const messages = [];

    socket.on("message", data => messages.push(JSON.parse(data.toString())));
    await once(socket, "open");

    return { socket, messages };
}

async function waitFor(predicate, timeoutMs = 2000) {
    const end = Date.now() + timeoutMs;

    while (Date.now() < end) {
        if (predicate()) {
            return true;
        }

        await sleep(10);
    }

    return false;
}

const named = (messages, event) => messages.filter(m => m.event === event);

test("فحص JSON يطلق inspection.created بالتفاصيل", async () => {
    const { socket, messages } = await connect();

    const response = await ctx.ingest("/inspection-json", {
        product: "WS Apple", status: "good", confidence: 0.95
    });
    const { inspectionId } = await response.json();

    assert.ok(await waitFor(() => named(messages, "inspection.created").length === 1));

    const event = named(messages, "inspection.created")[0];
    assert.equal(event.data.inspectionId, inspectionId);
    assert.equal(event.data.product, "WS Apple");
    assert.ok(event.at);

    socket.close();
});

test("فحص multipart (مع صورة) يطلق inspection.created", async () => {
    const { socket, messages } = await connect();

    const response = await ctx.postForm("/api/ingest/inspection", ctx.form({
        product: "WS Tomato", status: "good", confidence: "0.95"
    }));
    assert.equal(response.status, 201);

    assert.ok(await waitFor(() => named(messages, "inspection.created").length === 1));
    assert.match(
        named(messages, "inspection.created")[0].data.imageUrl,
        /^\/uploads\//
    );

    socket.close();
});

test("الطلب الجماعي يطلق حدث لكل فحص", async () => {
    const { socket, messages } = await connect();

    await ctx.ingest("/inspections/batch", {
        inspections: [
            { product: "A", status: "good", confidence: 0.9 },
            { product: "B", status: "good", confidence: 0.9 },
            { product: "C", status: "good", confidence: 0.9 }
        ]
    });

    assert.ok(await waitFor(() => named(messages, "inspection.created").length === 3));

    socket.close();
});

test("فحوصات الفيديو المستوردة تطلق inspection.created لكل جديد فقط", async () => {
    fs.writeFileSync(path.join(ctx.VIDEO_JOBS_DIR, "ws-job.json"), JSON.stringify({
        status: "completed",
        started_at: "2026-12-01T10:00:00Z",
        items: [
            { fruit_id: 1, crossed_line: true, t_seconds: 1, confidence: 0.95 },
            { fruit_id: 2, crossed_line: true, t_seconds: 2, confidence: 0.95 }
        ]
    }));

    const { socket, messages } = await connect();

    await ctx.post("/api/cv/video/ws-job/import", {});
    assert.ok(await waitFor(() => named(messages, "inspection.created").length === 2));

    // استيراد تاني لنفس المهمة: مفيش أحداث جديدة
    await ctx.post("/api/cv/video/ws-job/import", {});
    await sleep(150);
    assert.equal(named(messages, "inspection.created").length, 2);

    socket.close();
});

test("التنبيه والدفعة يطلقوا أحداثهم", async () => {
    const { socket, messages } = await connect();

    const batchId = await ctx.openBatch();
    await ctx.ingest("/inspection-json", {
        product: "Alerting", status: "defective", confidence: 0.5, batch_id: batchId
    });
    await ctx.closeBatch(batchId);

    assert.ok(await waitFor(() =>
        named(messages, "batch.opened").length === 1 &&
        named(messages, "alert.created").length === 1 &&
        named(messages, "batch.closed").length === 1
    ));

    socket.close();
});

test("طلب مرفوض لا يطلق أي حدث", async () => {
    const { socket, messages } = await connect();

    const response = await ctx.ingest("/inspection-json", {
        product: "Bad", status: "good", confidence: 5
    });
    assert.equal(response.status, 400);

    await sleep(150);
    assert.equal(messages.length, 0);

    socket.close();
});
