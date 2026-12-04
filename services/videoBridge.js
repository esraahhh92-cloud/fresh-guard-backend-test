const fs = require("node:fs/promises");
const path = require("node:path");
const { HttpError } = require("../utils/httpError");

const JOB_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function jobsDir() {
    return path.resolve(
        process.env.VIDEO_JOBS_DIR || path.join(__dirname, "..", "video-jobs")
    );
}

// المحول بين نتائج وسيط الفيديو والباكيند.
// في النسخة المنفصلة بيقرأ ملف JSON اسمه <job_id>.json.
// TODO: في المستودع المشترك استبدليه باستدعاء منطق scripts/bridge-video.js
// وخلي الشكل المرجّع زي الموصوف في README (قسم Video import).
async function getJob(jobId) {
    if (!JOB_ID_PATTERN.test(jobId)) {
        return null;
    }

    try {
        const text = await fs.readFile(
            path.join(jobsDir(), `${jobId}.json`),
            "utf8"
        );

        return JSON.parse(text);
    } catch (error) {
        if (error.code === "ENOENT") {
            return null;
        }

        if (error instanceof SyntaxError) {
            throw new HttpError(422, "Video job result is not valid JSON");
        }

        throw error;
    }
}

module.exports = { getJob };
