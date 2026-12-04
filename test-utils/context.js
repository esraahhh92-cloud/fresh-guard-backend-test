// بيئة اختبار معزولة: قاعدة في الذاكرة وفولدرات مؤقتة.
// لازم يتحمّل قبل أي require للتطبيق أو القاعدة.
const os = require("node:os");
const path = require("node:path");
const fs = require("node:fs");
const { once } = require("node:events");

const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "fg-uploads-"));
const VIDEO_JOBS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "fg-jobs-"));

process.env.DB_PATH = ":memory:";
process.env.UPLOAD_DIR = UPLOAD_DIR;
process.env.VIDEO_JOBS_DIR = VIDEO_JOBS_DIR;
process.env.ALERT_THRESHOLD = "0.8";
process.env.DEFECT_RATE_THRESHOLD = "0.2";
process.env.MIN_INSPECTIONS_FOR_DEFECT_RATE = "50";
// قيمة فاضية تمنع dotenv من قراءتها من ملف .env الحقيقي
process.env.AI_SERVICE_URL = "";
process.env.AI_TIMEOUT_MS = "";
process.env.ALLOWED_STATUSES = "";

const app = require("../server");
const events = require("../services/events");

let server;
let port;

async function start() {
    server = app.start(0);
    await once(server, "listening");
    port = server.address().port;
}

async function stop() {
    events.close();

    if (server) {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }

    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    fs.rmSync(VIDEO_JOBS_DIR, { recursive: true, force: true });
}

const ctx = {
    UPLOAD_DIR,
    VIDEO_JOBS_DIR,
    start,
    stop,

    get port() { return port; },
    get base() { return `http://localhost:${port}`; },

    post(urlPath, body) {
        return fetch(`${ctx.base}${urlPath}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
    },

    ingest(urlPath, body) {
        return ctx.post(`/api/ingest${urlPath}`, body);
    },

    postForm(urlPath, form) {
        return fetch(`${ctx.base}${urlPath}`, { method: "POST", body: form });
    },

    // بناء فورم multipart. image=null يعني بدون صورة
    form(fields = {}, image = ctx.makeJpeg(), options = {}) {
        const form = new FormData();

        for (const [key, value] of Object.entries(fields)) {
            form.append(key, value);
        }

        if (image !== null) {
            form.append(
                options.field || "image",
                new Blob([image], { type: options.type || "image/jpeg" }),
                options.name || "test.jpg"
            );
        }

        return form;
    },

    makeJpeg() {
        return Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    },

    uploadCount() {
        return fs.readdirSync(UPLOAD_DIR).length;
    },

    async openBatch(line) {
        const response = await ctx.ingest("/batches/open", line ? { line } : {});
        return (await response.json()).batchId;
    },

    async closeBatch(batchId) {
        return ctx.ingest(`/batches/${batchId}/close`, {});
    }
};

module.exports = ctx;
