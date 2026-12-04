// خطأ يحمل كود الحالة، ويتحول لرد JSON في معالج الأخطاء المركزي
class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.name = "HttpError";
        this.status = status;
    }
}

module.exports = { HttpError };
