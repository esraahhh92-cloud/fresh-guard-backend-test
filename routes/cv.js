const express = require("express");

const { analyze } = require("../controllers/analyzeController");
const { importVideo } = require("../controllers/videoImportController");
const { uploadToMemory, verifyImage } = require("../middleware/image");
const { validateVideoImport } = require("../middleware/validate");

const router = express.Router();

// تحليل صورة بدون حفظ
router.post("/analyze", uploadToMemory.single("image"), verifyImage, analyze);

// تحويل نتائج مهمة فيديو مكتملة إلى فحوصات
router.post("/video/:id/import", validateVideoImport, importVideo);

module.exports = router;
