const { HttpError } = require("./httpError");

function hasValue(value) {
    return value !== undefined && value !== null && value !== "";
}

function normLine(line) {
    if (line === undefined || line === null) {
        return null;
    }

    const text = String(line).trim();
    return text === "" ? null : text;
}

// قواعد الطلب الجماعي: نفس الدفعة ونفس الخط لكل الفحوصات
function getCommonBatchAndLine(items) {
    const batchIds = new Set();
    const lines = new Set();
    let withBatchId = 0;

    for (const item of items) {
        if (hasValue(item.batch_id)) {
            batchIds.add(Number(item.batch_id));
            withBatchId += 1;
        }

        const line = normLine(item.line);
        if (line) {
            lines.add(line);
        }
    }

    if (batchIds.size > 1) {
        throw new HttpError(
            400,
            "All inspections in a batch must use the same batch_id"
        );
    }

    if (withBatchId > 0 && withBatchId < items.length) {
        throw new HttpError(
            400,
            "Either all inspections or none must include batch_id"
        );
    }

    if (lines.size > 1) {
        throw new HttpError(
            400,
            "All inspections in a batch must use the same line"
        );
    }

    return {
        batchId: batchIds.size ? [...batchIds][0] : undefined,
        line: lines.size ? [...lines][0] : null
    };
}

module.exports = { hasValue, normLine, getCommonBatchAndLine };
