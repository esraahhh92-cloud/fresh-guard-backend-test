require("dotenv").config();

const express = require("express");
const multer = require("multer");

const { UPLOAD_DIR, PORT } = require("./config");
const ingestRoutes = require("./routes/ingest");
const cvRoutes = require("./routes/cv");
const events = require("./services/events");
const { getConfig } = require("./services/alertService");
const { removeUploadedFile } = require("./middleware/image");
const { HttpError } = require("./utils/httpError");

const app = express();

// قراءة بيانات JSON
app.use(express.json({ limit: "1mb" }));

// عرض الصور المرفوعة
app.use("/uploads", express.static(UPLOAD_DIR, {
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff")
}));

// الصفحة الرئيسية
app.get("/", (req, res) => {
    res.send("FreshGuard API is running!");
});

// فحص الصحة (لتجربة الموبايل)
app.get("/health", (req, res) => {
    res.json({ status: "ok", uptime: process.uptime() });
});

// ربط المسارات
app.use("/api/ingest", ingestRoutes);
app.use("/api/cv", cvRoutes);

// مسار غير موجود
app.use((req, res) => {
    res.status(404).json({ message: "Route not found" });
});

// معالج الأخطاء المركزي: بيحذف الصورة المرفوعة عند أي فشل
app.use((err, req, res, next) => {
    removeUploadedFile(req);

    if (res.headersSent) {
        return next(err);
    }

    let status = 500;
    let message = "Internal server error";

    if (err instanceof multer.MulterError) {
        status = 400;
        message = err.code === "LIMIT_FILE_SIZE"
            ? "Image is too large. Maximum size is 5MB."
            : err.message;
    } else if (err instanceof HttpError) {
        status = err.status;
        message = err.message;
    } else if (
        Number.isInteger(err.status) &&
        err.status >= 400 &&
        err.status < 500 &&
        err.expose
    ) {
        // أخطاء قراءة الطلب (مثل JSON غير صالح)
        status = err.status;
        message = err.message;
    } else {
        console.error(err);
    }

    res.status(status).json({ message });
});

// تشغيل الخادم مع بث الأحداث الحية
app.start = (port = PORT) => {
    getConfig(); // يوقف التشغيل فورًا لو إعدادات التنبيه غلط

    const server = app.listen(port);
    events.attach(server);

    return server;
};

// تصدير التطبيق للاختبارات
module.exports = app;

// تشغيل السيرفر عند تشغيل هذا الملف مباشرة
if (require.main === module) {
    const server = app.start(PORT);

    server.on("listening", () => {
        console.log(`Server running on port ${server.address().port}`);
    });
}
