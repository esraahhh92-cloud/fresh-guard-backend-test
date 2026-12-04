// خدمة موديل وهمية للاختبار: node scripts/mock-ai.js
// الأوضاع: ok | error | invalid | slow
const http = require("node:http");

function startMockAi({ port = 0, mode = "ok", delayMs = 5000 } = {}) {
    const state = { mode, delayMs, requests: 0 };

    const server = http.createServer((req, res) => {
        state.requests += 1;
        req.resume();

        req.on("end", () => {
            const respond = () => {
                if (state.mode === "error") {
                    res.writeHead(500, { "Content-Type": "application/json" });
                    return res.end(JSON.stringify({ message: "model crashed" }));
                }

                if (state.mode === "invalid") {
                    res.writeHead(200, { "Content-Type": "text/plain" });
                    return res.end("this is not json");
                }

                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({
                    product: "Tomato",
                    status: "good",
                    confidence: 0.93,
                    size_category: "medium",
                    model_version: "mock-v1"
                }));
            };

            if (state.mode === "slow") {
                setTimeout(respond, state.delayMs).unref();
            } else {
                respond();
            }
        });
    });

    return new Promise((resolve) => {
        server.listen(port, "127.0.0.1", () => {
            resolve({
                server,
                state,
                url: `http://127.0.0.1:${server.address().port}/analyze`,
                close: () => new Promise((done) => {
                    server.closeAllConnections();
                    server.close(done);
                })
            });
        });
    });
}

if (require.main === module) {
    startMockAi({
        port: Number(process.env.MOCK_AI_PORT) || 4010,
        mode: process.env.MOCK_AI_MODE || "ok"
    }).then(({ url, state }) => {
        console.log(`Mock AI listening at ${url} (mode: ${state.mode})`);
    });
}

module.exports = { startMockAi };
