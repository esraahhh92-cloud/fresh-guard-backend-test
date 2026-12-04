const db = require("../database/db");
const { DEFECTIVE } = require("../config");

function readFraction(name, defaultValue) {
    const rawValue = process.env[name];
    const value = rawValue === undefined || rawValue.trim() === ""
        ? defaultValue
        : Number(rawValue);

    if (!Number.isFinite(value) || value < 0 || value > 1) {
        throw new Error(`${name} must be a number between 0 and 1`);
    }

    return value;
}

function readMinimumInspections() {
    const rawValue = process.env.MIN_INSPECTIONS_FOR_DEFECT_RATE;
    const value = rawValue === undefined || rawValue.trim() === ""
        ? 50
        : Number(rawValue);

    if (!Number.isInteger(value) || value < 1) {
        throw new Error("MIN_INSPECTIONS_FOR_DEFECT_RATE must be a positive integer");
    }

    return value;
}

// تُقرأ في كل استدعاء ليتغير السلوك مع تغيير البيئة (الاختبارات)،
// وتُستدعى مرة عند تشغيل الخادم لإيقافه فورًا لو القيم غلط.
// TODO: العتبة 0.8 مؤقتة لحد تأكيد فريق الذكاء الاصطناعي لمعنى درجة الثقة
function getConfig() {
    return {
        confidenceThreshold: readFraction("ALERT_THRESHOLD", 0.8),
        defectRateThreshold: readFraction("DEFECT_RATE_THRESHOLD", 0.2),
        minimumInspections: readMinimumInspections()
    };
}

// يجب استدعاؤها بعد إدخال الفحص داخل نفس المعاملة
function checkAlert(inspection, inspectionId, batchId) {
    const {
        confidenceThreshold,
        defectRateThreshold,
        minimumInspections
    } = getConfig();

    // IS تعمل مع NULL ومع الأرقام
    const stats = db.prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status = ? THEN 1 ELSE 0 END) AS defective
        FROM inspections
        WHERE batch_id IS ?
    `).get(DEFECTIVE, batchId ?? null);

    const currentCount = stats.total;
    const currentDefectiveCount = stats.defective || 0;
    const previousCount = currentCount - 1;
    const previousDefectiveCount =
        currentDefectiveCount - (inspection.status === DEFECTIVE ? 1 : 0);
    const currentDefectRate = currentCount > 0
        ? currentDefectiveCount / currentCount
        : 0;
    const previousDefectRate = previousCount > 0
        ? previousDefectiveCount / previousCount
        : 0;

    // تنبيه واحد فقط لحظة تجاوز الحد
    const defectRateAlert =
        currentCount >= minimumInspections &&
        currentDefectRate > defectRateThreshold &&
        (
            previousCount < minimumInspections ||
            previousDefectRate <= defectRateThreshold
        );

    const messages = [];

    // قرار تصميم: كل فحص تالف يحتاج مراجعة (اسألي عبدالرحمن لو عايزين غير كده)
    if (
        inspection.needs_review === true ||
        inspection.confidence < confidenceThreshold ||
        inspection.status === DEFECTIVE
    ) {
        messages.push("Inspection needs review");
    }

    if (defectRateAlert) {
        messages.push(
            `Defective rate exceeded threshold (${(currentDefectRate * 100).toFixed(1)}%)`
        );
    }

    if (messages.length === 0) {
        return {
            alert: false,
            created: false,
            message: "No alert needed"
        };
    }

    const message = messages.join("; ");
    const result = db.prepare(`
        INSERT OR IGNORE INTO alerts (inspection_id, message)
        VALUES (?, ?)
    `).run(inspectionId, message);

    if (result.changes > 0) {
        return { alert: true, created: true, message };
    }

    // التنبيه موجود فعلًا، فنقول alert=true بدل ما نضلل
    return {
        alert: true,
        created: false,
        duplicate: true,
        message: "Alert already exists"
    };
}

module.exports = { checkAlert, getConfig };
