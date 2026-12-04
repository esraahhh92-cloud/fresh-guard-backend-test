const { HttpError } = require("../utils/httpError");
const { getCommonBatchAndLine, hasValue } = require("../utils/batchRules");
const {
    ALLOWED_STATUSES,
    MAX_BATCH_SIZE,
    MAX_TEXT_LENGTH
} = require("../config");

const REQUIRED_MESSAGE = "Missing or invalid required fields";
const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

// مسار داخلي من الخادم أو رابط http(s)
const IMAGE_URL_PATTERN = /^(\/uploads\/[\w.-]+|https?:\/\/\S+)$/;

function isOptionalString(value) {
    return value === undefined || value === null || typeof value === "string";
}

function isPositiveInteger(value) {
    return Number.isInteger(value) && value > 0;
}

function getInspectionValidationError(data) {
    const {
        product,
        status,
        confidence,
        needs_review,
        size_category,
        model_version,
        image_url,
        batch_id,
        line
    } = data || {};

    if (
        typeof product !== "string" ||
        !product.trim() ||
        typeof status !== "string" ||
        !status.trim() ||
        confidence === undefined ||
        confidence === null
    ) {
        return REQUIRED_MESSAGE;
    }

    if (product.length > MAX_TEXT_LENGTH) {
        return `product must be at most ${MAX_TEXT_LENGTH} characters`;
    }

    if (!ALLOWED_STATUSES.includes(status)) {
        return `status must be one of: ${ALLOWED_STATUSES.join(", ")}`;
    }

    if (
        typeof confidence !== "number" ||
        !Number.isFinite(confidence) ||
        confidence < 0 ||
        confidence > 1
    ) {
        return "Confidence must be a number between 0 and 1";
    }

    if (
        needs_review !== undefined &&
        needs_review !== null &&
        typeof needs_review !== "boolean"
    ) {
        return "needs_review must be true or false";
    }

    if (!isOptionalString(size_category)) {
        return "size_category must be a string";
    }

    if (!isOptionalString(model_version)) {
        return "model_version must be a string";
    }

    if (
        (size_category && size_category.length > MAX_TEXT_LENGTH) ||
        (model_version && model_version.length > MAX_TEXT_LENGTH)
    ) {
        return `size_category and model_version must be at most ${MAX_TEXT_LENGTH} characters`;
    }

    if (!isOptionalString(image_url)) {
        return "image_url must be a string";
    }

    if (image_url && !IMAGE_URL_PATTERN.test(image_url)) {
        return "image_url must be an /uploads/ path or an http(s) URL";
    }

    if (!isOptionalString(line)) {
        return "line must be a string";
    }

    if (line && line.trim().length > 50) {
        return "line must be at most 50 characters";
    }

    if (
        batch_id !== undefined &&
        batch_id !== null &&
        batch_id !== "" &&
        !isPositiveInteger(batch_id)
    ) {
        return "batch_id must be a positive integer";
    }

    return null;
}

function validateInspection(req, res, next) {
    const message = getInspectionValidationError(req.body);

    if (message) {
        return next(new HttpError(400, message));
    }

    next();
}

function validateBatch(req, res, next) {
    const inspections = req.body && req.body.inspections;

    if (!Array.isArray(inspections) || inspections.length === 0) {
        return next(new HttpError(400, "inspections must be a non-empty array"));
    }

    if (inspections.length > MAX_BATCH_SIZE) {
        return next(new HttpError(
            400,
            `inspections cannot contain more than ${MAX_BATCH_SIZE} items`
        ));
    }

    for (let index = 0; index < inspections.length; index += 1) {
        const item = inspections[index];

        if (!item || typeof item !== "object" || Array.isArray(item)) {
            return next(new HttpError(
                400,
                `Invalid inspection data at index ${index}`
            ));
        }

        const message = getInspectionValidationError(item);

        if (message) {
            return next(new HttpError(
                400,
                message === REQUIRED_MESSAGE
                    ? `Invalid inspection data at index ${index}`
                    : `Inspection ${index}: ${message}`
            ));
        }
    }

    // نفس القاعدة بتتفحص تاني داخل الكنترولر (دفاع مزدوج)
    try {
        getCommonBatchAndLine(inspections);
    } catch (error) {
        return next(error);
    }

    next();
}

function validateOpenBatch(req, res, next) {
    const line = req.body && req.body.line;

    if (
        line !== undefined &&
        line !== null &&
        (typeof line !== "string" || line.trim().length > 50)
    ) {
        return next(new HttpError(
            400,
            "line must be a string of at most 50 characters"
        ));
    }

    next();
}

function validateVideoImport(req, res, next) {
    if (!JOB_ID_PATTERN.test(req.params.id)) {
        return next(new HttpError(400, "Invalid video job ID"));
    }

    const batchId = req.body && req.body.batch_id;

    if (hasValue(batchId) && !isPositiveInteger(batchId)) {
        return next(new HttpError(400, "batch_id must be a positive integer"));
    }

    next();
}

module.exports = {
    validateInspection,
    validateBatch,
    validateOpenBatch,
    validateVideoImport,
    getInspectionValidationError
};
