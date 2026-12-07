const { 
    giftedId,
    removeFile
} = require('../luka');
const { SESSION_PREFIX, GC_JID, BOT_REPO, WA_CHANNEL, MSG_FOOTER } = require('../config');
const { isConfigured, saveSession } = require('../luka/sessionStore');
const QRCode = require('qrcode');
const express = require('express');
const zlib = require('zlib');
const path = require('path');
const fs = require('fs');
let router = express.Router();

const sessionDir = path.join(__dirname, "session");

router.get('/session', async (req, res) => {
    const pino = require("pino");
    const { sendButtons } = require('gifted-btns');
    const {
        default: giftedConnect,
        useMultiFileAuthState,
        Browsers,
        delay,
        fetchLatestBaileysVersion
    } = require("@whiskeysockets/baileys");
    const id = giftedId();
    const sessionType = (req.query.type || 'short').toLowerCase();
    let responseSent = false;
    let sessionCleanedUp = false;

    async function cleanUpSession() {
        if (!sessionCleanedUp) {
            await removeFile(path.join(sessionDir, id));
            sessionCleanedUp = true;
        }
    }

    async function GIFTED_QR_CODE() {
        const { version } = await fetchLatestBaileysVersion();
       // console.log(version);
        const { state, saveCreds } = await useMultiFileAuthState(path.join(sessionDir, id));
        try {
            let Gifted = giftedConnect({
                version,
                auth: state,
                printQRInTerminal: false,
                logger: pino({ level: "silent" }),
                browser: Browsers.macOS("Desktop"),
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000
            });

            Gifted.ev.on('creds.update', saveCreds);
            Gifted.ev.on("connection.update", async (s) => {
                const { connection, lastDisconnect, qr } = s;

                if (qr && !responseSent) {
                    const qrImage = await QRCode.toDataURL(qr);
                    if (!res.headersSent) {
                        res.send(`
                            <!DOCTYPE html>
                            <html>
                            <head>
                                <title>ATASSA-MD | QR CODE</title>
                                <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
                                <style>
                                    * { box-sizing: border-box; }
                                    body {
                                        display:flex; justify-content:center; align-items:center;
                                        min-height:100vh; margin:0; padding:24px;
                                        background: radial-gradient(circle at 15% 15%, rgba(168,85,247,.24), transparent 34%),
                                                    radial-gradient(circle at 85% 80%, rgba(124,58,237,.20), transparent 36%),
                                                    linear-gradient(135deg,#090611,#151024 55%,#090611);
                                        font-family: Inter, Arial, sans-serif; color:#fff; text-align:center;
                                        overflow-x:hidden;
                                    }
                                    body::before, body::after {
                                        content:""; position:fixed; width:240px; height:240px; border-radius:50%;
                                        filter:blur(70px); opacity:.28; pointer-events:none; z-index:0;
                                    }
                                    body::before { background:#a855f7; top:-90px; left:-70px; }
                                    body::after { background:#6d28d9; right:-90px; bottom:-100px; }
                                    .container {
                                        position:relative; z-index:1; width:100%; max-width:430px;
                                        padding:34px 25px 28px; border-radius:28px;
                                        background:rgba(255,255,255,.075);
                                        border:1px solid rgba(216,180,254,.25);
                                        box-shadow:0 24px 70px rgba(0,0,0,.48), inset 0 1px 0 rgba(255,255,255,.12);
                                        backdrop-filter:blur(22px); -webkit-backdrop-filter:blur(22px);
                                    }
                                    .qr-container { position:relative; margin:28px auto 22px; width:280px; height:280px; display:flex; justify-content:center; align-items:center; }
                                    .qr-code {
                                        width:260px; height:260px; padding:12px; background:#fff; border-radius:22px;
                                        border:1px solid rgba(255,255,255,.9);
                                        box-shadow:0 0 0 1px rgba(192,132,252,.5), 0 0 28px rgba(168,85,247,.42), 0 18px 45px rgba(0,0,0,.35);
                                    }
                                    .qr-code img { display:block; width:100%; height:100%; border-radius:12px; }
                                    h1 { color:#fff; margin:0 0 10px; font-size:26px; letter-spacing:1.5px; font-weight:850; text-shadow:0 0 22px rgba(192,132,252,.55); }
                                    p { color:#d8cfe8; margin:18px 0; font-size:15px; line-height:1.6; }
                                    .back-btn {
                                        display:inline-flex; align-items:center; justify-content:center; min-width:150px;
                                        padding:13px 28px; margin-top:10px; border-radius:15px;
                                        background:linear-gradient(135deg,#a855f7,#7e22ce); color:#fff;
                                        text-decoration:none; font-weight:750; border:1px solid rgba(255,255,255,.22);
                                        box-shadow:0 8px 24px rgba(126,34,206,.35); transition:transform .2s,box-shadow .2s;
                                    }
                                    .back-btn:hover { transform:translateY(-3px); box-shadow:0 12px 30px rgba(168,85,247,.48); }
                                    .pulse { animation:pulse 2s infinite; }
                                    @keyframes pulse { 0%,100% { box-shadow:0 0 0 0 rgba(168,85,247,.38),0 0 28px rgba(168,85,247,.42); } 70% { box-shadow:0 0 0 14px rgba(168,85,247,0),0 0 34px rgba(168,85,247,.55); } }
                                    @media(max-width:480px) {
                                        body { padding:16px; }
                                        .container { padding:30px 17px 24px; border-radius:24px; }
                                        .qr-container { width:250px; height:250px; }
                                        .qr-code { width:225px; height:225px; }
                                        h1 { font-size:23px; }
                                    }
                                    @media(prefers-reduced-motion:reduce) { .pulse { animation:none; } *,*::before,*::after { transition:none!important; } }
                                </style>
                            </head>
                            <body>
                                <div class="container">
                                    ${(sessionType === 'short' && !isConfigured()) ? `
                                    <div style="margin-bottom:18px;padding:12px 16px;border-radius:12px;border:1px solid rgba(96,165,250,0.3);background:rgba(30,58,138,0.25);display:flex;align-items:flex-start;gap:10px;text-align:left;">
                                        <span style="font-size:1rem;margin-top:1px;flex-shrink:0;">ℹ️</span>
                                        <p style="margin:0;font-size:0.78rem;color:#93c5fd;line-height:1.5;">Session store is not configured &mdash; automatically switched to <strong>Long session</strong>.</p>
                                    </div>` : ''}
                                    <h1>ATASSA QR CODE</h1>
                                    <div class="qr-container">
                                        <div class="qr-code pulse">
                                            <img src="${qrImage}" alt="QR Code"/>
                                        </div>
                                    </div>
                                    <p>Scan this QR code with your phone to connect</p>
                                    <a href="./" class="back-btn">Back</a>
                                </div>
                                <script>
                                    document.querySelector('.back-btn').addEventListener('mousedown', function(e) {
                                        this.style.transform = 'translateY(1px)';
                                        this.style.boxShadow = '0 2px 10px rgba(0,0,0,0.2)';
                                    });
                                    document.querySelector('.back-btn').addEventListener('mouseup', function(e) {
                                        this.style.transform = 'translateY(-2px)';
                                        this.style.boxShadow = '0 6px 20px rgba(0,0,0,0.3)';
                                    });
                                </script>
                            </body>
                            </html>
                        `);
                        responseSent = true;
                    }
                }

                if (connection === "open") {
                    try {
                        await Gifted.groupAcceptInvite(GC_JID);
                    } catch (e) {
                        console.log("Group join error:", e.message);
                    }

                    await delay(10000);

                    let sessionData = null;
                    let attempts = 0;
                    const maxAttempts = 10;

                    while (attempts < maxAttempts && !sessionData) {
                        try {
                            const credsPath = path.join(sessionDir, id, "creds.json");
                            if (fs.existsSync(credsPath)) {
                                const data = fs.readFileSync(credsPath);
                                if (data && data.length > 100) {
                                    sessionData = data;
                                    break;
                                }
                            }
                            await delay(2000);
                            attempts++;
                        } catch (readError) {
                            console.error("Read error:", readError);
                            await delay(2000);
                            attempts++;
                        }
                    }

                    if (!sessionData) {
                        await cleanUpSession();
                        return;
                    }

                    try {
                        let compressedData = zlib.gzipSync(sessionData);
                        let b64data = compressedData.toString('base64');
                        const fullSession = SESSION_PREFIX + b64data;

                        let msgText, msgButtons;
                        if (isConfigured() && sessionType === 'short') {
                            const shortId = await saveSession(fullSession);
                            const shortSession = `${SESSION_PREFIX}${shortId}`;
                            msgText = `*SESSION ID ✅*\n\n${shortSession}`;
                            msgButtons = [
                                { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copy Session', copy_code: shortSession }) },
                                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Visit Bot Repo', url: BOT_REPO }) },
                                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Join WaChannel', url: WA_CHANNEL }) }
                            ];
                        } else {
                            msgText = `*SESSION ID ✅*\n\n${fullSession}`;
                            msgButtons = [
                                { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copy Session', copy_code: fullSession }) },
                                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Visit Bot Repo', url: BOT_REPO }) },
                                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Join WaChannel', url: WA_CHANNEL }) }
                            ];
                        }

                        await sendButtons(Gifted, Gifted.user.id, {
                            title: '',
                            text: msgText,
                            footer: MSG_FOOTER,
                            buttons: msgButtons
                        });

                        await delay(2000);
                        await Gifted.ws.close();
                    } catch (sendError) {
                        console.error("Error sending session:", sendError);
                    } finally {
                        await cleanUpSession();
                    }

                } else if (connection === "close" && lastDisconnect && lastDisconnect.error && lastDisconnect.error.output?.statusCode != 401) {
                    await delay(10000);
                    GIFTED_QR_CODE();
                }
            });
        } catch (err) {
            console.error("Main error:", err);
            if (!responseSent) {
                res.status(500).json({ code: "QR Service is Currently Unavailable" });
                responseSent = true;
            }
            await cleanUpSession();
        }
    }

    try {
        await GIFTED_QR_CODE();
    } catch (finalError) {
        console.error("Final error:", finalError);
        await cleanUpSession();
        if (!responseSent) {
            res.status(500).json({ code: "Service Error" });
        }
    }
});

module.exports = router;
