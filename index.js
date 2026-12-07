const express = require("express");
const path = require("path");
const compression = require("compression");
const config = require("./config");
const { PORT } = config;
const { qrRoute, pairRoute } = require("./routes");
const { init, isConfigured, getSession } = require("./luka/sessionStore");
const app = express();
app.set("json spaces", 0);
app.disable("x-powered-by");

require("events").EventEmitter.defaultMaxListeners = 2000;

app.use(compression({ threshold: 1024 }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public"), {
    etag: true,
    lastModified: true,
    maxAge: "7d",
    setHeaders(res, filePath) {
        if (path.extname(filePath).toLowerCase() === ".html") {
            res.setHeader("Cache-Control", "no-cache");
        } else {
            res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
        }
    }
}));

app.get("/pair", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "pair.html"), { dotfiles: "allow" }, (err) => {
        if (err) res.status(500).send("Error serving page: " + err.message);
    });
});

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"), { dotfiles: "allow" }, (err) => {
        if (err) res.status(500).send("Error serving page: " + err.message);
    });
});

app.get("/qr", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "qr.html"), { dotfiles: "allow" }, (err) => {
        if (err) res.status(500).send("Error serving page: " + err.message);
    });
});
app.use("/qr", qrRoute);
app.use("/code", pairRoute);

app.get("/session/:id", async (req, res) => {
    if (!isConfigured()) {
        return res.status(503).send("No database configured on this server.");
    }
    try {
        const session = await getSession(req.params.id);
        if (!session) {
            return res.status(404).send("Session not found.");
        }
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.send(session);
    } catch (e) {
        res.status(500).send("Error retrieving session.");
    }
});

app.get("/health", (req, res) => {
    res.json({
        status: 200,
        success: true,
        service: "Gifted Session",
        storage: isConfigured() ? "database" : "inline-zlib",
        timestamp: new Date().toISOString(),
    });
});

const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Atassa Session Server listening on port ${PORT}`);
    // Keep database startup from delaying the HTTP listener or Render health checks.
    init(config).catch(err => console.error("Session storage initialization failed:", err.message));
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

module.exports = app;
