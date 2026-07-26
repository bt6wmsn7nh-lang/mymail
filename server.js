require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const nodemailer = require("nodemailer");
const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const { google } = require("googleapis");
const path = require("path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const GOOGLE_REDIRECT_URI =
  process.env.GOOGLE_REDIRECT_URI || `${BASE_URL}/auth/google/callback`;

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(
  session({
    name: "mymail.sid",
    secret: process.env.SESSION_SECRET || "development-only-change-me",
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);
app.use(express.static(path.join(__dirname, "public")));

const PROVIDERS = {
  yahoo: {
    label: "Yahoo",
    imap: { host: "imap.mail.yahoo.com", port: 993, secure: true },
    smtp: { host: "smtp.mail.yahoo.com", port: 465, secure: true }
  },
  icloud: {
    label: "iCloud",
    imap: { host: "imap.mail.me.com", port: 993, secure: true },
    smtp: { host: "smtp.mail.me.com", port: 587, secure: false }
  },
  outlook: {
    label: "Outlook / Microsoft",
    imap: { host: "outlook.office365.com", port: 993, secure: true },
    smtp: { host: "smtp.office365.com", port: 587, secure: false }
  },
  rambler: {
    label: "Rambler",
    imap: { host: "imap.rambler.ru", port: 993, secure: true },
    smtp: { host: "smtp.rambler.ru", port: 465, secure: true }
  }
};

function requireConnected(req, res, next) {
  if (!req.session.account) {
    return res.status(401).json({ error: "Connect an email account first." });
  }
  next();
}

function googleOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI
  );
}

function encodeBase64Url(value) {
  return Buffer.from(value)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function decodeBase64Url(value = "") {
  value = value.replace(/-/g, "+").replace(/_/g, "/");
  while (value.length % 4) value += "=";
  return Buffer.from(value, "base64").toString("utf8");
}

function gmailHeader(headers = [], name) {
  return headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || "";
}

function findTextPart(payload) {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  for (const part of payload.parts || []) {
    const text = findTextPart(part);
    if (text) return text;
  }
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  return "";
}

app.get("/api/config", (req, res) => {
  res.json({
    customDomain: process.env.CUSTOM_DOMAIN || "mymail.com",
    gmailConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    ),
    providers: Object.entries(PROVIDERS).map(([id, value]) => ({
      id,
      label: value.label
    }))
  });
});

app.get("/api/session", (req, res) => {
  const account = req.session.account;
  res.json({
    connected: Boolean(account),
    account: account
      ? {
          type: account.type,
          provider: account.provider,
          email: account.email
        }
      : null
  });
});

app.get("/auth/google", (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return res.status(500).send("Google OAuth is not configured in .env.");
  }

  const client = googleOAuthClient();
  const url = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/userinfo.email"
    ]
  });
  res.redirect(url);
});

app.get("/auth/google/callback", async (req, res) => {
  try {
    if (!req.query.code) throw new Error("Missing OAuth authorization code.");
    const client = googleOAuthClient();
    const { tokens } = await client.getToken(String(req.query.code));
    client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const profile = await oauth2.userinfo.get();

    req.session.account = {
      type: "gmail",
      provider: "gmail",
      email: profile.data.email,
      tokens
    };
    res.redirect("/?connected=gmail");
  } catch (error) {
    console.error(error);
    res.redirect("/?error=" + encodeURIComponent(error.message));
  }
});

