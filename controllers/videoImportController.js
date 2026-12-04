const db = require("../database/db");
const { checkAlert, getConfig } = require("../services/alertService");
const {
    resolveBatch,
    insertInspection,
    publishInspection
} = require("../services/inspectionService");
const { getJob } = require("../services/videoBridge");
const { GOOD, DEFECTIVE } = require("../config");
const { HttpError } = require("../utils/httpError");
const { normLine } = require("../utils/batchRules");

// TODO: استبدلي القائمة دي بأنواع التلف المتفق عليها مع فريق الموديل.
// أي اسم تلف خارج القائمة دي بيتحول لـ defective.
const NO_DAMAGE = new Set(["", "none", "good", "healthy", "ok", "fresh"]);

function isDamaged(name) {
    if (name === undefined || name === null) {
        return false;
    }

    return !NO_DAMAGE.has(String(name).trim().toLowerCase());
}

function toSqliteTimestamp(milliseconds) {
    return new Date(milliseconds).toISOString().slice(0, 19).replace("T", " ");
}

function validateItem(item) {
    const fruitId = item.fruit_id;
    const validFruitId =
        (typeof fruitId === "string" && /^[\w-]{1,64}$/.test(fruitId)) ||
        (Number.isInteger(fruitId) && fruitId >= 0);

    if (!validFruitId) {
        return "fruit_id is missing or invalid";
    }

    if (
        typeof item.confidence !== "number" ||
        !Number.isFinite(item.confidence) ||
        item.confidence < 0 ||
        item.confidence > 1
    ) {
        return "confidence must be a number between 0 and 1";
    }

    if (
        item.t_seconds !== undefined &&
        (typeof item.t_seconds !== "number" ||
            !Number.isFinite(item.t_seconds) ||
            item.t_seconds < 0)
    ) {
        return "t_seconds must be a non-negative number";
    }

    return null;
}

function textOr(value, fallback) {
    return typeof value === "string" && value.trim()
        ? value.trim().slice(0, 100)
        : fallback;
}

// POST /api/cv/video/:id/import
async function importVideo(req, res) {
    const jobId = req.params.id;
    const job = await getJob(jobId);

    if (!job) {
        throw new HttpError(404, "Video job not found");
    }

    if (job.status !== "completed") {
        throw new HttpError(409, "Video job is not completed yet");
    }

    if (!Array.isArray(job.items)) {
        throw new HttpError(422, "Video job has no results");
    }

    const body = req.body || {};
    const requestedBatchId =
        body.batch_id !== undefined && body.batch_id !== null
            ? body.batch_id
            : job.batch_id;
    const line = normLine(typeof job.line === "string" ? job.line : null);
    const product = textOr(job.product, "Orange");
    const modelVersion = textOr(job.model_version, null);
    const startedAt = Date.parse(job.started_at);
    const { confidenceThreshold } = getConfig();

    let skipped = 0;
    let duplicate = 0;
    const rejected = [];
    const crossed = [];

    for (const item of job.items) {
        if (!item || typeof item !== "object") {
            rejected.push({ fruit_id: null, reason: "Invalid item" });
        } else if (item.crossed_line !== true) {
            skipped += 1;
        } else {
            crossed.push(item);
        }
    }

    // ترتيب زمني حسب لحظة العبور
    crossed.sort((a, b) => (a.t_seconds || 0) - (b.t_seconds || 0));

    const saved = db.transaction(() => {
        let batch = null;
        const created = [];

        for (const item of crossed) {
            const error = validateItem(item);

            if (error) {
                rejected.push({
                    fruit_id: item.fruit_id ?? null,
                    reason: error
                });
                continue;
            }

            // الدفعة لا تُفتح إلا لو فيه عنصر صالح
            batch ??= resolveBatch({ batchId: requestedBatchId, line });

            const data = {
                product,
                status: isDamaged(item.damage_type) ? DEFECTIVE : GOOD,
                confidence: item.confidence,
                size_category:
                    typeof item.size === "string" ? item.size : null,
                needs_review:
                    item.needs_review === true ||
                    item.confidence < confidenceThreshold,
                model_version: modelVersion,
                line
            };
            const inspection = insertInspection(data, batch, {
                sourceKey: `video:${jobId}:${item.fruit_id}`,
                createdAt: Number.isFinite(startedAt)
                    ? toSqliteTimestamp(
                        startedAt + (item.t_seconds || 0) * 1000
                    )
                    : null
            });

            if (!inspection.inserted) {
                duplicate += 1;
                continue;
            }

            created.push({
                inspection,
                alertResult: checkAlert(data, inspection.inspectionId, batch.id)
            });
        }

        return { batch, created };
    })();

    for (const { inspection, alertResult } of saved.created) {
        publishInspection(inspection, alertResult);
    }

    res.json({
        job_id: jobId,
        batch_id: saved.batch ? saved.batch.id : null,
        new: saved.created.length,
        duplicate,
        rejected: rejected.length,
        skipped,
        rejected_items: rejected
    });
}

module.exports = { importVideo };
