const db = require("../database/db");
const events = require("./events");
const { EVENTS } = require("../config");
const { HttpError } = require("../utils/httpError");
const { hasValue, normLine } = require("../utils/batchRules");

function getBatchById(id) {
    return db.prepare(
        "SELECT * FROM inspection_batches WHERE id = ?"
    ).get(id);
}

// آخر دفعة مفتوحة لنفس الخط، أو فتح جديدة
function getOrOpenBatch(line) {
    const normalized = normLine(line);
    const open = db.prepare(`
        SELECT * FROM inspection_batches
        WHERE status = 'open' AND line IS ?
        ORDER BY id DESC
        LIMIT 1
    `).get(normalized);

    if (open) {
        return open;
    }

    const result = db.prepare(`
        INSERT INTO inspection_batches (status, line)
        VALUES ('open', ?)
    `).run(normalized);

    return getBatchById(result.lastInsertRowid);
}

function requireOpenBatch(batchId, line) {
    const batch = getBatchById(batchId);

    if (!batch) {
        throw new HttpError(404, "Batch not found");
    }

    if (batch.status !== "open") {
        throw new HttpError(409, "Batch is already closed");
    }

    const normalized = normLine(line);

    if (normalized && batch.line && normalized !== batch.line) {
        throw new HttpError(
            409,
            "Inspection line does not match the batch line"
        );
    }

    return batch;
}

function resolveBatch({ batchId, line }) {
    if (hasValue(batchId)) {
        return requireOpenBatch(batchId, line);
    }

    return getOrOpenBatch(line);
}

// الإدخال المشترك بين الفحص الفردي والجماعي واستيراد الفيديو
function insertInspection(item, batch, { createdAt, sourceKey } = {}) {
    const product = String(item.product).trim();
    const line = normLine(item.line) ?? batch.line ?? null;

    const result = db.prepare(`
        INSERT INTO inspections (
            product, status, confidence,
            size_category, needs_review, model_version,
            image_url, batch_id, line, source_key, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))
        ON CONFLICT(source_key) DO NOTHING
    `).run(
        product,
        item.status,
        item.confidence,
        item.size_category || null,
        item.needs_review ? 1 : 0,
        item.model_version || null,
        item.image_url || null,
        batch.id,
        line,
        sourceKey ?? null,
        createdAt ?? null
    );

    const inserted = result.changes > 0;

    return {
        inserted,
        inspectionId: inserted ? Number(result.lastInsertRowid) : null,
        product,
        status: item.status,
        confidence: item.confidence,
        needsReview: item.needs_review ? true : false,
        imageUrl: item.image_url || null,
        batchId: batch.id,
        line
    };
}

// تُستدعى بعد نجاح المعاملة فقط
function publishInspection(inspection, alertResult) {
    events.broadcast(EVENTS.INSPECTION_CREATED, inspection);

    if (alertResult && alertResult.created) {
        events.broadcast(EVENTS.ALERT_CREATED, {
            inspectionId: inspection.inspectionId,
            batchId: inspection.batchId,
            message: alertResult.message
        });
    }
}

module.exports = {
    getBatchById,
    getOrOpenBatch,
    requireOpenBatch,
    resolveBatch,
    insertInspection,
    publishInspection
};
