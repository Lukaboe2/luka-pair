const { giftedId, removeFile } = require('../luka');
const { SESSION_PREFIX, GC_JID, BOT_REPO, WA_CHANNEL, MSG_FOOTER } = require('../config');
const { isConfigured, saveSession } = require('../luka/sessionStore');
const zlib = require('zlib');
const express = require('express');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const { sendButtons } = require('gifted-btns');
const {
    default: giftedConnect,
    useMultiFileAuthState,
    delay,
    fetchLatestBaileysVersion,
    makeCacheableSignalKeyStore,
    Browsers
} = require('@whiskeysockets/baileys');

const router = express.Router();
const sessionDir = path.join(__dirname, 'session');

router.get('/', async (req, res) => {
    const id = giftedId();
    const num = String(req.query.number || '').replace(/\D/g, '');
    const sessionType = String(req.query.type || 'short').toLowerCase() === 'long' ? 'long' : 'short';
    const authDir = path.join(sessionDir, id);
    const logger = pino({ level: 'silent' });
    let responseSent = false;
    let pairingCodeSent = false;
    let reconnecting = false;
    let finished = false;
    let sessionProcessing = false;
    let socket = null;
    let reconnectCount = 0;
    const MAX_RECONNECTS = 12;

    const sendHttp = (status, body) => {
        if (!responseSent && !res.headersSent && !res.destroyed) {
            responseSent = true;
            res.status(status).json(body);
        }
    };

    async function cleanup() {
        if (finished) return;
        finished = true;
        try { if (socket?.ws && socket.ws.readyState !== 3) socket.ws.close(); } catch (_) {}
        try { await removeFile(authDir); } catch (_) {}
    }

    async function deliverSession(sock) {
        if (sessionProcessing || finished) return;
        sessionProcessing = true;
        try {
            // Wait for Baileys to persist the registered credentials before reading them.
            let sessionData = null;
            for (let i = 0; i < 30 && !sessionData; i++) {
                try {
                    const credsPath = path.join(authDir, 'creds.json');
                    if (fs.existsSync(credsPath)) {
                        const data = fs.readFileSync(credsPath);
                        if (data.length > 50) {
                            const creds = JSON.parse(data.toString('utf8'));
                            if (creds.registered) sessionData = data;
                        }
                    }
                } catch (_) {}
                if (!sessionData) await delay(2000);
            }

            if (!sessionData) {
                console.error(`[pair:${id}] Connection opened but registered creds were not saved.`);
                return;
            }

            const fullSession = SESSION_PREFIX + zlib.gzipSync(sessionData).toString('base64');
            let sessionText = fullSession;

            if (sessionType === 'short' && isConfigured()) {
                const shortId = await saveSession(fullSession);
                sessionText = `${SESSION_PREFIX}${shortId}`;
            }

            const buttons = [
                { name: 'cta_copy', buttonParamsJson: JSON.stringify({ display_text: 'Copy Session', copy_code: sessionText }) },
                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Visit Bot Repo', url: BOT_REPO }) },
                { name: 'cta_url', buttonParamsJson: JSON.stringify({ display_text: 'Join WaChannel', url: WA_CHANNEL }) }
            ];

            const jid = sock.user?.id;
            if (!jid) throw new Error('WhatsApp connected but user JID is missing');

            let sent = false;
            for (let attempt = 1; attempt <= 5 && !sent; attempt++) {
                try {
                    await sendButtons(sock, jid, {
                        title: '',
                        text: `*SESSION ID ✅*\n\n${sessionText}`,
                        footer: MSG_FOOTER,
                        buttons
                    });
                    sent = true;
                    console.log(`[pair:${id}] Session delivered successfully.`);
                } catch (err) {
                    console.error(`[pair:${id}] Session send attempt ${attempt} failed: ${err.message}`);
                    if (attempt < 5) await delay(3000);
                }
            }
            if (!sent) throw new Error('Could not send session to the linked WhatsApp account');
        } catch (err) {
            console.error(`[pair:${id}] Session processing failed: ${err.stack || err.message}`);
        } finally {
            await delay(1500);
            await cleanup();
        }
    }

    async function startSocket() {
        if (finished) return;
        let state, saveCreds;
        try {
            ({ state, saveCreds } = await useMultiFileAuthState(authDir));
            const { version } = await fetchLatestBaileysVersion();
            const sock = giftedConnect({
                version,
                auth: {
                    creds: state.creds,
                    keys: makeCacheableSignalKeyStore(state.keys, logger)
                },
                printQRInTerminal: false,
                logger,
                browser: Browsers.macOS('Safari'),
                syncFullHistory: false,
                generateHighQualityLinkPreview: true,
                shouldIgnoreJid: jid => !!jid?.endsWith('@g.us'),
                getMessage: async () => undefined,
                markOnlineOnConnect: true,
                connectTimeoutMs: 60000,
                keepAliveIntervalMs: 30000
            });
            socket = sock;

            sock.ev.on('creds.update', () => {
                saveCreds().catch(err => console.error(`[pair:${id}] Credential save failed: ${err.message}`));
            });

            sock.ev.on('connection.update', async update => {
                const { connection, lastDisconnect } = update;
                const statusCode = lastDisconnect?.error?.output?.statusCode;

                if (connection === 'open') {
                    console.log(`[pair:${id}] WhatsApp connection opened.`);
                    try { if (GC_JID) await sock.groupAcceptInvite(GC_JID); } catch (err) {
                        console.log(`[pair:${id}] Optional group join skipped: ${err.message}`);
                    }
                    await deliverSession(sock);
                    return;
                }

                if (connection === 'close' && !finished) {
                    console.log(`[pair:${id}] Connection closed. Status: ${statusCode || 'unknown'}`);
                    if (statusCode === 401 || reconnectCount >= MAX_RECONNECTS) {
                        sendHttp(400, { code: 'Pairing failed. Please request a new code.' });
                        await cleanup();
                        return;
                    }
                    if (reconnecting) return;
                    reconnecting = true;
                    reconnectCount++;
                    try {
                        // 515 is WhatsApp's normal restart-required response after pairing.
                        await delay(statusCode === 515 ? 1500 : 4000);
                        await startSocket();
                    } catch (err) {
                        console.error(`[pair:${id}] Reconnect failed: ${err.message}`);
                        sendHttp(500, { code: 'Connection failed. Please try again.' });
                        await cleanup();
                    } finally {
                        reconnecting = false;
                    }
                }
            });

            if (!state.creds.registered && !pairingCodeSent) {
                await delay(1500);
                const code = await sock.requestPairingCode(num);
                pairingCodeSent = true;
                console.log(`[pair:${id}] Pairing code generated.`);
                sendHttp(200, {
                    code,
                    fallback: sessionType === 'short' && !isConfigured()
                });
            } else if (state.creds.registered) {
                console.log(`[pair:${id}] Registered credentials found; waiting for connection.`);
            }
        } catch (err) {
            console.error(`[pair:${id}] Socket startup failed: ${err.stack || err.message}`);
            if (!pairingCodeSent) sendHttp(500, { code: 'Failed to generate pairing code. Check server logs.' });
            await cleanup();
        }
    }

    if (num.length < 10 || num.length > 15) {
        return res.status(400).json({ code: 'Enter a valid phone number.' });
    }

    try {
        await startSocket();
    } catch (err) {
        console.error(`[pair:${id}] Pair route failed: ${err.message}`);
        sendHttp(500, { code: 'Pairing service error.' });
        await cleanup();
    }
});

module.exports = router;
