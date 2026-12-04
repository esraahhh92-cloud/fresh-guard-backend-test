const { HttpError } = require("../utils/httpError");

// POST /api/cv/analyze
// يرسل الصورة لخدمة الموديل ويرجّع النتيجة كما هي، ولا يحفظ شيئًا في القاعدة.
// TODO: في المستودع المشترك الطلب ده موجود عند عبدالرحمن، فانقلي الاختبارات بس
// (test/analyze.test.js) وعدّلي اسم متغير البيئة وشكل الرد حسب الموجود.
async function analyze(req, res) {
    if (!req.file) {
        throw new HttpError(400, "Image file is required (field name: image)");
    }

    const serviceUrl = process.env.AI_SERVICE_URL;

    if (!serviceUrl) {
        throw new HttpError(503, "AI service is not configured");
    }

    const timeoutMs = Number(process.env.AI_TIMEOUT_MS) || 10000;
    const form = new FormData();

    form.append(
        "image",
        new Blob([req.file.buffer], { type: req.file.detectedMime }),
        "image"
    );

    let response;

    try {
        response = await fetch(serviceUrl, {
            method: "POST",
            body: form,
            signal: AbortSignal.timeout(timeoutMs)
        });
    } catch (error) {
        if (error.name === "TimeoutError" || error.name === "AbortError") {
            throw new HttpError(504, "AI service timed out");
        }

        throw new HttpError(502, "AI service is unavailable");
    }

    if (!response.ok) {
        throw new HttpError(502, "AI service failed to analyze the image");
    }

    let analysis;

    try {
        analysis = await response.json();
    } catch {
        throw new HttpError(502, "AI service returned an invalid response");
    }

    res.json({ analysis });
}

module.exports = { analyze };
