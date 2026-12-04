const path = require("node:path");

const ROOT = __dirname;

const GOOD = "good";
const DEFECTIVE = "defective";

function readList(name, fallback) {
    const raw = process.env[name];

    if (!raw || !raw.trim()) {
        return fallback;
    }

    return raw.split(",").map(item => item.trim()).filter(Boolean);
}

module.exports = {
    ROOT,
    PORT: Number(process.env.PORT) || 3000,

    // مسارات مطلقة، فلا تتأثر بمكان تشغيل الأمر
    DB_PATH: process.env.DB_PATH || path.join(ROOT, "freshguard.db"),
    UPLOAD_DIR: process.env.UPLOAD_DIR
        ? path.resolve(process.env.UPLOAD_DIR)
        : path.join(ROOT, "uploads"),

    MAX_IMAGE_BYTES: 5 * 1024 * 1024,
    ALLOWED_IMAGE_TYPES: {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp"
    },

    // TODO: اسألي عبدالرحمن عن القيم المتفق عليها مع فريق الموديل
    // وغيّريها هنا (أو من ALLOWED_STATUSES في ملف .env)
    GOOD,
    DEFECTIVE,
    ALLOWED_STATUSES: readList("ALLOWED_STATUSES", [GOOD, DEFECTIVE]),

    MAX_BATCH_SIZE: 500,
    MAX_TEXT_LENGTH: 100,

    // TODO: طابقي الأسماء دي مع أسماء الأحداث في الباكيند المشترك
    EVENTS: {
        INSPECTION_CREATED: "inspection.created",
        ALERT_CREATED: "alert.created",
        BATCH_OPENED: "batch.opened",
        BATCH_CLOSED: "batch.closed"
    }
};
