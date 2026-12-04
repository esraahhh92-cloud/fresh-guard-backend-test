const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");
const {
    UPLOAD_DIR,
    MAX_IMAGE_BYTES,
    ALLOWED_IMAGE_TYPES
} = require("../config");
const { HttpError } = require("../utils/httpError");

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// فلتر أولي بالنوع المعلن، والفحص الحقيقي في verifyImage
function fileFilter(req, file, cb) {
    if (ALLOWED_IMAGE_TYPES[file.mimetype]) {
        cb(null, true);
    } else {
        cb(new HttpError(400, "Only JPG, PNG, and WEBP images are allowed"));
    }
}

const limits = { fileSize: MAX_IMAGE_BYTES };

// الاسم بدون امتداد، والامتداد يتحدد من محتوى الصورة الحقيقي
const uploadToDisk = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, UPLOAD_DIR),
        filename: (req, file, cb) => {
            cb(null, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}`);
        }
    }),
    limits,
    fileFilter
});

// للتحليل فقط: لا يُكتب شيء على القرص
const uploadToMemory = multer({
    storage: multer.memoryStorage(),
    limits,
    fileFilter
});

let fileTypeModule;

async function loadFileType() {
    fileTypeModule ??= await import("file-type");
    return fileTypeModule;
}

// حذف فوري (sync) حتى يكتمل الحذف قبل إرسال الرد
function removeUploadedFile(req) {
    if (req && req.file && req.file.path) {
        try {
            fs.unlinkSync(req.file.path);
        } catch {
            // الملف اتحذف قبل كده
        }
    }
}

// لو العميل قطع الاتصال قبل اكتمال الطلب
function cleanupOnAbort(req, res, next) {
    res.on("close", () => {
        if (!res.writableFinished) {
            removeUploadedFile(req);
        }
    });

    next();
}

// فحص محتوى الصورة الحقيقي (مش الامتداد ولا النوع المعلن)
async function verifyImage(req, res, next) {
    if (!req.file) {
        return next();
    }

    try {
        const fileType = await loadFileType();
        const detected = req.file.buffer
            ? await fileType.fileTypeFromBuffer(req.file.buffer)
            : await fileType.fileTypeFromFile(req.file.path);
        const extension = detected && ALLOWED_IMAGE_TYPES[detected.mime];

        if (!extension) {
            return next(new HttpError(
                400,
                "Invalid image content. Only JPG, PNG, and WEBP are allowed."
            ));
        }

        req.file.detectedMime = detected.mime;

        if (req.file.path) {
            const newName = `${req.file.filename}${extension}`;
            const newPath = path.join(req.file.destination, newName);

            await fs.promises.rename(req.file.path, newPath);
            req.file.filename = newName;
            req.file.path = newPath;
        }

        next();
    } catch (error) {
        next(error);
    }
}

module.exports = {
    uploadToDisk,
    uploadToMemory,
    verifyImage,
    removeUploadedFile,
    cleanupOnAbort
};