app.post("/api/connect/imap", async (req, res) => {
  const { provider, email, password, custom } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: "Email and app password are required." });
  }

  let settings;
  if (provider === "custom") {
    const imapPort = Number(custom?.imapPort);
    const smtpPort = Number(custom?.smtpPort);
    if (!custom?.imapHost || !custom?.smtpHost || !imapPort || !smtpPort) {
      return res.status(400).json({ error: "Custom IMAP and SMTP settings are incomplete." });
    }
    settings = {
      label: "Custom",
      imap: {
        host: custom.imapHost,
        port: imapPort,
        secure: Boolean(custom.imapSecure)
      },
      smtp: {
        host: custom.smtpHost,
        port: smtpPort,
        secure: Boolean(custom.smtpSecure)
      }
    };
  } else {
    settings = PROVIDERS[provider];
  }

  if (!settings) return res.status(400).json({ error: "Unsupported provider." });

  const client = new ImapFlow({
    host: settings.imap.host,
    port: settings.imap.port,
    secure: settings.imap.secure,
    auth: { user: email, pass: password },
    logger: false
  });

  try {
    await client.connect();
    await client.logout();

    req.session.account = {
      type: "imap",
      provider,
      email,
      password,
      settings
    };

    res.json({ ok: true, email, provider });
  } catch (error) {
    console.error(error);
    res.status(401).json({
      error:
        "Connection failed. Many providers require an app-specific password and IMAP access to be enabled."
    });
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/messages", requireConnected, async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const account = req.session.account;

    if (account.type === "gmail") {
      const client = googleOAuthClient();
      client.setCredentials(account.tokens);
      client.on("tokens", (tokens) => {
        req.session.account.tokens = { ...req.session.account.tokens, ...tokens };
      });

      const gmail = google.gmail({ version: "v1", auth: client });
      const list = await gmail.users.messages.list({
        userId: "me",
        maxResults: limit,
        labelIds: ["INBOX"]
      });

      const messages = await Promise.all(
        (list.data.messages || []).map(async ({ id }) => {
          const message = await gmail.users.messages.get({
            userId: "me",
            id,
            format: "metadata",
            metadataHeaders: ["From", "Subject", "Date"]
          });
          const headers = message.data.payload?.headers || [];
          return {
            id,
            from: gmailHeader(headers, "From"),
            subject: gmailHeader(headers, "Subject") || "(No subject)",
            date: gmailHeader(headers, "Date"),
            snippet: message.data.snippet || ""
          };
        })
      );
      return res.json({ messages });
    }

    const client = new ImapFlow({
      host: account.settings.imap.host,
      port: account.settings.imap.port,
      secure: account.settings.imap.secure,
      auth: { user: account.email, pass: account.password },
      logger: false
    });

    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    let messages = [];
    try {
      const count = client.mailbox.exists || 0;
      if (count) {
        const start = Math.max(1, count - limit + 1);
        const fetched = await client.fetchAll(`${start}:*`, {
          uid: true,
          envelope: true,
          source: false,
          flags: true
        });
        messages = fetched
          .reverse()
          .map((message) => ({
            id: String(message.uid),
            from:
              message.envelope?.from?.map((x) => x.name || x.address).join(", ") ||
              "Unknown sender",
            subject: message.envelope?.subject || "(No subject)",
            date: message.envelope?.date || "",
            snippet: ""
          }));
      }
    } finally {
      lock.release();
      await client.logout();
    }
    res.json({ messages });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Could not load the inbox." });
  }
});

app.get("/api/messages/:id", requireConnected, async (req, res) => {
  try {
    const account = req.session.account;

    if (account.type === "gmail") {
      const client = googleOAuthClient();
      client.setCredentials(account.tokens);
      const gmail = google.gmail({ version: "v1", auth: client });
      const response = await gmail.users.messages.get({
        userId: "me",
        id: req.params.id,
        format: "full"
      });
      const headers = response.data.payload?.headers || [];
      return res.json({
        id: req.params.id,
        from: gmailHeader(headers, "From"),
        to: gmailHeader(headers, "To"),
        subject: gmailHeader(headers, "Subject") || "(No subject)",
        date: gmailHeader(headers, "Date"),
        body: findTextPart(response.data.payload) || response.data.snippet || ""
      });
    }

    const client = new ImapFlow({
      host: account.settings.imap.host,
      port: account.settings.imap.port,
      secure: account.settings.imap.secure,
      auth: { user: account.email, pass: account.password },
      logger: false
    });
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");
    try {
      const result = await client.fetchOne(
        String(req.params.id),
        { source: true, envelope: true, uid: true },
        { uid: true }
      );
      if (!result?.source) return res.status(404).json({ error: "Message not found." });
      const parsed = await simpleParser(result.source);
      res.json({
        id: String(result.uid),
        from: parsed.from?.text || "",
        to: parsed.to?.text || "",
        subject: parsed.subject || "(No subject)",
        date: parsed.date || "",
        body: parsed.text || "This message does not contain a plain-text version."
      });
    } finally {
      lock.release();
      await client.logout();
    }
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Could not open that message." });
  }
});

app.post("/api/send", requireConnected, async (req, res) => {
  try {
    const { to, subject, body } = req.body || {};
    if (!to || !body) return res.status(400).json({ error: "Recipient and message are required." });

    const account = req.session.account;

    if (account.type === "gmail") {
      const client = googleOAuthClient();
      client.setCredentials(account.tokens);
      const gmail = google.gmail({ version: "v1", auth: client });

      const raw = [
        `From: ${account.email}`,
        `To: ${to}`,
        `Subject: ${subject || "(No subject)"}`,
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="UTF-8"',
        "",
        body
      ].join("\r\n");

      await gmail.users.messages.send({
        userId: "me",
        requestBody: { raw: encodeBase64Url(raw) }
      });

      return res.json({ ok: true });
    }

    const transporter = nodemailer.createTransport({
      host: account.settings.smtp.host,
      port: account.settings.smtp.port,
      secure: account.settings.smtp.secure,
      auth: { user: account.email, pass: account.password }
    });

    await transporter.sendMail({
      from: account.email,
      to,
      subject: subject || "(No subject)",
      text: body
    });

    res.json({ ok: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "The message could not be sent." });
  }
});

app.listen(PORT, () => {
  console.log(`MyMail running at ${BASE_URL}`);
});
