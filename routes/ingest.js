const express = require("express");

const {
    createInspection,
    createBatch,
    openBatch,
    closeBatch
} = require("../controllers/ingestController");

const {
    validateInspection,
    validateBatch,
    validateOpenBatch,
    getInspectionValidationError
} = require("../middleware/validate");

const {
    uploadToDisk,
    verifyImage,
    cleanupOnAbort
} = require("../middleware/image");

const { HttpError } = require("../utils/httpError");

const router = express.Router();

function toNumberOrNaN(value) {
    return typeof value === "string" && value.trim() === ""
        ? Number.NaN
        : Number(value);
}

// الفورم بيبعت كل القيم كنص، فنحوّلها قبل التحقق
function prepareInspection(req, res, next) {
    req.body = req.body || {};
    const body = req.body;

    if (body.confidence !== undefined) {
        body.confidence = toNumberOrNaN(body.confidence);
    }

    if (body.needs_review === "true") {
        body.needs_review = true;
    } else if (body.needs_review === "false") {
        body.needs_review = false;
    }

    if (typeof body.batch_id === "string" && body.batch_id.trim() === "") {
        delete body.batch_id;
    } else if (body.batch_id !== undefined) {
        body.batch_id = Number(body.batch_id);
    }

    if (req.file) {
        body.image_url = `/uploads/${req.file.filename}`;
    }

    next();
}

// أي خطأ هنا بيروح لمعالج الأخطاء، وهو اللي بيحذف الصورة
function validateUploadedInspection(req, res, next) {
    const message = getInspectionValidationError(req.body);

    if (message) {
        return next(new HttpError(400, message));
    }

    next();
}

// فتح مجموعة جديدة (line اختياري)
router.post("/batches/open", validateOpenBatch, openBatch);

// قفل مجموعة
router.post("/batches/:id/close", closeBatch);

// استقبال فحص مع صورة
router.post(
    "/inspection",
    cleanupOnAbort,
    uploadToDisk.single("image"),
    verifyImage,
    prepareInspection,
    validateUploadedInspection,
    createInspection
);

// استقبال فحص JSON
router.post("/inspection-json", validateInspection, createInspection);

// استقبال مجموعة فحوصات
router.post("/inspections/batch", validateBatch, createBatch);

module.exports = router;
