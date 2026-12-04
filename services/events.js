const { WebSocketServer, WebSocket } = require("ws");

let wss = null;

// ws://HOST:PORT/events
function attach(server) {
    wss = new WebSocketServer({ server, path: "/events" });
    return wss;
}

function broadcast(event, data) {
    if (!wss) {
        return;
    }

    const message = JSON.stringify({
        event,
        data,
        at: new Date().toISOString()
    });

    for (const client of wss.clients) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    }
}

function close() {
    if (!wss) {
        return;
    }

    for (const client of wss.clients) {
        client.terminate();
    }

    wss.close();
    wss = null;
}

module.exports = { attach, broadcast, close };
