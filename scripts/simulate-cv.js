require("dotenv").config();

const { GOOD, DEFECTIVE } = require("../config");

// ملحوظة: السكريبت بيكتب في القاعدة اللي شغال عليها الخادم (فحوصات ودفعة جديدة)
const API_URL = process.env.API_URL || "http://localhost:3000/api/ingest";
const SIM_LINE = process.env.SIM_LINE || undefined;
const productTypes = ["Tomato", "Orange", "Apple", "Banana", "Grape"];
const sizeCategories = ["small", "medium", "large"];

function getSimulationConfig() {
    const minimumInspections = Number(
        process.env.MIN_INSPECTIONS_FOR_DEFECT_RATE || 50
    );
    const defectRateThreshold = Number(
        process.env.DEFECT_RATE_THRESHOLD || 0.2
    );

    if (!Number.isInteger(minimumInspections) || minimumInspections < 1) {
        throw new Error(
            "MIN_INSPECTIONS_FOR_DEFECT_RATE must be a positive integer"
        );
    }

    if (
        !Number.isFinite(defectRateThreshold) ||
        defectRateThreshold < 0 ||
        defectRateThreshold > 1
    ) {
        throw new Error("DEFECT_RATE_THRESHOLD must be a number between 0 and 1");
    }

    return {
        minimumInspections,
        defectCount: Math.min(
            minimumInspections,
            Math.floor(minimumInspections * defectRateThreshold) + 1
        )
    };
}

async function postJson(path, body) {
    let response;

    try {
        response = await fetch(`${API_URL}${path}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(10000)
        });
    } catch (error) {
        const code = error.cause && error.cause.code;

        throw new Error(
            code === "ECONNREFUSED"
                ? `Cannot reach the server at ${API_URL}. Is it running?`
                : `${error.message}${code ? ` (${code})` : ""}`
        );
    }

    const text = await response.text();
    let result = {};

    try {
        result = text ? JSON.parse(text) : {};
    } catch {
        // الرد مش JSON (مثلًا صفحة خطأ من وسيط)
    }

    if (!response.ok) {
        throw new Error(
            result.message || `Request failed with status ${response.status}`
        );
    }

    return result;
}

async function simulateCV() {
    const { minimumInspections, defectCount } = getSimulationConfig();
    const batch = await postJson("/batches/open", SIM_LINE ? { line: SIM_LINE } : {});

    console.log(
        `Simulating ${minimumInspections} inspections in batch ${batch.batchId} ` +
        `(${defectCount} defective)...`
    );

    try {
        for (let index = 0; index < minimumInspections; index += 1) {
            const defective = index >= minimumInspections - defectCount;
            const inspection = {
                product: productTypes[index % productTypes.length],
                status: defective ? DEFECTIVE : GOOD,
                confidence: defective ? 0.65 : 0.95,
                size_category: sizeCategories[index % sizeCategories.length],
                needs_review: defective,
                model_version: "freshguard-cv-v1",
                batch_id: batch.batchId
            };

            if (SIM_LINE) {
                inspection.line = SIM_LINE;
            }

            const result = await postJson("/inspection-json", inspection);

            console.log(
                `${index + 1}/${minimumInspections}: ${inspection.product} ` +
                `(${inspection.status})${result.alert ? " - ALERT" : ""}`
            );
        }
    } finally {
        // فشل القفل ما يخفيش الخطأ الأصلي
        await postJson(`/batches/${batch.batchId}/close`, {}).catch((error) => {
            console.error("Could not close batch:", error.message);
        });
    }

    console.log("CV simulation finished.");
}

simulateCV().catch((error) => {
    console.error("CV simulation failed:", error.message);
    process.exitCode = 1;
});
