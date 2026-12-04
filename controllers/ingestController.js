const db = require("../database/db");
const { checkAlert } = require("../services/alertService");
const {
    resolveBatch,
    insertInspection,
    publishInspection
} = require("../services/inspectionService");
const events = require("../services/events");
const { EVENTS } = require("../config");
const { HttpError } = require("../utils/httpError");
const { normLine, getCommonBatchAndLine } = require("../utils/batchRules");

// استقبال فحص واحد
function createInspection(req, res) {
    const body = req.body;

    const { inspection, alertResult } = db.transaction(() => {
        const batch = resolveBatch({
            batchId: body.batch_id,
            line: body.line
        });
        const inspection = insertInspection(body, batch);
        const alertResult = checkAlert(body, inspection.inspectionId, batch.id);

        return { inspection, alertResult };
    })();

    publishInspection(inspection, alertResult);

    res.status(201).json({
        message: "Inspection saved successfully!",
        inspectionId: inspection.inspectionId,
        batchId: inspection.batchId,
        line: inspection.line,
        imageUrl: inspection.imageUrl,
        image_url: inspection.imageUrl,
        alert: alertResult.alert,
        alertMessage: alertResult.message
    });
}

// فتح مجموعة فحوصات جديدة (مع خط اختياري)
function openBatch(req, res) {
    const line = normLine(req.body && req.body.line);

    const result = db.prepare(`
        INSERT INTO inspection_batches (status, line)
        VALUES ('open', ?)
    `).run(line);
    const batchId = Number(result.lastInsertRowid);

    events.broadcast(EVENTS.BATCH_OPENED, { batchId, line });

    res.status(201).json({
        message: "Batch opened successfully!",
        batchId,
        status: "open",
        line
    });
}

// قفل مجموعة فحوصات
function closeBatch(req, res) {
    const batchId = Number(req.params.id);

    if (!Number.isInteger(batchId) || batchId <= 0) {
        throw new HttpError(400, "Invalid batch ID");
    }

    const result = db.prepare(`
        UPDATE inspection_batches
        SET status = 'closed',
            closed_at = CURRENT_TIMESTAMP
        WHERE id = ? AND status = 'open'
    `).run(batchId);

    if (result.changes === 0) {
        const batch = db.prepare(
            "SELECT id FROM inspection_batches WHERE id = ?"
        ).get(batchId);

        throw batch
            ? new HttpError(409, "Batch is already closed")
            : new HttpError(404, "Batch not found");
    }

    events.broadcast(EVENTS.BATCH_CLOSED, { batchId });

    res.json({
        message: "Batch closed successfully!",
        batchId,
        status: "closed"
    });
}

// استقبال مجموعة فحوصات دفعة واحدة (Bulk) في معاملة واحدة
function createBatch(req, res) {
    const items = req.body.inspections;
    const { batchId, line } = getCommonBatchAndLine(items);

    const saved = db.transaction(() => {
        const batch = resolveBatch({ batchId, line });
        const results = [];

        for (const item of items) {
            const inspection = insertInspection(item, batch);
            const alertResult = checkAlert(
                item,
                inspection.inspectionId,
                batch.id
            );

            results.push({ inspection, alertResult });
        }

        return { batch, results };
    })();

    for (const { inspection, alertResult } of saved.results) {
        publishInspection(inspection, alertResult);
    }

    res.status(201).json({
        message: "Batch saved successfully!",
        count: saved.results.length,
        inspectionIds: saved.results.map(r => r.inspection.inspectionId),
        batchId: saved.batch.id,
        line: saved.batch.line,
        alerts: saved.results.map(({ inspection, alertResult }) => ({
            product: inspection.product,
            inspectionId: inspection.inspectionId,
            ...alertResult
        }))
    });
}

module.exports = {
    createInspection,
    createBatch,
    openBatch,
    closeBatch
};
