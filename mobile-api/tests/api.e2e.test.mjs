// End-to-end tests against a running Mobile API and a migrated database.
//
//   API_URL=http://localhost:4100 npm test
//
// Sign-up needs the emailed code, so a mail catcher is required; SMS codes and Google sign-in have
// their own stand-ins. This file starts all three. Run the API with
//   SMTP_HOST=127.0.0.1 SMTP_PORT=$TEST_SMTP_PORT                      (mail catcher, required)
//   SMS_PROVIDER=webhook SMS_WEBHOOK_URL=http://127.0.0.1:$TEST_SMS_PORT/sms   (SMS catcher), or Brevo:
//   SMS_PROVIDER=brevo BREVO_API_KEY=test BREVO_API_URL=http://127.0.0.1:$TEST_SMS_PORT, or Twilio:
//   SMS_PROVIDER=twilio TWILIO_API_URL=http://127.0.0.1:$TEST_SMS_PORT TWILIO_ACCOUNT_SID=AC… TWILIO_AUTH_TOKEN=x TWILIO_FROM=TAMElite
//   GOOGLE_JWKS_URL=http://127.0.0.1:$TEST_GOOGLE_PORT/certs GOOGLE_CLIENT_IDS=test-client-id
//   APPLE_API_URL=http://127.0.0.1:$TEST_APPLE_PORT APPLE_BUNDLE_ID=com.sayndtech.temelite   (Sign in with Apple stand-in;
//     with APPLE_TEAM_ID / APPLE_KEY_ID / APPLE_PRIVATE_KEY set to any ES256 key too, TEST_APPLE_REVOKE=on checks the revoke)
// and pass the same TEST_SMTP_PORT / TEST_SMS_PORT / TEST_GOOGLE_PORT here; without the SMS and Google
// ones those tests are skipped.
// The tests change the catalog straight in the database, so run the API with CATALOG_CACHE_SECONDS=0.
// Paid memberships need a payment gateway; with none connected, run the API with MEMBERSHIP_WITHOUT_PAYMENT=on
// (development / tests only) so choosing, upgrading and renewing complete.
// TEST_DATABASE_URL (the API's database) also checks the rows in api_error_logs / member_sign_ins, and
// TEST_MIN_APP_VERSION (the API's MIN_APP_VERSION_ANDROID) checks the forced update.
//
// They create members, so point them at a disposable database.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import net from "node:net";
import { after, before, describe, test } from "node:test";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import pg from "pg";

const API_URL = (process.env.API_URL || "http://localhost:4100").replace(/\/$/, "");
const SMTP_PORT = Number(process.env.TEST_SMTP_PORT) || 0;
const GOOGLE_PORT = Number(process.env.TEST_GOOGLE_PORT) || 0;
const APPLE_PORT = Number(process.env.TEST_APPLE_PORT) || 0;
const APPLE_BUNDLE_ID = process.env.TEST_APPLE_BUNDLE_ID || "com.sayndtech.temelite";
const APPLE_REVOKE = process.env.TEST_APPLE_REVOKE === "on";
const SMS_PORT = Number(process.env.TEST_SMS_PORT) || 0;
// The API's JWT_SECRET (optional): checks that an expired access token is refused
const JWT_SECRET = process.env.TEST_JWT_SECRET || "";
if (!SMTP_PORT) throw new Error("Set TEST_SMTP_PORT (and SMTP_HOST/SMTP_PORT on the API): sign-up needs the emailed code");
const DATABASE_URL = process.env.TEST_DATABASE_URL || "";
const MIN_APP_VERSION = process.env.TEST_MIN_APP_VERSION || "";

let pool;
const sql = async (text, values) => {
  pool ??= new pg.Pool({ connectionString: DATABASE_URL, max: 2 });
  return (await pool.query(text, values)).rows;
};
after(() => pool?.end());
const GOOGLE_CLIENT_ID = process.env.TEST_GOOGLE_CLIENT_ID || "test-client-id";

async function call(method, path, { token, body, lang = "en", headers = {} } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": lang,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const expectError = (res, status, code) => {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ["code", "message", "success"]);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, code);
};

/** A GET that failed: HTTP 200, success false, `data` is the endpoint's empty value. */
const expectGetError = (res, code, empty) => {
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body).sort(), ["code", "data", "message", "success"]);
  assert.equal(res.body.success, false);
  assert.equal(res.body.code, code);
  assert.deepEqual(res.body.data, empty);
};

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter++).toString(36)}`;
const uniquePhone = () => `+974${String(Date.now()).slice(-6)}${String(counter++ % 100).padStart(2, "0")}`;
const PASSWORD = "Secret123!";
const CARD = "free"; // an active free card type (no period) in the test database

/**
 * Signs up with an email (code from the mail catcher), then adds a mobile number to the profile,
 * so most tests have a member with both. `{ phone: null }` keeps them email-only.
 */
async function registerMember(overrides = {}) {
  const { phone = uniquePhone(), ...rest } = overrides;
  const body = { name: "App Member", email: `app.${unique()}@example.com`, password: PASSWORD, cardType: CARD, ...rest };
  // Sign-ups are limited per client address (the API trusts X-Forwarded-For from its proxy)
  const headers = { "X-Forwarded-For": `10.${counter % 250}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` };
  const sent = await call("POST", "/api/v1/auth/register", { body, headers });
  assert.equal(sent.status, 200, JSON.stringify(sent.body));
  const code = await emailCode(body.email);
  const res = await call("POST", "/api/v1/auth/register/verify", { body: { email: body.email, code, deviceName: "Test phone" }, headers });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  if (phone && SMS_PORT) {
    // A mobile number is added with a code sent to it (POST /profile/phone, then .../verify)
    const token = res.body.data.accessToken;
    const before = smsInbox.filter((m) => m.to === phone).length;
    const sent = await call("POST", "/api/v1/profile/phone", { token, body: { phone } });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    const added = await call("POST", "/api/v1/profile/phone/verify", { token, body: { phone, code: await smsCode(phone, before) } });
    assert.equal(added.status, 200, JSON.stringify(added.body));
  } else if (phone && DATABASE_URL) {
    await sql("UPDATE members SET phone = $2 WHERE id = $1", [res.body.data.member.id, phone]);
  }
  return { ...body, phone: phone ? phone.replace(/[^\d+]/g, "") : null, auth: res.body.data };
}

// ---------------------------------------------------------------- stand-ins: mail catcher, Google keys

const inbox = []; // { to, raw }
const smsInbox = []; // { to, message }
let smtpServer;
let smsServer;
let googleServer;
let googleKey;
let appleServer;
let appleKey;
const appleRevoked = []; // refresh tokens the API revoked at the Apple stand-in

function startSmtp(port) {
  smtpServer = net.createServer((socket) => {
    let buffer = "";
    let inData = false;
    let message = "";
    let to = "";
    socket.write("220 test\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;
          message += buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inbox.push({ to, raw: message });
          message = "";
          inData = false;
          socket.write("250 ok\r\n");
          continue;
        }
        const nl = buffer.indexOf("\r\n");
        if (nl === -1) return;
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") socket.write("250-test\r\n250 8BITMIME\r\n");
        else if (cmd === "RCPT") {
          to = (line.match(/<([^>]+)>/) || [])[1]?.toLowerCase() ?? "";
          socket.write("250 ok\r\n");
        } else if (cmd === "DATA") {
          inData = true;
          socket.write("354 go\r\n");
        } else if (cmd === "QUIT") {
          socket.write("221 bye\r\n");
          socket.end();
        } else socket.write("250 ok\r\n");
      }
    });
  });
  return new Promise((resolve) => smtpServer.listen(port, "127.0.0.1", resolve));
}

function startSms(port) {
  smsServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      // Brevo's transactional SMS API (SMS_PROVIDER=brevo, BREVO_API_URL=http://127.0.0.1:$TEST_SMS_PORT)
      if (req.url === "/v3/transactionalSMS/sms") {
        const sms = JSON.parse(raw);
        smsInbox.push({ to: `+${sms.recipient}`, message: sms.content, from: sms.sender, auth: req.headers["api-key"] ?? null, brevo: sms });
        res.statusCode = 201;
        res.end(JSON.stringify({ messageId: Date.now(), reference: `ref-${Date.now()}` }));
        return;
      }
      // Twilio's Messages API (SMS_PROVIDER=twilio, TWILIO_API_URL=http://127.0.0.1:$TEST_SMS_PORT)
      if (req.url.endsWith("/Messages.json")) {
        const form = new URLSearchParams(raw);
        smsInbox.push({ to: form.get("To"), message: form.get("Body"), from: form.get("From") ?? form.get("MessagingServiceSid"), auth: req.headers.authorization ?? null });
        res.statusCode = 201;
        res.end(JSON.stringify({ sid: `SM${Date.now()}`, status: "queued" }));
        return;
      }
      smsInbox.push({ ...JSON.parse(raw), auth: req.headers.authorization ?? null });
      res.end('{"ok":true}');
    });
  });
  return new Promise((resolve) => smsServer.listen(port, "127.0.0.1", resolve));
}

async function startGoogle(port) {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "RS256", use: "sig" };
  googleKey = privateKey;
  googleServer = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  return new Promise((resolve) => googleServer.listen(port, "127.0.0.1", resolve));
}

/** An ID token like Google Sign-In gives the phone. */
function googleIdToken({ sub, email, name = "Google Person", verified = true, audience = GOOGLE_CLIENT_ID, issuer = "https://accounts.google.com" }) {
  return new SignJWT({ email, email_verified: verified, name })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(googleKey);
}

/** Apple's keys, token and revoke endpoints. The token endpoint answers "rt-<code>" for a code. */
async function startApple(port) {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "apple-test-key", alg: "RS256", use: "sig" };
  appleKey = privateKey;
  appleServer = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      const form = new URLSearchParams(raw);
      if (req.url === "/auth/keys") return res.end(JSON.stringify({ keys: [jwk] }));
      if (req.url === "/auth/token") return res.end(JSON.stringify({ refresh_token: `rt-${form.get("code")}`, token_type: "Bearer" }));
      if (req.url === "/auth/revoke") {
        appleRevoked.push(form.get("token"));
        return res.end("{}");
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
  return new Promise((resolve) => appleServer.listen(port, "127.0.0.1", resolve));
}

/** An identity token like Sign in with Apple gives the iPhone (no email: like some later sign-ins). */
function appleIdentityToken({ sub, email, privateEmail = false, audience = APPLE_BUNDLE_ID, issuer = "https://appleid.apple.com" }) {
  return new SignJWT(email ? { email, email_verified: "true", is_private_email: String(privateEmail) } : {})
    .setProtectedHeader({ alg: "RS256", kid: "apple-test-key" })
    .setSubject(sub)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(appleKey);
}

/** The code from the newest email to `email` (after `skip` earlier ones). */
async function emailCode(email, skip = 0) {
  for (let i = 0; i < 50; i++) {
    const mails = inbox.filter((m) => m.to === email.toLowerCase());
    if (mails.length > skip) {
      // Quoted-printable may fold long lines: unfold before reading the code
      const text = mails.at(-1).raw.replace(/=\r?\n/g, "");
      return text.match(/TAM Elite app[^:]*: (\d{6})/)[1];
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no email for ${email}`);
}
/** The authenticator app's 6-digit code for a Base32 secret (RFC 6238, like Google Authenticator). */
function totp(secret, ms = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of secret.replace(/=+$/, "")) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const hmac = createHmac("sha1", key).update(counter).digest();
  const offset = hmac[19] & 15;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const emailCount = (email) => inbox.filter((m) => m.to === email.toLowerCase()).length;

/** The code from the newest SMS to `phone` (after `skip` earlier ones). */
async function smsCode(phone, skip = 0) {
  for (let i = 0; i < 50; i++) {
    const messages = smsInbox.filter((m) => m.to === phone);
    if (messages.length > skip) return messages.at(-1).message.match(/(\d{6})/)[1];
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no SMS for ${phone}`);
}

before(async () => {
  await startSmtp(SMTP_PORT);
  if (SMS_PORT) await startSms(SMS_PORT);
  if (GOOGLE_PORT) await startGoogle(GOOGLE_PORT);
  if (APPLE_PORT) await startApple(APPLE_PORT);
});
after(() => {
  smtpServer?.close();
  smsServer?.close();
  googleServer?.close();
  appleServer?.close();
});

// ---------------------------------------------------------------- tests

describe("register", () => {
  test("email: a code first, then the account (waiting) and tokens", async () => {
    const email = `two.step.${unique()}@example.com`;
    const sent = await call("POST", "/api/v1/auth/register", { body: { name: "Two Step", email, password: PASSWORD, cardType: CARD } });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.deepEqual(sent.body.data, { otpSent: true, channel: "email", destination: `tw***@example.com`, expiresInSeconds: 60, resendAfterSeconds: 60 });
    // No account until the code is entered
    expectError(await call("POST", "/api/v1/auth/login", { body: { email, password: PASSWORD } }), 400, "INVALID_CREDENTIALS");
    // Tapping again right away sends nothing new and answers the same, with the seconds left
    const again = await call("POST", "/api/v1/auth/register", { body: { name: "Two Step", email, password: PASSWORD, cardType: CARD } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.ok(again.body.data.resendAfterSeconds > 0 && again.body.data.resendAfterSeconds <= 60);

    const code = await emailCode(email);
    const wrong = code === "000000" ? "111111" : "000000";
    expectError(await call("POST", "/api/v1/auth/register/verify", { body: { email, code: wrong } }), 400, "OTP_INVALID");
    const res = await call("POST", "/api/v1/auth/register/verify", { body: { email, code } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    expectError(await call("POST", "/api/v1/auth/register/verify", { body: { email, code } }), 400, "OTP_INVALID"); // used
    assert.equal(res.body.data.member.email, email);
    assert.equal(res.body.data.member.phone, null);
    assert.equal(res.body.data.member.emailVerified, true);
    assert.equal(res.body.data.member.phoneVerified, false);
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { email, password: PASSWORD } })).status, 200);
  });

  test("creates an ACTIVE member with the chosen card and signs them in", async () => {
    const m = await registerMember({ phone: null });
    const { auth } = m;
    assert.equal(auth.tokenType, "Bearer");
    assert.ok(auth.accessToken && auth.refreshToken);
    assert.equal(auth.expiresIn, 900);
    assert.ok(Date.parse(auth.refreshTokenExpiresAt) > Date.now() + 6 * 86_400_000); // REFRESH_TOKEN_DAYS (7 by default)
    assert.equal(auth.mustChangePassword, false);
    assert.equal(auth.member.email, m.email);
    assert.equal(auth.member.status, "active");
    assert.equal(auth.member.source, "mobile_app");
    assert.match(auth.member.card.number, /^90\d{10}$/);
    assert.equal(auth.member.card.type.key, CARD);
    assert.equal(auth.member.membership.period, "none", "free cards have no period");
    assert.equal(auth.member.membership.periodLabel, "No period");
    assert.equal(auth.member.membership.endDate, null);
    assert.equal(auth.member.hasPassword, true);
    assert.equal(auth.member.password_hash, undefined);
  });

  test("email or mobile number (exactly one) must be free; field rules", async () => {
    const m = await registerMember();
    const body = { name: "Someone", email: `other.${unique()}@example.com`, password: PASSWORD, cardType: CARD };
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, email: m.email.toUpperCase() } }), 400, "EMAIL_ALREADY_EXISTS");
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Someone", phone: m.phone, password: PASSWORD, cardType: CARD } }), 400, "PHONE_ALREADY_EXISTS");
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, phone: uniquePhone() } }), 400, "EMAIL_OR_PHONE_REQUIRED");
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Someone", password: PASSWORD, cardType: CARD } }), 400, "EMAIL_OR_PHONE_REQUIRED");
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, email: "nope" } }), 400, "INVALID_CREDENTIALS");
    for (const weak of ["Sh0rt!", "lowercase1!", "UPPERCASE1!", "NoNumbers!", "NoSymbol123", " Spaces12! "]) {
      expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, password: weak } }), 400, "WEAK_PASSWORD");
    }
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, password: undefined } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, name: "x".repeat(101) } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Someone", phone: "12345", password: PASSWORD, cardType: CARD } }), 400, "INVALID_CREDENTIALS");
    // The card (optional: Free without it) must exist and be active; paid cards need a period
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, cardType: "no-such-card" } }), 400, "CARD_TYPE_NOT_FOUND");
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, cardType: "premium" } }), 400, "MEMBERSHIP_PERIOD_REQUIRED");
    expectError(await call("POST", "/api/v1/auth/register", { body: { ...body, cardType: "premium", membershipPeriod: "lifetime" } }), 400, "MEMBERSHIP_PERIOD_NOT_OFFERED");
    expectError(await call("POST", "/api/v1/auth/register", { body: "{not json" }), 400, "INVALID_REQUEST");
  });
});

describe("mobile number and sign-in codes", { skip: !SMS_PORT && "set TEST_SMS_PORT (and SMS_PROVIDER=webhook on the API)" }, () => {
  test("optional app signature: added as the SMS's last line (register, sign-in code, forgot password)", async () => {
    const hash = "FA+9qCX9VSu";
    const phone = uniquePhone();
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Hash Check", phone, password: PASSWORD, appSignature: "short" } }), 400, "VALIDATION_ERROR");
    const lastLine = (p) => smsInbox.filter((m) => m.to === p).at(-1).message.split("\n").at(-1);
    assert.equal((await call("POST", "/api/v1/auth/register", { body: { name: "Hash Check", phone, password: PASSWORD, appSignature: hash } })).status, 200);
    const code = await smsCode(phone);
    assert.equal(lastLine(phone), hash);
    assert.ok(smsInbox.filter((m) => m.to === phone).at(-1).message.startsWith(code), "the code stays at the start");
    const res = await call("POST", "/api/v1/auth/register/verify", { body: { phone, code } });
    assert.equal(res.status, 201, JSON.stringify(res.body));

    let before = smsInbox.filter((m) => m.to === phone).length;
    await call("POST", "/api/v1/auth/otp/send", { body: { phone, appSignature: hash } });
    await smsCode(phone, before);
    assert.equal(lastLine(phone), hash);
    before = smsInbox.filter((m) => m.to === phone).length;
    await call("POST", "/api/v1/auth/forgot-password", { body: { phone, appSignature: hash } });
    await smsCode(phone, before);
    assert.equal(lastLine(phone), hash);
  });

  test("sign up with a mobile number: code by SMS, then password or code sign-in", async () => {
    const phone = uniquePhone();
    const spaced = `${phone.slice(0, 4)} ${phone.slice(4, 8)}-${phone.slice(8)}`;
    const sent = await call("POST", "/api/v1/auth/register", { body: { name: "Phone Only", phone: spaced, password: PASSWORD, cardType: CARD }, headers: { "Accept-Language": "ar" } });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.equal(sent.body.data.channel, "sms");
    assert.match(sent.body.data.destination, /^\+974\*+\d{3}$/);
    const code = await smsCode(phone);
    assert.match(smsInbox.at(-1).message, /رمز التحقق/, "SMS in the app's language");
    assert.ok(!/\n\n/.test(smsInbox.at(-1).message), "no app signature line unless the app sends one");

    const res = await call("POST", "/api/v1/auth/register/verify", { body: { phone: spaced, code } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.member.email, null);
    assert.equal(res.body.data.member.phone, phone);
    assert.equal(res.body.data.member.phoneVerified, true);

    // Password sign-in with the number
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { phone, password: PASSWORD } })).status, 200);
    expectError(await call("POST", "/api/v1/auth/login", { body: { phone, password: "Wrong1234!" } }), 400, "INVALID_CREDENTIALS");

    // Code sign-in with the number
    const before = smsInbox.filter((m) => m.to === phone).length;
    const otp = await call("POST", "/api/v1/auth/otp/send", { body: { phone } });
    assert.equal(otp.body.data.channel, "sms");
    const signInCode = await smsCode(phone, before);
    const wrong = signInCode === "000000" ? "111111" : "000000";
    expectError(await call("POST", "/api/v1/auth/otp/verify", { body: { phone, code: wrong } }), 400, "OTP_INVALID");
    const signedIn = await call("POST", "/api/v1/auth/otp/verify", { body: { phone, code: signInCode, deviceName: "SMS phone" } });
    assert.equal(signedIn.status, 200, JSON.stringify(signedIn.body));
    assert.equal(signedIn.body.data.member.id, res.body.data.member.id);

    // Forgot password by SMS
    const beforeReset = smsInbox.filter((m) => m.to === phone).length;
    assert.equal((await call("POST", "/api/v1/auth/forgot-password", { body: { phone } })).body.data.channel, "sms");
    const resetCode = await smsCode(phone, beforeReset);
    assert.deepEqual((await call("POST", "/api/v1/auth/reset-password", { body: { phone, code: resetCode, newPassword: "Reset1234!" } })).body.data, { passwordReset: true });
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { phone, password: "Reset1234!" } })).status, 200);
  });
});

describe("sign in with a code by email", () => {
  test("unknown email: invalid credentials; code signs in; 5 wrong tries end a code", async () => {
    expectError(await call("POST", "/api/v1/auth/otp/send", { body: { email: `nobody.${unique()}@example.com` } }), 400, "INVALID_CREDENTIALS");
    expectError(await call("POST", "/api/v1/auth/otp/send", { body: { email: "not-an-email" } }), 400, "INVALID_CREDENTIALS");

    const m = await registerMember({ phone: null });
    const before = emailCount(m.email);
    assert.equal((await call("POST", "/api/v1/auth/otp/send", { body: { email: m.email.toUpperCase() } })).status, 200);
    const code = await emailCode(m.email, before);
    assert.equal((await call("POST", "/api/v1/auth/otp/send", { body: { email: m.email } })).status, 200); // double tap: no new code
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(emailCount(m.email), before + 1, "only one code emailed");
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, code: wrong } });
    expectError(await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, code } }), 400, "OTP_INVALID");
    expectError(await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, phone: "+97455000000", code } }), 400, "EMAIL_OR_PHONE_REQUIRED");
  });

  test("five taps at the same moment send one code", async () => {
    const m = await registerMember({ phone: null });
    const before = emailCount(m.email);
    const answers = await Promise.all(Array.from({ length: 5 }, () => call("POST", "/api/v1/auth/otp/send", { body: { email: m.email } })));
    assert.ok(answers.every((a) => a.status === 200 && a.body.data.otpSent), JSON.stringify(answers.map((a) => a.body)));
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(emailCount(m.email), before + 1, "one email, not five");
    const code = await emailCode(m.email, before);
    assert.equal((await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, code } })).status, 200, "and that code works");
  });

  test("a code sign-in works and is recorded", async () => {
    const m = await registerMember({ phone: null });
    const before = emailCount(m.email);
    await call("POST", "/api/v1/auth/otp/send", { body: { email: m.email } });
    const code = await emailCode(m.email, before);
    const res = await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, code } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.member.id, m.auth.member.id);
    if (DATABASE_URL) {
      const [row] = await sql("SELECT method, success FROM member_sign_ins WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1", [m.auth.member.id]);
      assert.deepEqual({ ...row }, { method: "otp", success: true });
    }
  });
});

describe("login and profile", () => {
  test("wrong password and unknown email look the same", async () => {
    const m = await registerMember();
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234" } }), 400, "INVALID_CREDENTIALS");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: `ghost.${unique()}@example.com`, password: PASSWORD } }), 400, "INVALID_CREDENTIALS");
  });

  test("signs in and reads the profile; token errors are 401", async () => {
    const m = await registerMember();
    const login = await call("POST", "/api/v1/auth/login", { body: { email: m.email.toUpperCase(), password: PASSWORD } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const token = login.body.data.accessToken;

    const profile = await call("GET", "/api/v1/profile", { token });
    assert.equal(profile.status, 200);
    assert.equal(profile.body.data.id, m.auth.member.id);
    assert.ok(profile.body.data.lastLoginAt);
    assert.equal(profile.body.data.statusLabel, "Active");
    assert.equal(profile.body.data.sourceLabel, "Signed up in the app");

    expectError(await call("GET", "/api/v1/profile"), 401, "AUTH_REQUIRED");
    expectError(await call("GET", "/api/v1/profile", { token: "garbage" }), 401, "TOKEN_INVALID");
    const [h, p] = token.split(".");
    expectError(await call("GET", "/api/v1/profile", { token: `${h}.${p}.tampered` }), 401, "TOKEN_INVALID");
  });
});

describe("language", () => {
  // The reply language shows in localized content (card type names), which needs a member with a
  // card from the dashboard; this only checks that any Accept-Language value is safe.
  test("any Accept-Language value is accepted safely", async () => {
    const m = await registerMember();
    const bad = (headers) => call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234" }, headers });
    for (const headers of [{ "Accept-Language": "ar" }, { "Accept-Language": "AR-qa,en;q=0.5" }, { "Accept-Language": "fr" }, { "Accept-Language": "" }]) {
      expectError(await bad(headers), 400, "INVALID_CREDENTIALS");
    }
  });
});

describe("replies in the app's language", () => {
  test("errors and labels come back in Arabic with Accept-Language: ar", async () => {
    const m = await registerMember();
    const wrong = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234!" }, headers: { "Accept-Language": "ar" } });
    expectError(wrong, 400, "INVALID_CREDENTIALS");
    assert.equal(wrong.body.message, "بيانات غير صحيحة. يرجى التحقق من بياناتك والمحاولة مرة أخرى.");
    const en = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234!" }, headers: { "Accept-Language": "en" } });
    assert.equal(en.body.message, "Invalid credentials. Please check your details and try again.");

    const missing = await call("POST", "/api/v1/auth/register", { body: { email: `x.${unique()}@example.com` }, headers: { "Accept-Language": "ar" } });
    expectError(missing, 400, "VALIDATION_ERROR");
    assert.equal(missing.body.message, "الاسم: مطلوب");

    const profile = await call("GET", "/api/v1/profile", { token: m.auth.accessToken, headers: { "Accept-Language": "ar" } });
    assert.equal(profile.body.data.statusLabel, "نشط");
    assert.equal(profile.body.data.sourceLabel, "التسجيل عبر التطبيق");

    const noAuth = await call("GET", "/api/v1/profile", { headers: { "Accept-Language": "ar" } });
    expectError(noAuth, 401, "AUTH_REQUIRED");
    assert.equal(noAuth.body.message, "يرجى تسجيل الدخول.");
  });
});

describe("refresh and logout", () => {
  test("refresh rotates the token; reusing an old one revokes the sign-in", async () => {
    const m = await registerMember();
    const first = m.auth.refreshToken;
    const r1 = await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: first } });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.notEqual(r1.body.data.refreshToken, first);
    assert.equal((await call("GET", "/api/v1/profile", { token: r1.body.data.accessToken })).status, 200);

    const second = r1.body.data.refreshToken;
    // The old token again: treated as stolen, the whole sign-in is revoked
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: first } }), 401, "REFRESH_TOKEN_REUSED");
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: second } }), 401, "REFRESH_TOKEN_INVALID");
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: "x".repeat(64) } }), 401, "REFRESH_TOKEN_INVALID");
  });

  test("tokens expire: refresh token after 7 days (renewed on every refresh), access token after 15 minutes", async () => {
    const m = await registerMember({ phone: null });
    const days = (new Date(m.auth.refreshTokenExpiresAt) - Date.now()) / 86_400_000;
    assert.ok(days > 6.99 && days <= 7, String(days));
    assert.equal(m.auth.expiresIn, 15 * 60);
    // A refreshed session gets a new 7 days
    const next = (await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } })).body.data;
    assert.ok((new Date(next.refreshTokenExpiresAt) - Date.now()) / 86_400_000 > 6.99);
    assert.notEqual(next.refreshToken, m.auth.refreshToken, "a new refresh token every time");
    if (DATABASE_URL) {
      // The 7 days are over: the session ends
      await sql("UPDATE member_sessions SET expires_at = now() - interval '1 second' WHERE member_id = $1 AND revoked_at IS NULL", [m.auth.member.id]);
      expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: next.refreshToken } }), 401, "REFRESH_TOKEN_EXPIRED");
    }
    if (JWT_SECRET) {
      // An access token past its 15 minutes is refused
      const { SignJWT } = await import("jose");
      const old = await new SignJWT({ sid: "00000000-0000-0000-0000-000000000000" })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(m.auth.member.id)
        .setIssuer("temelite-mobile-api")
        .setAudience("temelite-mobile")
        .setIssuedAt(Math.floor(Date.now() / 1000) - 16 * 60)
        .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
        .sign(new TextEncoder().encode(JWT_SECRET));
      expectError(await call("GET", "/api/v1/profile", { token: old }), 401, "TOKEN_EXPIRED");
    }
  });

  test("logout ends that device's sign-in only", async () => {
    const m = await registerMember();
    const other = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } });
    const out = await call("POST", "/api/v1/auth/logout", { body: { refreshToken: m.auth.refreshToken } });
    assert.deepEqual(out.body.data, { loggedOut: true });
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } }), 401, "REFRESH_TOKEN_INVALID");
    assert.equal((await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: other.body.data.refreshToken } })).status, 200);
    // Logging out twice is fine
    assert.equal((await call("POST", "/api/v1/auth/logout", { body: { refreshToken: m.auth.refreshToken } })).status, 200);
  });
});

describe("change password", () => {
  test("checks the current password and signs out other devices", async () => {
    const m = await registerMember();
    const otherDevice = (await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } })).body.data;
    const token = m.auth.accessToken;
    const url = "/api/v1/auth/change-password";

    expectError(await call("POST", url, { body: { currentPassword: PASSWORD, newPassword: "NewPass456!" } }), 401, "AUTH_REQUIRED");
    expectError(await call("POST", url, { token, body: { currentPassword: "Wrong1234", newPassword: "NewPass456!" } }), 400, "CURRENT_PASSWORD_INCORRECT");
    expectError(await call("POST", url, { token, body: { currentPassword: PASSWORD, newPassword: PASSWORD } }), 400, "PASSWORD_UNCHANGED");
    expectError(await call("POST", url, { token, body: { currentPassword: PASSWORD, newPassword: "weakpass1" } }), 400, "WEAK_PASSWORD");

    const changed = await call("POST", url, { token, body: { currentPassword: PASSWORD, newPassword: "NewPass456!" } });
    assert.deepEqual(changed.body.data, { passwordChanged: true, mustChangePassword: false });

    // This device stays signed in; the other one is signed out
    assert.equal((await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } })).status, 200);
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: otherDevice.refreshToken } }), 401, "REFRESH_TOKEN_INVALID");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } }), 400, "INVALID_CREDENTIALS");
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "NewPass456!" } })).status, 200);
  });
});

describe("forgot password", () => {
  test("an unknown or badly written email / mobile number: invalid credentials, no reason given", async () => {
    const email = `nobody.${unique()}@example.com`;
    const invalid = (res) => {
      expectError(res, 400, "INVALID_CREDENTIALS");
      assert.equal(res.body.message, "Invalid credentials. Please check your details and try again.");
    };
    invalid(await call("POST", "/api/v1/auth/forgot-password", { body: { email } }));
    invalid(await call("POST", "/api/v1/auth/forgot-password", { body: { phone: `+974 7${String(Date.now()).slice(-7)}` } }));
    invalid(await call("POST", "/api/v1/auth/forgot-password", { body: { email: "mona@" } }));
    invalid(await call("POST", "/api/v1/auth/forgot-password", { body: { phone: "12ab" } }));
    invalid(await call("POST", "/api/v1/auth/forgot-password/verify", { body: { email, code: "123456" } }));
    invalid(await call("POST", "/api/v1/auth/reset-password", { body: { email, code: "123456", newPassword: "Reset1234!" } }));
    invalid(await call("POST", "/api/v1/auth/login", { body: { email: "mona@", password: "Secret123!" } }));
    const ar = await call("POST", "/api/v1/auth/forgot-password", { body: { email }, lang: "ar" });
    assert.equal(ar.body.message, "بيانات غير صحيحة. يرجى التحقق من بياناتك والمحاولة مرة أخرى.");
  });

  test("email -> code -> verify code -> new password with the same code; OTP_EXPIRED once it runs out", async () => {
    const m = await registerMember();
    let count = emailCount(m.email);
    await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } });
    const code = await emailCode(m.email, count);
    const wrong = code === "000000" ? "111111" : "000000";

    // Step 2: check the code (not used up)
    expectError(await call("POST", "/api/v1/auth/forgot-password/verify", { body: { email: m.email, code: wrong } }), 400, "OTP_INVALID");
    const verified = await call("POST", "/api/v1/auth/forgot-password/verify", { body: { email: m.email, code } });
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.data.verified, true);
    assert.equal(verified.body.data.expiresInSeconds, 600, "10 minutes to set the new password");

    if (!DATABASE_URL) return; // the expiry needs TEST_DATABASE_URL
    // The member waits on the new-password screen past the 10 minutes (the code's minute is long over)
    await sql(
      "UPDATE member_otps SET expires_at = now() - interval '10 minutes', checked_at = now() - interval '11 minutes' WHERE destination = $1 AND purpose = 'reset_password'",
      [m.email],
    );
    const expired = await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code, newPassword: "Reset1234!" } });
    expectError(expired, 400, "OTP_EXPIRED");
    assert.equal(expired.body.message, "The OTP has expired. Please try again.");
    expectError(await call("POST", "/api/v1/auth/forgot-password/verify", { body: { email: m.email, code } }), 400, "OTP_EXPIRED");
    const ar = await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code, newPassword: "Reset1234!" }, lang: "ar" });
    assert.equal(ar.body.message, "انتهت صلاحية رمز التحقق. يرجى المحاولة مرة أخرى.");

    // Try again: a new code (after the resend wait) works through to the end
    await sql("UPDATE member_otps SET created_at = created_at - interval '2 minutes' WHERE destination = $1", [m.email]);
    count = emailCount(m.email);
    await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } });
    const fresh = await emailCode(m.email, count);
    assert.equal((await call("POST", "/api/v1/auth/forgot-password/verify", { body: { email: m.email, code: fresh } })).status, 200);
    // The code's minute runs out on the new-password screen: still fine within the 10 minutes after the check
    await sql("UPDATE member_otps SET expires_at = now() - interval '1 second' WHERE destination = $1 AND purpose = 'reset_password' AND verified_at IS NULL", [m.email]);
    assert.deepEqual((await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code: fresh, newPassword: "Reset1234!" } })).body.data, { passwordReset: true });
    // Used: the code is erased (only its row is kept, for the hourly limits)
    const [used] = await sql("SELECT code_hash, payload FROM member_otps WHERE destination = $1 AND verified_at IS NOT NULL ORDER BY created_at DESC LIMIT 1", [m.email]);
    assert.deepEqual([used.code_hash, used.payload], [null, {}]);
  });

  test("code by email, wrong codes counted, new password signs everyone out", async () => {
    const m = await registerMember();
    const before = emailCount(m.email);
    assert.equal((await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } })).status, 200);
    const code = await emailCode(m.email, before);
    assert.match(code, /^\d{6}$/);

    const wrong = code === "000000" ? "111111" : "000000";
    const url = "/api/v1/auth/reset-password";
    expectError(await call("POST", url, { body: { email: m.email, code: wrong, newPassword: "Reset1234!" } }), 400, "OTP_INVALID");
    expectError(await call("POST", url, { body: { email: m.email, code: "12ab56", newPassword: "Reset1234!" } }), 400, "VALIDATION_ERROR");

    const done = await call("POST", url, { body: { email: m.email, code, newPassword: "Reset1234!" } });
    assert.deepEqual(done.body.data, { passwordReset: true });
    // Single use, and every device is signed out
    expectError(await call("POST", url, { body: { email: m.email, code, newPassword: "Again1234!" } }), 400, "OTP_INVALID");
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } }), 401, "REFRESH_TOKEN_INVALID");
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Reset1234!" } })).status, 200);
  });

  test("a code stops working after 5 wrong tries, and a new request replaces the old code", async () => {
    const m = await registerMember();
    const count = emailCount(m.email);
    await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } });
    const first = await emailCode(m.email, count);
    const wrong = first === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code: wrong, newPassword: "Reset1234!" } });
    }
    expectError(await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code: first, newPassword: "Reset1234!" } }), 400, "OTP_INVALID");
    if (DATABASE_URL) {
      const [locked] = await sql("SELECT code_hash, attempts FROM member_otps WHERE destination = $1 ORDER BY created_at DESC LIMIT 1", [m.email]);
      assert.deepEqual([locked.code_hash, locked.attempts], [null, 5], "the 5th wrong try erases the code");
    }

    // A new code after the resend wait (the old one is replaced)
    await sql?.("UPDATE member_otps SET created_at = created_at - interval '2 minutes' WHERE destination = $1", [m.email]).catch(() => {});
    const before = emailCount(m.email);
    const again = await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } });
    if (again.body.data.resendAfterSeconds < 60) return; // without TEST_DATABASE_URL the wait can't be skipped
    const second = await emailCode(m.email, before);
    assert.equal((await call("POST", "/api/v1/auth/reset-password", { body: { email: m.email, code: second, newPassword: "Reset1234!" } })).status, 200);
  });
});

describe("Google sign-in", { skip: !GOOGLE_PORT && "set TEST_GOOGLE_PORT (and GOOGLE_JWKS_URL/GOOGLE_CLIENT_IDS on the API) to run" }, () => {
  test("creates a member the first time, signs the same member in afterwards", async () => {
    const sub = `g-${unique()}`;
    const email = `google.${unique()}@gmail.com`;
    const idToken = await googleIdToken({ sub, email, name: "Layla Google" });
    // New member: a card type chosen in the app is used (without one: the Free card, see below)
    const first = await call("POST", "/api/v1/auth/google", { body: { idToken, cardType: "premium", membershipPeriod: "1_month" } });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.data.member.status, "active");
    assert.equal(first.body.data.member.membership.period, "1_month");
    assert.ok(first.body.data.member.membership.endDate, "paid periods have an end date");
    assert.equal(first.body.data.isNewMember, true);
    assert.equal(first.body.data.member.name, "Layla Google");
    assert.equal(first.body.data.member.googleLinked, true);
    assert.equal(first.body.data.member.hasPassword, false);
    assert.equal(first.body.data.member.phone, null);

    const again = await call("POST", "/api/v1/auth/google", { body: { idToken: await googleIdToken({ sub, email }) } });
    assert.equal(again.body.data.isNewMember, false);
    assert.equal(again.body.data.member.id, first.body.data.member.id);

    // Google-only accounts set a password through forgot password
    expectError(
      await call("POST", "/api/v1/auth/change-password", { token: again.body.data.accessToken, body: { currentPassword: "x", newPassword: "NewPass456!" } }),
      400,
      "NO_PASSWORD_SET",
    );
  });

  test("links to an existing member with the same verified email", async () => {
    const m = await registerMember();
    const res = await call("POST", "/api/v1/auth/google", { body: { idToken: await googleIdToken({ sub: `g-${unique()}`, email: m.email }) } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.isNewMember, false);
    assert.equal(res.body.data.member.id, m.auth.member.id);
    assert.equal(res.body.data.member.googleLinked, true);
    assert.equal(res.body.data.member.hasPassword, true);
    // A different Google account can't take over that email
    expectError(
      await call("POST", "/api/v1/auth/google", { body: { idToken: await googleIdToken({ sub: `g-${unique()}`, email: m.email }) } }),
      400,
      "GOOGLE_ACCOUNT_MISMATCH",
    );
  });

  test("rejects tokens for other apps, other issuers, unverified emails and garbage", async () => {
    const base = { sub: `g-${unique()}`, email: `g.${unique()}@gmail.com` };
    const google = (idToken) => call("POST", "/api/v1/auth/google", { body: { idToken } });
    expectError(await google(await googleIdToken({ ...base, audience: "someone-elses-app" })), 400, "GOOGLE_TOKEN_INVALID");
    expectError(await google(await googleIdToken({ ...base, issuer: "https://evil.example.com" })), 400, "GOOGLE_TOKEN_INVALID");
    expectError(await google(await googleIdToken({ ...base, verified: false })), 400, "GOOGLE_EMAIL_NOT_VERIFIED");
    expectError(await google("x".repeat(40)), 400, "GOOGLE_TOKEN_INVALID");
  });
});

describe("Sign in with Apple", { skip: !APPLE_PORT && "set TEST_APPLE_PORT (and APPLE_API_URL/APPLE_BUNDLE_ID on the API) to run" }, () => {
  const apple = (body) => call("POST", "/api/v1/auth/apple", { body: { authorizationCode: `code-${unique()}`, ...body } });

  test("creates a member the first time (hidden email, name sent once), then matches by Apple ID", async () => {
    const sub = `a-${unique()}`;
    const email = `${unique()}@privaterelay.appleid.com`;
    const first = await apple({ identityToken: await appleIdentityToken({ sub, email, privateEmail: true }), fullName: "Sara Al-Kuwari" });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.data.isNewMember, true);
    assert.equal(first.body.data.member.name, "Sara Al-Kuwari");
    assert.equal(first.body.data.member.email, email);
    assert.equal(first.body.data.member.appleLinked, true);
    assert.equal(first.body.data.member.hasPassword, false);
    assert.equal(first.body.data.member.status, "active");

    // Later sign-ins: no email in the token and no name: the same member, the name kept
    const again = await apple({ identityToken: await appleIdentityToken({ sub }) });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.data.isNewMember, false);
    assert.equal(again.body.data.member.id, first.body.data.member.id);
    assert.equal(again.body.data.member.name, "Sara Al-Kuwari");
  });

  test("without a name, a new member is named after the email", async () => {
    const res = await apple({ identityToken: await appleIdentityToken({ sub: `a-${unique()}`, email: `noor.${unique()}@icloud.com` }) });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.data.member.name, /^noor\./);
  });

  test("links to an existing member with the same email, and refuses a second Apple ID for it", async () => {
    const m = await registerMember();
    const res = await apple({ identityToken: await appleIdentityToken({ sub: `a-${unique()}`, email: m.email }), fullName: "Someone Else" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.isNewMember, false);
    assert.equal(res.body.data.member.id, m.auth.member.id);
    assert.equal(res.body.data.member.appleLinked, true);
    assert.equal(res.body.data.member.hasPassword, true);
    assert.notEqual(res.body.data.member.name, "Someone Else", "an existing member's name isn't changed");
    expectError(await apple({ identityToken: await appleIdentityToken({ sub: `a-${unique()}`, email: m.email }) }), 400, "APPLE_ACCOUNT_MISMATCH");
  });

  test("rejects tokens for other apps, other issuers and garbage; a new Apple ID needs an email", async () => {
    const base = { sub: `a-${unique()}`, email: `a.${unique()}@icloud.com` };
    expectError(await apple({ identityToken: await appleIdentityToken({ ...base, audience: "com.someone.else" }) }), 400, "APPLE_TOKEN_INVALID");
    expectError(await apple({ identityToken: await appleIdentityToken({ ...base, issuer: "https://evil.example.com" }) }), 400, "APPLE_TOKEN_INVALID");
    expectError(await apple({ identityToken: "x".repeat(40) }), 400, "APPLE_TOKEN_INVALID");
    expectError(await apple({ identityToken: await appleIdentityToken({ sub: `a-${unique()}` }) }), 400, "APPLE_EMAIL_REQUIRED");
    expectError(await call("POST", "/api/v1/auth/apple", { body: { identityToken: await appleIdentityToken(base) } }), 400, "VALIDATION_ERROR");
  });

  test("deleting the account revokes the Apple access", { skip: !APPLE_REVOKE && "set TEST_APPLE_REVOKE=on (and the APPLE_* key on the API)" }, async () => {
    const code = `code-${unique()}`;
    const res = await apple({ identityToken: await appleIdentityToken({ sub: `a-${unique()}`, email: `del.${unique()}@icloud.com` }), authorizationCode: code });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const done = await call("DELETE", "/api/v1/profile", { token: res.body.data.accessToken, body: { confirm: true } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.ok(appleRevoked.includes(`rt-${code}`), "the refresh token from the code was revoked at Apple");
  });
});

// What the app's HTTP interceptor sends on every request
const deviceHeaders = (deviceId, extra = {}) => ({
  "X-Device-Id": deviceId,
  "X-Platform": "android",
  "X-App-Version": "2.4.1",
  "Accept-Language": "en",
  ...extra,
});
const fcm = () => `fcm-${unique()}-${"x".repeat(40)}`;
const myDevices = async (token, headers = {}) => (await call("GET", "/api/v1/devices", { token, headers })).body.data;

describe("devices (FCM)", () => {
  test("register needs a signed-in member and the device headers; again updates the same device", async () => {
    const m = await registerMember();
    const token = m.auth.accessToken;
    const deviceId = `dev-${unique()}`;
    const url = "/api/v1/devices/register";

    expectError(await call("POST", url, { body: { fcmToken: fcm() }, headers: deviceHeaders(deviceId) }), 401, "AUTH_REQUIRED");
    expectError(await call("POST", url, { token, body: { fcmToken: fcm() } }), 400, "INVALID_DEVICE_HEADERS");
    expectError(await call("POST", url, { token, body: { fcmToken: fcm() }, headers: deviceHeaders(deviceId, { "X-Platform": "windows" }) }), 400, "INVALID_DEVICE_HEADERS");
    expectError(await call("POST", url, { token, body: { fcmToken: fcm() }, headers: deviceHeaders("bad id with spaces") }), 400, "INVALID_DEVICE_HEADERS");
    expectError(await call("POST", url, { token, body: {}, headers: deviceHeaders(deviceId) }), 400, "VALIDATION_ERROR");
    // A userId in the body is ignored: the member always comes from the access token
    const other = await registerMember();

    const first = await call("POST", url, { token, body: { fcmToken: fcm(), memberId: other.auth.member.id }, headers: deviceHeaders(deviceId) });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const device = first.body.data;
    assert.equal(device.deviceId, deviceId);
    assert.equal(device.platform, "android");
    assert.equal(device.appVersion, "2.4.1");
    assert.equal(device.locale, "en");
    assert.equal(device.osVersion, undefined, "X-OS-Version is no longer used");
    assert.equal(device.pushEnabled, true);
    assert.equal(device.current, true);
    assert.equal(device.fcmToken, undefined, "the FCM token is never returned");
    assert.equal((await myDevices(other.auth.accessToken)).length, 0, "nothing registered for the other member");

    // New token (Firebase rotated it): same device record, updated
    const again = await call("POST", url, { token, body: { fcmToken: fcm() }, headers: deviceHeaders(deviceId, { "X-App-Version": "2.5.0" }) });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.data.id, device.id);
    assert.equal(again.body.data.appVersion, "2.5.0");
    assert.equal((await myDevices(token)).length, 1);
  });

  test("signed-in requests keep the app and OS version current; several devices per member", async () => {
    const m = await registerMember();
    const token = m.auth.accessToken;
    const phone = `phone-${unique()}`;
    const tablet = `tablet-${unique()}`;
    await call("POST", "/api/v1/devices/register", { token, body: { fcmToken: fcm() }, headers: deviceHeaders(phone) });
    await call("POST", "/api/v1/devices/register", { token, body: { fcmToken: fcm() }, headers: deviceHeaders(tablet, { "X-Platform": "ios", "Accept-Language": "ar" }) });

    // The app updated itself: any signed-in request with the new header updates the device
    await call("GET", "/api/v1/profile", { token, headers: deviceHeaders(phone, { "X-App-Version": "3.0.0", "Accept-Language": "ar" }) });
    // Only X-Device-Id here: every header sent is taken as the app's current state
    const devices = await myDevices(token, { "X-Device-Id": phone, "Accept-Language": "ar" });
    assert.equal(devices.length, 2);
    const byId = Object.fromEntries(devices.map((d) => [d.deviceId, d]));
    assert.equal(byId[phone].appVersion, "3.0.0");
    assert.equal(byId[phone].locale, "ar", "language switched in the app");
    assert.equal(byId[phone].current, true);
    assert.equal(byId[tablet].platform, "ios");
    assert.equal(byId[tablet].locale, "ar");
    assert.equal(byId[tablet].current, false);
  });

  test("an FCM token or device used by another member moves to them", async () => {
    const a = await registerMember();
    const b = await registerMember();
    const token = fcm();
    const sharedPhone = `shared-${unique()}`;
    await call("POST", "/api/v1/devices/register", { token: a.auth.accessToken, body: { fcmToken: token }, headers: deviceHeaders(sharedPhone) });
    assert.equal((await myDevices(a.auth.accessToken)).length, 1);

    // B signs in on the same phone: same install, same FCM token
    const res = await call("POST", "/api/v1/devices/register", { token: b.auth.accessToken, body: { fcmToken: token }, headers: deviceHeaders(sharedPhone) });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal((await myDevices(a.auth.accessToken)).length, 0, "A no longer gets notifications on that phone");
    assert.equal((await myDevices(b.auth.accessToken)).length, 1);

    // Same device id but a fresh token (app reinstalled): still moves
    await call("POST", "/api/v1/devices/register", { token: a.auth.accessToken, body: { fcmToken: fcm() }, headers: deviceHeaders(sharedPhone) });
    assert.equal((await myDevices(b.auth.accessToken)).length, 0);
    assert.equal((await myDevices(a.auth.accessToken)).length, 1);
  });

  test("signing out stops notifications to that device", async () => {
    const m = await registerMember();
    const phone = `phone-${unique()}`;
    const tablet = `tablet-${unique()}`;
    // Sign in on the phone (the sign-in remembers X-Device-Id) and register it
    const onPhone = (await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD }, headers: deviceHeaders(phone) })).body.data;
    await call("POST", "/api/v1/devices/register", { token: onPhone.accessToken, body: { fcmToken: fcm() }, headers: deviceHeaders(phone) });
    const onTablet = (await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD }, headers: deviceHeaders(tablet) })).body.data;
    await call("POST", "/api/v1/devices/register", { token: onTablet.accessToken, body: { fcmToken: fcm() }, headers: deviceHeaders(tablet) });
    assert.equal((await myDevices(onTablet.accessToken)).length, 2);

    // Logout on the phone (even without headers: the sign-in knows its device)
    await call("POST", "/api/v1/auth/logout", { body: { refreshToken: onPhone.refreshToken } });
    assert.deepEqual((await myDevices(onTablet.accessToken)).map((d) => d.deviceId), [tablet]);

    // Password change on the tablet: other devices are signed out, the tablet keeps notifications
    await call("POST", "/api/v1/devices/register", { token: m.auth.accessToken, body: { fcmToken: fcm() }, headers: deviceHeaders(`old-${unique()}`) });
    assert.equal((await myDevices(onTablet.accessToken)).length, 2);
    const changed = await call("POST", "/api/v1/auth/change-password", {
      token: onTablet.accessToken,
      body: { currentPassword: PASSWORD, newPassword: "NewPass456!" },
      headers: deviceHeaders(tablet),
    });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.deepEqual((await myDevices(onTablet.accessToken)).map((d) => d.deviceId), [tablet]);
  });
});

describe("inbox and profile", () => {
  test("a new member's inbox is empty; other members' notifications can't be read", async () => {
    const m = await registerMember();
    const inbox = await call("GET", "/api/v1/notifications", { token: m.auth.accessToken });
    assert.equal(inbox.status, 200, JSON.stringify(inbox.body));
    assert.deepEqual(inbox.body.data.items, []);
    assert.equal(inbox.body.data.unreadCount, 0);
    expectError(await call("GET", "/api/v1/notifications"), 401, "AUTH_REQUIRED");
    expectError(await call("POST", "/api/v1/notifications/00000000-0000-0000-0000-000000000000/read", { token: m.auth.accessToken }), 400, "NOTIFICATION_NOT_FOUND");
    expectError(await call("POST", "/api/v1/notifications/not-an-id/read", { token: m.auth.accessToken }), 400, "NOTIFICATION_NOT_FOUND");
    assert.deepEqual((await call("POST", "/api/v1/notifications/read-all", { token: m.auth.accessToken })).body.data, { markedRead: 0 });
    expectGetError(await call("GET", "/api/v1/notifications?pageSize=500", { token: m.auth.accessToken }), "VALIDATION_ERROR", {
      items: [],
      total: 0,
      unreadCount: 0,
      page: 1,
      pageSize: 20,
    });
  });

  test("PATCH /profile changes the name; a new mobile number or email is confirmed with a code", { skip: !SMS_PORT && "set TEST_SMS_PORT" }, async () => {
    const m = await registerMember();
    const other = await registerMember();
    const token = m.auth.accessToken;
    const res = await call("PATCH", "/api/v1/profile", { token, body: { name: "New Name" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.name, "New Name");
    // The same number again is fine; a different one needs a code
    assert.equal((await call("PATCH", "/api/v1/profile", { token, body: { name: "Only Name", phone: m.phone } })).status, 200);
    expectError(await call("PATCH", "/api/v1/profile", { token, body: { phone: uniquePhone() } }), 400, "PHONE_CHANGE_NEEDS_CODE");

    // New number: a code to the NEW number (1 minute), then saved and verified
    const newPhone = uniquePhone();
    const before = smsInbox.filter((x) => x.to === newPhone).length;
    const sent = await call("POST", "/api/v1/profile/phone", { token, body: { phone: `${newPhone.slice(0, 4)} ${newPhone.slice(4)}` } });
    assert.deepEqual([sent.body.data.otpSent, sent.body.data.channel, sent.body.data.expiresInSeconds], [true, "sms", 60]);
    const code = await smsCode(newPhone, before);
    assert.match(smsInbox.filter((x) => x.to === newPhone).at(-1).message, /expires in 1 minute\./);
    expectError(await call("POST", "/api/v1/profile/phone/verify", { token, body: { phone: newPhone, code: code === "000000" ? "111111" : "000000" } }), 400, "OTP_INVALID");
    assert.equal((await call("GET", "/api/v1/profile", { token })).body.data.phone, m.phone, "nothing changed yet");
    const changed = await call("POST", "/api/v1/profile/phone/verify", { token, body: { phone: newPhone, code } });
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.deepEqual([changed.body.data.phone, changed.body.data.phoneVerified], [newPhone, true]);
    expectError(await call("POST", "/api/v1/profile/phone/verify", { token, body: { phone: newPhone, code } }), 400, "OTP_INVALID");
    expectError(await call("POST", "/api/v1/profile/phone", { token, body: { phone: other.phone } }), 400, "PHONE_ALREADY_EXISTS");
    expectError(await call("POST", "/api/v1/profile/phone", { token, body: { phone: newPhone } }), 400, "CONTACT_UNCHANGED");
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { phone: newPhone, password: PASSWORD } })).status, 200, "signs in with the new number");

    // New email: a code to the NEW email
    const newEmail = `changed.${unique()}@example.com`;
    const count = emailCount(newEmail);
    const mailSent = await call("POST", "/api/v1/profile/email", { token, body: { email: newEmail } });
    assert.deepEqual([mailSent.body.data.channel, mailSent.body.data.expiresInSeconds], ["email", 60]);
    const mailCode = await emailCode(newEmail, count);
    expectError(await call("POST", "/api/v1/profile/email", { token, body: { email: other.email } }), 400, "EMAIL_ALREADY_EXISTS");
    const emailChanged = await call("POST", "/api/v1/profile/email/verify", { token, body: { email: newEmail, code: mailCode } });
    assert.deepEqual([emailChanged.body.data.email, emailChanged.body.data.emailVerified], [newEmail, true]);
    assert.equal((await call("POST", "/api/v1/auth/login", { body: { email: newEmail, password: PASSWORD } })).status, 200, "signs in with the new email");
    expectError(await call("POST", "/api/v1/profile/phone", { token, body: { email: newEmail } }), 400, "VALIDATION_ERROR");

    expectError(await call("PATCH", "/api/v1/profile", { token, body: {} }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", "/api/v1/profile", { token, body: { name: "x" } }), 400, "VALIDATION_ERROR");
    expectError(await call("PATCH", "/api/v1/profile", { token, body: { phone: "123" } }), 400, "VALIDATION_ERROR");
    // Email isn't changed by PATCH
    const withEmail = await call("PATCH", "/api/v1/profile", { token, body: { name: "Name Again", email: "hacker@example.com" } });
    assert.equal(withEmail.body.data.email, newEmail);
    expectError(await call("PATCH", "/api/v1/profile", { body: { name: "Anon" } }), 401, "AUTH_REQUIRED");
  });
});

describe("app version and error tracking", () => {
  test("GET /app/version answers without sign-in", async () => {
    const res = await call("GET", "/api/v1/app/version", { headers: { "X-Platform": "ios", "X-App-Version": "0.0.1" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.platform, "ios");
    assert.equal(res.body.data.version, "0.0.1");
    assert.equal(res.body.data.apiVersion, "v1");
    for (const key of ["minVersion", "latestVersion", "updateRequired", "updateAvailable", "storeUrl"]) assert.ok(key in res.body.data, key);
  });

  test("apps below the minimum version get APP_UPDATE_REQUIRED everywhere but /app", { skip: !MIN_APP_VERSION && "set TEST_MIN_APP_VERSION" }, async () => {
    const old = { "X-Platform": "android", "X-App-Version": "0.0.1" };
    const current = { "X-Platform": "android", "X-App-Version": MIN_APP_VERSION };
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "a@b.co", password: "x" }, headers: old }), 400, "APP_UPDATE_REQUIRED");
    expectGetError(await call("GET", "/api/v1/profile", { headers: old }), "APP_UPDATE_REQUIRED", null);
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "a@b.co", password: "x" }, headers: current }), 400, "INVALID_CREDENTIALS");
    const version = await call("GET", "/api/v1/app/version", { headers: old });
    assert.equal(version.body.data.updateRequired, true);
    assert.equal(version.body.data.minVersion, MIN_APP_VERSION);
    // Without a version header, nothing is blocked
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: "a@b.co", password: "x" } }), 400, "INVALID_CREDENTIALS");
  });

  test("unknown paths answer in the standard envelope", async () => {
    expectGetError(await call("GET", "/api/v1/nothing-here"), "ROUTE_NOT_FOUND", null);
    expectError(await call("POST", "/api/v2/auth/login", { body: {} }), 400, "ROUTE_NOT_FOUND");
  });

  test("the app can report errors; they're stored with the device", async () => {
    const deviceId = `crash-${unique()}`;
    const m = await registerMember();
    const res = await call("POST", "/api/v1/app/errors", {
      token: m.auth.accessToken,
      headers: { "X-Device-Id": deviceId, "X-Platform": "android", "X-App-Version": "2.4.1", "Accept-Language": "ar" },
      body: { level: "crash", code: "PROFILE_PARSE_FAILED", message: "type 'Null' is not a subtype of type 'String'", screen: "ProfileScreen" },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    expectError(await call("POST", "/api/v1/app/errors", { body: { level: "boom" } }), 400, "VALIDATION_ERROR");
    if (!DATABASE_URL) return;
    const [row] = await sql("SELECT * FROM api_error_logs WHERE device_id = $1", [deviceId]);
    assert.equal(row.source, "mobile_app");
    assert.equal(row.category, "client_crash");
    assert.equal(row.severity, "critical");
    assert.equal(row.member_id, m.auth.member.id);
    assert.equal(row.app_version, "2.4.1");
    assert.equal(row.locale, "ar");
    assert.equal(row.context.screen, "ProfileScreen");
  });

  test("API errors are logged with their category and the app details", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const deviceId = `log-${unique()}`;
    const headers = { "X-Device-Id": deviceId, "X-Platform": "ios", "X-App-Version": "3.1.0", "Accept-Language": "en" };
    await call("POST", "/api/v1/auth/login", { body: { email: `ghost.${unique()}@example.com`, password: "Whatever1!" }, headers });
    await call("GET", "/api/v1/profile", { headers });
    await call("POST", "/api/v1/auth/register", { body: { name: "No Email" }, headers });
    const rows = await sql("SELECT code, category, status_code, http_method, path, api_version, platform, app_version FROM api_error_logs WHERE device_id = $1 ORDER BY occurred_at", [deviceId]);
    assert.deepEqual(
      rows.map((r) => [r.code, r.category, r.status_code, r.http_method, r.path]),
      [
        ["INVALID_CREDENTIALS", "business", 400, "POST", "/api/v1/auth/login"],
        ["AUTH_REQUIRED", "auth", 401, "GET", "/api/v1/profile"],
        ["VALIDATION_ERROR", "validation", 400, "POST", "/api/v1/auth/register"],
      ],
    );
    assert.ok(rows.every((r) => r.api_version === "v1" && r.platform === "ios" && r.app_version === "3.1.0"));
  });

  test("every sign-in is recorded with the device and app version", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const deviceId = `signin-${unique()}`;
    const headers = { "X-Device-Id": deviceId, "X-Platform": "android", "X-App-Version": "2.5.0", "Accept-Language": "ar" };
    const m = await registerMember();
    await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234!" }, headers });
    const ok = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD }, headers });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const rows = await sql("SELECT * FROM member_sign_ins WHERE device_id = $1 ORDER BY created_at", [deviceId]);
    assert.deepEqual(rows.map((r) => [r.method, r.success, r.failure_code]), [["password", false, "INVALID_CREDENTIALS"], ["password", true, null]]);
    const good = rows[1];
    assert.equal(good.member_id, m.auth.member.id);
    assert.equal(good.device_model, null, "no longer collected");
    assert.equal(good.app_version, "2.5.0");
    assert.equal(good.platform, "android");
    assert.equal(good.locale, "ar");
    assert.ok(good.session_family_id);
    const [reg] = await sql("SELECT method, success FROM member_sign_ins WHERE member_id = $1 AND method = 'register'", [m.auth.member.id]);
    assert.deepEqual({ ...reg }, { method: "register", success: true });
  });
});

describe("activity", () => {
  test("usage sessions add up; repeats and lower reports don't count twice", async () => {
    const m = await registerMember();
    const token = m.auth.accessToken;
    const headers = { "X-Device-Id": `usage-${unique()}`, "X-Platform": "android", "X-App-Version": "2.4.1" };
    const report = (sessionId, durationSeconds, startedAt = new Date(Date.now() - 3600_000).toISOString()) =>
      call("POST", "/api/v1/app/usage", { token, headers, body: { sessionId, startedAt, durationSeconds } });
    const a = `session-a-${unique()}`;
    const b = `session-b-${unique()}`;

    assert.equal((await report(a, 120)).body.data.totalSeconds, 120);
    assert.equal((await report(a, 300)).body.data.totalSeconds, 300);
    assert.equal((await report(a, 300)).body.data.totalSeconds, 300, "same report again");
    assert.equal((await report(a, 100)).body.data.totalSeconds, 300, "an older, lower report");
    assert.equal((await report(b, 60)).body.data.totalSeconds, 360);
    // A later report can't claim more than the time that really passed on the server since the
    // session started (plus 5 minutes of slack), whatever the phone's clock says
    const c = `session-c-${unique()}`;
    assert.equal((await report(c, 60)).body.data.durationSeconds, 60);
    const capped = await report(c, 86_000, new Date(Date.now() - 10 * 86_400_000).toISOString());
    assert.ok(capped.body.data.durationSeconds <= 60 + 300 + 5, JSON.stringify(capped.body));

    // The phone's date is ignored: a clock set days back or ahead doesn't matter
    const d = `session-d-${unique()}`;
    assert.equal((await report(d, 10, new Date(Date.now() - 8 * 86_400_000).toISOString())).status, 200);
    assert.equal((await report(`session-f-${unique()}`, 10, new Date(Date.now() + 30 * 86_400_000).toISOString())).status, 200);
    expectError(await report("short", 10), 400, "VALIDATION_ERROR");
    expectError(await report(`session-e-${unique()}`, -5), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/app/usage", { body: { sessionId: a, startedAt: new Date().toISOString(), durationSeconds: 1 } }), 401, "AUTH_REQUIRED");

    if (!DATABASE_URL) return;
    const [member] = await sql("SELECT app_time_seconds::int AS total, last_active_at FROM members WHERE id = $1", [m.auth.member.id]);
    assert.equal(member.total, 360 + capped.body.data.durationSeconds + 10 + 10);
    // Started "now minus the reported seconds" on the server's clock, not the phone's
    const [session] = await sql("SELECT EXTRACT(EPOCH FROM now() - started_at)::int AS age FROM member_app_sessions WHERE client_session_id = $1", [d]);
    assert.ok(session.age >= 10 && session.age < 120, String(session.age));
    assert.ok(Date.now() - member.last_active_at.getTime() < 60_000);
    const sessions = await sql("SELECT platform, app_version, duration_seconds FROM member_app_sessions WHERE member_id = $1 ORDER BY duration_seconds DESC", [m.auth.member.id]);
    assert.equal(sessions.length, 5);
    assert.deepEqual(sessions.map((x) => x.duration_seconds).sort((x, y) => x - y), [10, 10, 60, 300, capped.body.data.durationSeconds].sort((x, y) => x - y));
    assert.ok(sessions.every((x) => x.platform === "android" && x.app_version === "2.4.1"));
  });

  test("signed-in requests update last active", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember();
    await sql("UPDATE members SET last_active_at = now() - interval '2 days' WHERE id = $1", [m.auth.member.id]);
    assert.equal((await call("GET", "/api/v1/profile", { token: m.auth.accessToken })).status, 200);
    const [row] = await sql("SELECT last_active_at FROM members WHERE id = $1", [m.auth.member.id]);
    assert.ok(Date.now() - row.last_active_at.getTime() < 60_000);
  });
});

describe("two-factor authentication", () => {
  test("setup, enable, every sign-in asks for a code, backup codes, limits, disable", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    assert.equal(m.auth.member.twoFactorEnabled, false);

    // Setup: a secret and the QR URI (not live yet); success carries code OK and a message
    const setup = await call("POST", "/api/v1/auth/2fa/setup", { token, body: {} });
    assert.equal(setup.status, 200, JSON.stringify(setup.body));
    assert.equal(setup.body.code, "OK");
    assert.equal(setup.body.message, "Scan the QR code with your authenticator app.");
    const { secret, otpauthUri } = setup.body.data;
    assert.match(secret, /^[A-Z2-7]{32}$/);
    assert.ok(otpauthUri.startsWith("otpauth://totp/TAM%20Elite%3A") && otpauthUri.includes(`secret=${secret}`), otpauthUri);
    // Still off: sign-in doesn't ask yet
    assert.ok((await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } })).body.data.accessToken);

    // Enable: a wrong code fails (400), the right one turns it on with 10 backup codes
    const code = totp(secret);
    const wrongCode = code === "000000" ? "111111" : "000000";
    expectError(await call("POST", "/api/v1/auth/2fa/enable", { token, body: { code: wrongCode } }), 400, "INVALID_TWO_FACTOR_CODE");
    const enabled = await call("POST", "/api/v1/auth/2fa/enable", { token, body: { code } });
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
    const backup = enabled.body.data.backupCodes;
    assert.equal(backup.length, 10);
    backup.forEach((c) => assert.match(c, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/));
    assert.equal((await call("GET", "/api/v1/profile", { token })).body.data.twoFactorEnabled, true);
    expectError(await call("POST", "/api/v1/auth/2fa/setup", { token, body: {} }), 400, "TWO_FACTOR_ALREADY_ENABLED");

    // Password sign-in: no tokens, a challenge
    const signIn = async () => {
      const res = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD, deviceName: "2FA phone" } });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.code, "TWO_FACTOR_REQUIRED");
      assert.equal(res.body.message, "Enter the code from your authenticator app.");
      assert.equal(res.body.data.twoFactorRequired, true);
      assert.equal(res.body.data.expiresInSeconds, 300);
      assert.equal(res.body.data.accessToken, undefined, "no tokens before the code");
      return res.body.data.challengeToken;
    };
    const challenge = await signIn();
    // The challenge is never an access token
    expectError(await call("GET", "/api/v1/profile", { token: challenge }), 401, "TOKEN_INVALID");
    // The code used to enable can't be used again
    expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: challenge, code } }), 400, "INVALID_TWO_FACTOR_CODE");
    // A backup code signs in, once
    const verified = await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: challenge, backupCode: backup[0].toLowerCase() } });
    assert.equal(verified.status, 200, JSON.stringify(verified.body));
    assert.equal(verified.body.code, "OK");
    assert.ok(verified.body.data.accessToken && verified.body.data.refreshToken);
    assert.equal(verified.body.data.member.twoFactorEnabled, true);
    // The challenge worked once
    const reused = await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: challenge, backupCode: backup[1] } });
    expectError(reused, 400, "TWO_FACTOR_CHALLENGE_EXPIRED");
    // The backup code worked once
    const second = await signIn();
    expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: second, backupCode: backup[0] } }), 400, "INVALID_TWO_FACTOR_CODE");
    const ar = await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: second, backupCode: "ZZZZ-ZZZZ" }, lang: "ar" });
    assert.equal(ar.body.message, "الرمز غير صحيح. تحقّق من تطبيق المصادقة وحاول مرة أخرى.");

    // Email-code sign-in asks too
    const before = emailCount(m.email);
    await call("POST", "/api/v1/auth/otp/send", { body: { email: m.email } });
    const emailed = await emailCode(m.email, before);
    const byCode = await call("POST", "/api/v1/auth/otp/verify", { body: { email: m.email, code: emailed } });
    assert.equal(byCode.body.code, "TWO_FACTOR_REQUIRED", JSON.stringify(byCode.body));

    if (DATABASE_URL) {
      // A challenge older than 5 minutes: 400 (never 401)
      const old = await signIn();
      await sql("UPDATE members SET two_factor_challenge_expires_at = now() - interval '1 second' WHERE email = $1", [m.email]);
      expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: old, backupCode: backup[1] } }), 400, "TWO_FACTOR_CHALLENGE_EXPIRED");
      // 5 wrong codes within 15 minutes: locked (even a right code is refused), then unlocked
      await sql("UPDATE members SET two_factor_failed_attempts = 0, two_factor_failed_since = NULL WHERE email = $1", [m.email]);
      const locked = await signIn();
      for (let i = 1; i <= 4; i++) {
        expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: locked, backupCode: `WRNG-${i}ABC` } }), 400, "INVALID_TWO_FACTOR_CODE");
      }
      expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: locked, backupCode: "WRNG-5ABC" } }), 400, "TOO_MANY_ATTEMPTS");
      expectError(await call("POST", "/api/v1/auth/2fa/verify", { body: { challengeToken: locked, backupCode: backup[1] } }), 400, "TOO_MANY_ATTEMPTS");
      await sql("UPDATE members SET two_factor_locked_until = NULL WHERE email = $1", [m.email]);
      // Secrets are stored encrypted, backup codes as hashes
      const row = (await sql("SELECT two_factor_secret FROM members WHERE email = $1", [m.email]))[0];
      assert.ok(row.two_factor_secret.startsWith("v1:") && !row.two_factor_secret.includes(secret));
    }

    // Disable with a backup code: sign-in stops asking
    const signedIn = verified.body.data.accessToken;
    expectError(await call("POST", "/api/v1/auth/2fa/disable", { token: signedIn, body: {} }), 400, "VALIDATION_ERROR");
    const off = await call("POST", "/api/v1/auth/2fa/disable", { token: signedIn, body: { backupCode: backup[2] } });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual([off.body.code, off.body.data], ["OK", null]);
    expectError(await call("POST", "/api/v1/auth/2fa/disable", { token: signedIn, body: { backupCode: backup[3] } }), 400, "TWO_FACTOR_NOT_ENABLED");
    const normal = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } });
    assert.ok(normal.body.data.accessToken, JSON.stringify(normal.body));
    assert.equal(normal.body.data.member.twoFactorEnabled, false);
  });
});

describe("categories and what members open", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("main list, sub-categories one level at a time, locks by plan; most-opened first; 'for you'; activity once per 10 s", async () => {
    const m = await registerMember({ phone: null }); // Free card
    const token = m.auth.accessToken;
    const stamp = unique();
    const insert = async (values) =>
      (await sql(
        `INSERT INTO categories (parent_id, name_en, name_ar, icon, sort_order, restricted) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        values,
      ))[0].id;
    const a = await insert([null, `A ${stamp}`, `أ ${stamp}`, "🍽️", 100000, false]);
    const b = await insert([null, `B ${stamp}`, `ب ${stamp}`, "💆", 100010, false]);
    const vip = await insert([a, `VIP ${stamp}`, `ف ${stamp}`, "👑", 10, true]);
    await sql(`INSERT INTO category_card_types (category_id, card_type_key) VALUES ($1, 'vip')`, [vip]);
    // The app sends only categories with an open branch that has a live offer: one in the VIP sub-category, one in B
    const [{ id: owner }] = await sql(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Owner ${stamp}`, a]);
    await sql(`INSERT INTO partner_branches (partner_id, name_en, name_ar, category_id) VALUES ($1, 'In VIP', 'In VIP', $2), ($1, 'In B', 'In B', $3)`, [owner, vip, b]);
    await sql(`INSERT INTO offers (partner_id, title_en, title_ar) VALUES ($1, $2, $2)`, [owner, `Deal ${stamp}`]);
    // An active category with nothing in it isn't sent
    const emptyMain = await insert([null, `Empty ${stamp}`, `فارغ ${stamp}`, "🫙", 100020, false]);

    const get = async (path, lang) => (await call("GET", `/api/v1/categories${path}`, { token, lang })).body;
    // Every main category, page by page
    const mains = async (lang) => {
      const all = [];
      for (let page = 1; ; page++) {
        const data = (await get(`?page=${page}&pageSize=50`, lang)).data;
        all.push(...data.items);
        if (!data.hasMore) return all;
      }
    };

    // Main categories only: no children in the list, but they say whether there are sub-categories
    let list = await mains();
    assert.ok(list.every((c) => c.parentId === null && !("children" in c)), "only main categories");
    assert.ok(!list.some((c) => c.id === vip));
    assert.ok(!list.some((c) => c.id === emptyMain), "nothing in it: not sent");
    const mainA = list.find((c) => c.id === a);
    assert.equal(mainA.hasSubCategories, true);
    assert.equal(mainA.subCategoryCount, 1);
    // ...and come with their sub-categories and details
    assert.deepEqual(mainA.subCategories.map((c) => [c.id, c.name, c.parentId, c.isLocked]), [[vip, `VIP ${stamp}`, a, true]]);
    assert.deepEqual(list.find((c) => c.id === b).subCategories, []);
    assert.equal(list.find((c) => c.id === b).hasSubCategories, false);
    const order = () => list.map((c) => c.id).filter((id) => id === a || id === b);
    assert.deepEqual(order(), [a, b], "dashboard order before any use");

    // Opening A: its sub-categories (VIP); locked for a Free member
    let sub = (await get(`/${a}`)).data;
    assert.equal(sub.category.id, a);
    assert.deepEqual(sub.category.path, [`A ${stamp}`]);
    assert.deepEqual(sub.subCategories.map((c) => c.id), [vip]);
    const locked = sub.subCategories[0];
    assert.equal(locked.isLocked, true, "Free member: VIP-only is locked but shown");
    assert.deepEqual(locked.availableOn.map((p) => p.key), ["vip"]);
    assert.equal(locked.hasSubCategories, false, "two levels: a sub-category has none of its own");
    assert.equal(locked.parentId, a);
    sub = (await get(`/${vip}`)).data;
    assert.deepEqual([sub.category.path, sub.subCategories], [[`A ${stamp}`, `VIP ${stamp}`], []]);
    // A category with nothing under it: an empty list
    assert.deepEqual((await get(`/${b}`)).data.subCategories, []);

    // Opening B (API) makes it come first; the same again within 10 s isn't counted twice
    assert.equal((await call("POST", "/api/v1/app/activity", { token, body: { type: "category", categoryId: b } })).body.data.recorded, true);
    assert.equal((await call("POST", "/api/v1/app/activity", { token, body: { type: "category", categoryId: b } })).body.data.recorded, false);
    list = await mains();
    assert.deepEqual(order(), [b, a], "most opened first");
    let forYou = (await get("/for-you")).data.items;
    assert.equal(forYou[0].id, b);
    assert.deepEqual(forYou[0].path, [`B ${stamp}`]);
    // Locked categories never appear in "for you"
    await sql(`INSERT INTO member_usage_events (member_id, kind, category_id) SELECT $1, 'category', $2 FROM generate_series(1, 5)`, [m.auth.member.id, vip]);
    forYou = (await get("/for-you")).data.items;
    assert.ok(!forYou.some((c) => c.id === vip));
    list = await mains();
    assert.deepEqual(order(), [a, b], "a main category counts what's opened in its sub-categories (5 in VIP > 1 in B)");
    // Arabic names
    const ar = await mains("ar");
    assert.ok(ar.some((c) => c.name === `ب ${stamp}`));
    assert.deepEqual((await get(`/${vip}`, "ar")).data.category.path, [`أ ${stamp}`, `ف ${stamp}`]);

    // Screens and bad input
    assert.equal((await call("POST", "/api/v1/app/activity", { token, body: { type: "screen", screen: "Offers" } })).body.data.recorded, true);
    expectError(await call("POST", "/api/v1/app/activity", { token, body: { type: "screen", screen: "bad screen!" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/app/activity", { token, body: { type: "category", categoryId: "00000000-0000-0000-0000-000000000000" } }), 400, "CATEGORY_NOT_FOUND");
    expectError(await call("POST", "/api/v1/app/activity", { body: { type: "screen", screen: "home" } }), 401, "AUTH_REQUIRED");
    expectError(await call("GET", `/api/v1/categories/${a}`), 401, "AUTH_REQUIRED");
    const [screen] = await sql(`SELECT screen FROM member_usage_events WHERE member_id = $1 AND kind = 'screen'`, [m.auth.member.id]);
    assert.equal(screen.screen, "offers");

    // Unknown id: success false with CATEGORY_NOT_FOUND (a GET never breaks the screen)
    const missing = await get("/00000000-0000-0000-0000-000000000000");
    assert.equal(missing.success, false);
    assert.equal(missing.code, "CATEGORY_NOT_FOUND");
    assert.deepEqual(missing.data, { category: null, subCategories: [] });

    // Inactive: gone from the app (with everything under it)
    await sql(`UPDATE categories SET is_active = false WHERE id IN ($1, $2)`, [a, b]);
    list = await mains();
    assert.ok(!list.some((c) => [a, b].includes(c.id)));
    assert.equal((await get(`/${vip}`)).code, "CATEGORY_NOT_FOUND", "its parent is off, so it's off too");
    assert.ok(!(await get("/for-you")).data.items.some((c) => [a, b, vip].includes(c.id)));
  });
});

describe("category pages, offers and My List", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("pages of main categories with icon, picture and offer count; a category's offers; offer details; like and remove", async () => {
    const m = await registerMember({ phone: null }); // Free card
    const token = m.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 1"/></svg>';
    const main = await one(
      `INSERT INTO categories (name_en, name_ar, sort_order, icon_key, icon_auto, icon_svg) VALUES ($1, $2, 1, 'dining', true, $3) RETURNING id`,
      [`Food ${stamp}`, `طعام ${stamp}`, svg],
    );
    const sub = await one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $3) RETURNING id`, [main, `Sushi ${stamp}`, `سوشي ${stamp}`]);
    const vipSub = await one(`INSERT INTO categories (parent_id, name_en, name_ar, restricted) VALUES ($1, $2, $3, true) RETURNING id`, [main, `VIP ${stamp}`, `ف ${stamp}`]);
    await sql(`INSERT INTO category_card_types (category_id, card_type_key) VALUES ($1, 'vip')`, [vipSub]);
    // The partner is in Food; its branches in sub-categories: Sushi (two) and VIP. An offer is in the
    // categories of the branches it's valid at.
    const partner = await one(`INSERT INTO partners (name_en, name_ar, phone, category_id) VALUES ($1, $2, '+974 4444 0000', $3) RETURNING id`, [
      `Sushiminto ${stamp}`,
      `سوشيمينتو ${stamp}`,
      main,
    ]);
    const branch = (name, lat, lng, order, categoryId) =>
      one(
        `INSERT INTO partner_branches (partner_id, name_en, name_ar, latitude, longitude, sort_order, category_id) VALUES ($1, $2, $2, $3, $4, $5, $6) RETURNING id`,
        [partner, name, lat, lng, order, categoryId],
      );
    const pearl = await branch("Porto Arabia", 25.3705, 51.5512, 10, sub);
    const souq = await branch("Souq Waqif", 25.2867, 51.5333, 20, sub);
    const vipLounge = await branch("VIP Lounge", 25.32, 51.52, 30, vipSub);
    const offer = async (branchIds, title, extra = "") => {
      const id = await one(
        `INSERT INTO offers (partner_id, title_en, title_ar, description_en, original_price, offer_price, all_branches ${extra ? ", valid_to" : ""})
         VALUES ($1, $2, $2, 'All you can eat', 199, 60, false ${extra ? `, ${extra}` : ""}) RETURNING id`,
        [partner, title],
      );
      await sql(`INSERT INTO offer_branches (offer_id, branch_id) SELECT $1, unnest($2::uuid[])`, [id, branchIds]);
      return id;
    };
    const live = await offer([pearl, souq], `Buy 1 get 1 ${stamp}`);
    const ended = await offer([pearl], `Ended ${stamp}`, "CURRENT_DATE - 1");
    const locked = await offer([vipLounge], `VIP only ${stamp}`);
    const key = `offers/2026/09/${live}`;
    await sql(
      `INSERT INTO attachments (owner_type, owner_id, purpose, mime_type, size_bytes, width, height, storage_key, variants)
       VALUES ('offer', $1, 'cover', 'image/webp', 1000, 1200, 800, $2, $3)`,
      [live, key, JSON.stringify({ small: { key: `${key}-small.webp` }, medium: { key: `${key}-medium.webp` }, large: { key: `${key}-large.webp` } })],
    );

    // Pages of main categories (home: the first few; "View all": 10 a page)
    const first = (await call("GET", "/api/v1/categories?pageSize=1", { token })).body.data;
    assert.equal(first.items.length, 1);
    assert.equal(first.pageSize, 1);
    assert.ok(first.total >= 1);
    assert.equal(first.hasMore, first.total > 1);
    assert.equal((await call("GET", "/api/v1/categories", { token })).body.data.pageSize, 10, "10 a page by default");
    let found;
    for (let page = 1; !found; page++) {
      const data = (await call("GET", `/api/v1/categories?page=${page}&pageSize=100`, { token })).body.data;
      found = data.items.find((c) => c.id === main);
      if (!data.hasMore) break;
    }
    assert.ok(found, "the new main category is listed");
    assert.equal(found.iconKey, "dining");
    assert.equal(found.iconSvg, svg);
    assert.equal(found.offerCount, 2, "live offers in it and under it (not the ended one)");
    assert.equal(found.image, null);
    const tooMany = (await call("GET", "/api/v1/categories?pageSize=500", { token })).body;
    assert.equal(tooMany.success, false);
    assert.equal(tooMany.code, "VALIDATION_ERROR");

    // A category's offers: it and everything under it; a VIP-only one is locked for a Free member
    const offers = (await call("GET", `/api/v1/categories/${main}/offers`, { token })).body.data;
    assert.equal(offers.total, 2);
    assert.deepEqual(offers.items.map((o) => o.id).sort(), [live, locked].sort());
    const card = offers.items.find((o) => o.id === live);
    assert.equal(card.savings, 139);
    assert.equal(card.originalPrice, 199);
    assert.equal(card.offerPrice, 60);
    assert.equal(card.currency, "QAR");
    assert.equal(card.partner.location, "Porto Arabia", "the first branch without the member's location");
    assert.deepEqual([card.branch.id, card.branch.latitude, card.branch.longitude, card.branch.distanceKm, card.branchCount], [pearl, 25.3705, 51.5512, null, 2]);
    assert.equal(card.branch.phone, "+974 4444 0000", "the partner's phone when the branch has none");
    // Near Souq Waqif: that branch comes first, with the distance
    const near = (await call("GET", `/api/v1/categories/${main}/offers?lat=25.2870&lng=51.5330`, { token })).body.data.items.find((o) => o.id === live);
    assert.deepEqual([near.branch.id, near.partner.location], [souq, "Souq Waqif"]);
    assert.ok(near.branch.distanceKm < 0.1, String(near.branch.distanceKm));
    const half = (await call("GET", `/api/v1/categories/${main}/offers?lat=25.28`, { token })).body;
    assert.deepEqual([half.success, half.code], [false, "VALIDATION_ERROR"]);
    assert.equal(card.isLiked, false);
    assert.equal(card.isLocked, false);
    assert.ok(card.image.small.endsWith(`/${key}-small.webp`), card.image.small);
    assert.equal(offers.items.find((o) => o.id === locked).isLocked, true);
    assert.equal((await call("GET", `/api/v1/categories/${sub}/offers`, { token })).body.data.total, 1);

    // Details; an ended offer isn't available
    const detail = (await call("GET", `/api/v1/offers/${live}`, { token, lang: "en" })).body.data;
    assert.equal(detail.description, "All you can eat");
    assert.deepEqual(detail.categoryPath, [`Food ${stamp}`, `Sushi ${stamp}`]);
    assert.deepEqual(detail.gallery, []);
    assert.deepEqual([detail.terms, detail.partner.menu], [[], null], "no terms, no menu");
    await sql(`UPDATE offers SET terms_en = ARRAY['Dine-in only', 'Not on holidays'], terms_ar = ARRAY['داخل المطعم فقط'] WHERE id = $1`, [live]);
    assert.deepEqual((await call("GET", `/api/v1/offers/${live}`, { token, lang: "en" })).body.data.terms, ["Dine-in only", "Not on holidays"]);
    assert.deepEqual((await call("GET", `/api/v1/offers/${live}`, { token, lang: "ar" })).body.data.terms, ["داخل المطعم فقط"]);
    assert.deepEqual(detail.branches.map((b) => b.name), ["Porto Arabia", "Souq Waqif"]);
    const nearDetail = (await call("GET", `/api/v1/offers/${live}?lat=25.2870&lng=51.5330`, { token })).body.data;
    assert.deepEqual(nearDetail.branches.map((b) => b.name), ["Souq Waqif", "Porto Arabia"], "nearest first");
    assert.ok(nearDetail.branches[1].distanceKm > 9 && nearDetail.branches[1].distanceKm < 11, String(nearDetail.branches[1].distanceKm));

    // Only at some branches: the others aren't listed; a closed branch disappears, and an offer
    // left with no open branch isn't shown at all
    const onlySouq = await offer([souq], `Souq only ${stamp}`);
    let limited = (await call("GET", `/api/v1/offers/${onlySouq}`, { token })).body.data;
    assert.deepEqual([limited.branches.map((b) => b.id), limited.branchCount], [[souq], 1]);
    await sql(`UPDATE partner_branches SET status = 'inactive' WHERE id = $1`, [souq]);
    assert.equal((await call("GET", `/api/v1/offers/${live}`, { token })).body.data.branchCount, 1, "a closed branch isn't sent");
    limited = (await call("GET", `/api/v1/offers/${onlySouq}`, { token })).body;
    assert.deepEqual([limited.success, limited.code], [false, "OFFER_NOT_FOUND"]);
    assert.equal((await call("GET", `/api/v1/categories/${sub}/offers`, { token })).body.data.total, 1);
    await sql(`UPDATE partner_branches SET status = 'active' WHERE id = $1`, [souq]);
    await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [onlySouq]);

    // The offer page: "Call" (branch phone / email, else the partner's), "Info" (pin + directions),
    // the chosen branch first (branchId), and "Menu" (this offer first, then the place's others)
    await sql(`UPDATE partners SET email = 'hello@sushiminto.qa' WHERE id = $1`, [partner]);
    await sql(`UPDATE partner_branches SET email = 'souq@sushiminto.qa', phones = ARRAY['+974 5555 0000', '+974 3333 1111'] WHERE id = $1`, [souq]);
    let page = (await call("GET", `/api/v1/offers/${live}?branchId=${souq}`, { token })).body.data;
    assert.equal("branch" in page, false, "details: the shown branch is branches[0]");
    assert.deepEqual([page.branches[0].id, page.branches[0].phone, page.branches[0].email], [souq, "+974 5555 0000", "souq@sushiminto.qa"]);
    assert.deepEqual(page.branches[0].phones, ["+974 5555 0000", "+974 3333 1111"], "every number, main first");
    assert.deepEqual(page.branches[1].phones, ["+974 4444 0000"], "none of its own: the partner's");
    // Opening hours (Monday first) and open now, from the server's clock
    assert.deepEqual([page.branches[0].openingHours, page.branches[0].isOpenNow], [null, null], "not set");
    const week = (slots) => JSON.stringify([1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, slots })));
    await sql(`UPDATE partner_branches SET opening_hours = $2 WHERE id = $1`, [souq, week([{ opens: "00:00", closes: "24:00" }])]);
    let souqHours = (await call("GET", `/api/v1/offers/${live}?branchId=${souq}`, { token })).body.data.branches[0];
    assert.equal(souqHours.isOpenNow, true);
    assert.deepEqual(souqHours.openingHours.map((d) => d.name), ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
    assert.equal(souqHours.openingHours.filter((d) => d.isToday).length, 1);
    await sql(`UPDATE partner_branches SET opening_hours = $2 WHERE id = $1`, [souq, week([])]);
    souqHours = (await call("GET", `/api/v1/offers/${live}?branchId=${souq}`, { token, lang: "ar" })).body.data.branches[0];
    assert.deepEqual([souqHours.isOpenNow, souqHours.openingHours[0].closed, souqHours.openingHours[0].name], [false, true, "الاثنين"]);
    await sql(`UPDATE partner_branches SET opening_hours = NULL WHERE id = $1`, [souq]);
    assert.equal(page.branches[0].directionsUrl, "https://www.google.com/maps/search/?api=1&query=25.2867,51.5333");
    assert.deepEqual(page.branches.map((b) => b.id), [souq, pearl], "the chosen branch first");
    assert.deepEqual([page.branches[1].email, page.partner.email], ["hello@sushiminto.qa", "hello@sushiminto.qa"], "the partner's email when the branch has none");
    const pearlOnly = await offer([pearl], `Pearl only ${stamp}`);
    let menu = (await call("GET", `/api/v1/offers/${live}/menu?branchId=${souq}`, { token })).body.data;
    assert.equal(menu.branch.id, souq);
    assert.deepEqual(menu.items.map((o) => [o.id, o.isOpened]), [[live, true]], "at Souq Waqif: not the Pearl-only or VIP Lounge offers");
    const pearlOnly2 = await offer([pearl], `Pearl only 2 ${stamp}`);
    menu = (await call("GET", `/api/v1/offers/${live}/menu?branchId=${pearl}`, { token })).body.data;
    assert.equal(menu.items[0].id, live);
    assert.deepEqual(menu.items.slice(1).map((o) => o.id).sort(), [pearlOnly, pearlOnly2].sort());
    assert.equal(menu.total, 3);
    // Pages: the opened offer counts as the first item
    const menu1 = (await call("GET", `/api/v1/offers/${live}/menu?branchId=${pearl}&pageSize=2`, { token })).body.data;
    const menu2 = (await call("GET", `/api/v1/offers/${live}/menu?branchId=${pearl}&pageSize=2&page=2`, { token })).body.data;
    assert.deepEqual([menu1.items.length, menu1.hasMore, menu2.items.length, menu2.hasMore], [2, true, 1, false]);
    assert.equal(new Set([...menu1.items, ...menu2.items].map((o) => o.id)).size, 3);
    await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [pearlOnly2]);
    const endedMenu = (await call("GET", `/api/v1/offers/${ended}/menu`, { token })).body;
    assert.deepEqual([endedMenu.success, endedMenu.code], [false, "OFFER_NOT_FOUND"]);
    await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [pearlOnly]);
    const gone = (await call("GET", `/api/v1/offers/${ended}`, { token })).body;
    assert.equal(gone.success, false);
    assert.equal(gone.code, "OFFER_NOT_FOUND");

    // My List: like (twice is fine), shown with the heart, listed last-liked first
    const like = (id) => call("POST", "/api/v1/my-list", { token, body: { offerId: id } });
    assert.deepEqual((await like(live)).body.data, { offerId: live, isLiked: true });
    assert.equal((await like(live)).status, 200);
    await like(locked);
    expectError(await like(ended), 400, "OFFER_NOT_FOUND");
    assert.equal((await call("GET", `/api/v1/offers/${live}`, { token })).body.data.isLiked, true);
    let list = (await call("GET", "/api/v1/my-list", { token })).body.data;
    assert.deepEqual(list.items.map((o) => o.id), [locked, live]);
    assert.equal(list.total, 2);

    // Only active offers reach the app: a deactivated one leaves My List (the like is kept) and comes back with it
    await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [live]);
    list = (await call("GET", "/api/v1/my-list", { token })).body.data;
    assert.deepEqual([list.items.map((o) => o.id), list.total], [[locked], 1]);
    assert.equal((await call("GET", `/api/v1/categories/${main}/offers`, { token })).body.data.total, 1);
    await sql(`UPDATE offers SET status = 'active' WHERE id = $1`, [live]);
    assert.equal((await call("GET", "/api/v1/my-list", { token })).body.data.total, 2);
    // An inactive partner or category hides its offers too
    await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    assert.equal((await call("GET", "/api/v1/my-list", { token })).body.data.total, 0);
    await sql(`UPDATE partners SET status = 'active' WHERE id = $1`, [partner]);
    await sql(`UPDATE categories SET is_active = false WHERE id = $1`, [sub]);
    assert.deepEqual((await call("GET", "/api/v1/my-list", { token })).body.data.items.map((o) => o.id), [locked]);
    await sql(`UPDATE categories SET is_active = true WHERE id = $1`, [sub]);
    // Removing works on any offer
    await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [live]);
    assert.deepEqual((await call("DELETE", `/api/v1/my-list/${live}`, { token })).body.data, { offerId: live, isLiked: false });
    list = (await call("GET", "/api/v1/my-list", { token })).body.data;
    assert.deepEqual(list.items.map((o) => o.id), [locked]);
    const [kept] = await sql(`SELECT removed_at FROM member_favorite_offers WHERE member_id = $1 AND offer_id = $2`, [m.auth.member.id, live]);
    assert.ok(kept.removed_at, "removed from the list, never deleted");
    expectError(await call("DELETE", "/api/v1/my-list/00000000-0000-0000-0000-000000000000", { token }), 400, "OFFER_NOT_FOUND");
    expectError(await call("GET", "/api/v1/my-list"), 401, "AUTH_REQUIRED");

    // Partners: the list (in a category, nearest first) and one partner with its branches and offers
    const found2 = (await call("GET", `/api/v1/partners?categoryId=${main}&lat=25.2870&lng=51.5330`, { token })).body.data;
    const card2 = found2.items.find((p) => p.id === partner);
    assert.ok(card2, JSON.stringify(found2));
    // "Buy 1 get 1" was switched off above: only the VIP Lounge still has an offer, so only it is sent
    assert.deepEqual([card2.category.id, card2.category.iconSvg, card2.isLocked, card2.branchCount, card2.branch.id], [main, svg, false, 1, vipLounge]);
    assert.equal("branches" in card2, false, "the list has the nearest branch only");
    assert.equal((await call("GET", `/api/v1/partners?categoryId=${vipSub}`, { token })).body.data.items.some((p) => p.id === partner), true, "a branch in the sub-category");
    assert.equal((await call("GET", `/api/v1/partners?search=${encodeURIComponent(`Sushiminto ${stamp}`)}`, { token })).body.data.total, 1);
    const place = (await call("GET", `/api/v1/partners/${partner}`, { token })).body.data;
    assert.deepEqual([place.name, place.phone, place.email], [`Sushiminto ${stamp}`, "+974 4444 0000", "hello@sushiminto.qa"]);
    // Only branches with a live offer (Porto Arabia and Souq Waqif have none while "Buy 1 get 1" is off)
    assert.deepEqual(place.branches.map((b) => [b.name, b.category.id]), [["VIP Lounge", vipSub]]);
    assert.deepEqual(place.offers.map((o) => o.id), [locked], "only offers available now");

    // The flow: category -> (sub-category ->) partners -> branches -> offers, and each by its own id
    const missing = (res, code) => assert.deepEqual([res.status, res.body.success, res.body.code], [200, false, code], JSON.stringify(res.body));
    await sql(`UPDATE offers SET status = 'active' WHERE id = $1`, [live]);
    const subs = (await call("GET", `/api/v1/categories/${main}/sub-categories`, { token })).body.data;
    assert.deepEqual([subs.category.id, subs.items.map((c) => c.id).sort()], [main, [sub, vipSub].sort()]);
    const inSub = (await call("GET", `/api/v1/categories/${sub}/partners`, { token })).body.data;
    assert.deepEqual([inSub.category.id, inSub.category.path, inSub.items.map((p) => p.id)], [sub, [`Food ${stamp}`, `Sushi ${stamp}`], [partner]]);
    missing(await call("GET", "/api/v1/categories/00000000-0000-0000-0000-000000000000/partners", { token }), "CATEGORY_NOT_FOUND");
    let branchList = (await call("GET", `/api/v1/partners/${partner}/branches?sort=asc`, { token })).body.data;
    assert.deepEqual([branchList.partner.id, branchList.items.map((b) => b.id)], [partner, [pearl, souq, vipLounge]]);
    assert.deepEqual(branchList.items.map((b) => [b.offerCount, b.isLocked]), [[1, false], [1, false], [1, true]], "offers at each branch; the VIP one is locked");
    branchList = (await call("GET", `/api/v1/partners/${partner}/branches?categoryId=${sub}&lat=25.2870&lng=51.5330&sort=nearby`, { token })).body.data;
    assert.deepEqual(branchList.items.map((b) => b.id), [souq, pearl], "only the sub-category's, nearest first");
    let partnerOffers = (await call("GET", `/api/v1/partners/${partner}/offers`, { token })).body.data;
    assert.deepEqual([partnerOffers.partner.id, partnerOffers.items.map((o) => o.id).sort(), partnerOffers.total], [partner, [live, locked].sort(), 2]);
    partnerOffers = (await call("GET", `/api/v1/partners/${partner}/offers?branchId=${souq}`, { token })).body.data;
    assert.deepEqual([partnerOffers.items.map((o) => o.id), partnerOffers.items[0].branch.id], [[live], souq]);
    assert.deepEqual((await call("GET", `/api/v1/partners/${partner}/offers?categoryId=${vipSub}`, { token })).body.data.items.map((o) => o.id), [locked]);
    missing(await call("GET", `/api/v1/partners/${partner}/offers?branchId=${m.auth.member.id}`, { token }), "BRANCH_NOT_FOUND");
    const oneBranch = (await call("GET", `/api/v1/branches/${souq}`, { token })).body.data;
    assert.deepEqual(
      [oneBranch.id, oneBranch.phones, oneBranch.offerCount, oneBranch.partner.id, oneBranch.partner.category.id, oneBranch.partner.menu],
      [souq, ["+974 5555 0000", "+974 3333 1111"], 1, partner, main, null],
    );
    // A branch's logo: its own, else the partner's
    assert.equal(oneBranch.logo, null, "neither has a logo");
    const logoKey = (owner) => `branches/2026/10/${owner}`;
    const addLogo = (type, owner) =>
      sql(
        `INSERT INTO attachments (owner_type, owner_id, purpose, mime_type, size_bytes, width, height, storage_key, variants) VALUES ($1, $2, 'logo', 'image/webp', 1000, 400, 400, $3, $4)`,
        [type, owner, logoKey(owner), JSON.stringify({ small: { key: `${logoKey(owner)}-small.webp` } })],
      );
    await addLogo("partner", partner);
    await addLogo("branch", pearl);
    const logos = (await call("GET", `/api/v1/partners/${partner}/branches`, { token })).body.data.items;
    assert.ok(logos.find((b) => b.id === pearl).logo.small.endsWith(`${logoKey(pearl)}-small.webp`), "its own");
    assert.ok(logos.find((b) => b.id === souq).logo.small.endsWith(`${logoKey(partner)}-small.webp`), "the partner's");
    assert.ok((await call("GET", `/api/v1/branches/${pearl}`, { token })).body.data.logo.small.endsWith(`${logoKey(pearl)}-small.webp`), "the page header");

    // The branch page: title, Call / Menu / Info objects, the offers here and the description
    assert.equal(oneBranch.title, `Sushiminto ${stamp} - Souq Waqif`);
    assert.deepEqual(oneBranch.call, { phone: "+974 5555 0000", phones: ["+974 5555 0000", "+974 3333 1111"], email: "souq@sushiminto.qa" });
    assert.equal(oneBranch.menu, null);
    assert.deepEqual(
      [oneBranch.info.address, oneBranch.info.phones, oneBranch.info.latitude, oneBranch.info.openingHours, oneBranch.info.isOpenNow],
      ["", ["+974 5555 0000", "+974 3333 1111"], 25.2867, null, null],
    );
    assert.equal(oneBranch.info.directionsUrl, "https://www.google.com/maps/search/?api=1&query=25.2867,51.5333");
    assert.deepEqual([oneBranch.offers.map((o) => o.id), oneBranch.offers[0].branch.id, oneBranch.description], [[live], souq, ""]);
    await sql(`UPDATE partners SET description_en = 'Fresh sushi daily', description_ar = 'سوشي طازج يوميًا' WHERE id = $1`, [partner]);
    const menuKey = `partners/2026/10/${partner}.pdf`;
    await sql(
      `INSERT INTO attachments (owner_type, owner_id, purpose, mime_type, size_bytes, storage_key) VALUES ('partner', $1, 'menu', 'application/pdf', 1000, $2)`,
      [partner, menuKey],
    );
    const withMenu = (await call("GET", `/api/v1/branches/${souq}`, { token, lang: "ar" })).body.data;
    assert.equal(withMenu.description, "سوشي طازج يوميًا");
    assert.deepEqual([withMenu.menu.type, withMenu.menu.url.endsWith(`/${menuKey}`), withMenu.partner.menu.type], ["pdf", true, "pdf"]);
    assert.equal((await call("GET", `/api/v1/partners/${partner}`, { token })).body.data.description, "Fresh sushi daily");
    const atVip = (await call("GET", `/api/v1/branches/${vipLounge}/offers`, { token })).body.data;
    assert.deepEqual([atVip.branch.id, atVip.items.map((o) => o.id), atVip.items[0].branch.id, atVip.items[0].isLocked], [vipLounge, [locked], vipLounge, true]);
    const allBranches = (await call("GET", `/api/v1/branches?categoryId=${main}&lat=25.2870&lng=51.5330`, { token })).body.data;
    assert.deepEqual([allBranches.total, allBranches.items[0].id], [3, souq], "every branch in the category, nearest first");
    assert.equal((await call("GET", `/api/v1/branches?search=${encodeURIComponent(`Sushiminto ${stamp}`)}&pageSize=2`, { token })).body.data.hasMore, true);
    const allOffers = (await call("GET", `/api/v1/offers?search=${encodeURIComponent(`Sushiminto ${stamp}`)}`, { token })).body.data;
    assert.deepEqual(allOffers.items.map((o) => o.id).sort(), [live, locked].sort());
    missing(await call("GET", "/api/v1/branches/not-a-uuid", { token }), "BRANCH_NOT_FOUND");

    // /branches/{id}/offers also has the place page: title, call, menu, info, description
    const pageWithOffers = (await call("GET", `/api/v1/branches/${souq}/offers`, { token })).body.data;
    assert.deepEqual(
      [pageWithOffers.branch.title, pageWithOffers.branch.call.phone, pageWithOffers.branch.menu.type, pageWithOffers.branch.info.address, pageWithOffers.branch.description],
      [`Sushiminto ${stamp} - Souq Waqif`, "+974 5555 0000", "pdf", "", "Fresh sushi daily"],
    );
    assert.equal("offers" in pageWithOffers.branch, false, "the offers are the paged items");
    // ... and at the top of the answer, next to the offers
    assert.deepEqual(
      [pageWithOffers.title, pageWithOffers.call, pageWithOffers.menu, pageWithOffers.info, pageWithOffers.description, pageWithOffers.logo, pageWithOffers.address],
      [
        pageWithOffers.branch.title,
        pageWithOffers.branch.call,
        pageWithOffers.branch.menu,
        pageWithOffers.branch.info,
        pageWithOffers.branch.description,
        pageWithOffers.branch.logo,
        pageWithOffers.branch.address,
      ],
    );
    assert.deepEqual([pageWithOffers.call.phones, pageWithOffers.info.phones], [["+974 5555 0000", "+974 3333 1111"], ["+974 5555 0000", "+974 3333 1111"]]);
    assert.deepEqual(pageWithOffers.items.map((o) => o.id), [live]);

    // Sorting and filters: sort = asc | desc | nearby | popular, new = true, openNow = true
    const names = async (url) => (await call("GET", url, { token })).body.data.items.map((b) => b.name);
    assert.deepEqual(await names(`/api/v1/partners/${partner}/branches?sort=desc`), ["VIP Lounge", "Souq Waqif", "Porto Arabia"]);
    assert.deepEqual(await names(`/api/v1/partners/${partner}/branches?sort=asc`), ["Porto Arabia", "Souq Waqif", "VIP Lounge"]);
    assert.deepEqual(await names(`/api/v1/partners/${partner}/branches?sort=nearby&lat=25.2870&lng=51.5330`), ["Souq Waqif", "VIP Lounge", "Porto Arabia"]);
    missing(await call("GET", `/api/v1/partners/${partner}/branches?sort=nearby`, { token }), "VALIDATION_ERROR");
    missing(await call("GET", `/api/v1/partners/${partner}/branches?sort=closest`, { token }), "VALIDATION_ERROR");
    // Popular: opens and search hits by all members in the last 90 days
    await sql(`INSERT INTO member_usage_events (member_id, kind, partner_id, branch_id) SELECT $1, 'branch', $2, $3 FROM generate_series(1, 5)`, [
      m.auth.member.id,
      partner,
      vipLounge,
    ]);
    assert.equal((await names(`/api/v1/partners/${partner}/branches?sort=popular`))[0], "VIP Lounge");
    // New: added in the last 30 days; open now: by the opening hours (unknown hours are left out)
    const branchItems = (await call("GET", `/api/v1/partners/${partner}/branches`, { token })).body.data.items;
    assert.deepEqual(branchItems.map((b) => b.isNew), [true, true, true]);
    await sql(`UPDATE partner_branches SET created_at = now() - interval '60 days' WHERE id = $1`, [pearl]);
    assert.deepEqual((await names(`/api/v1/partners/${partner}/branches?new=true`)).sort(), ["Porto Arabia", "Souq Waqif", "VIP Lounge"], "no new filter on branches");
    await sql(`UPDATE partner_branches SET opening_hours = $2 WHERE id = $1`, [souq, week([{ opens: "00:00", closes: "24:00" }])]);
    await sql(`UPDATE partner_branches SET opening_hours = $2 WHERE id = $1`, [vipLounge, week([])]);
    assert.deepEqual(await names(`/api/v1/partners/${partner}/branches?openNow=true`), ["Souq Waqif"]);
    assert.deepEqual(await names(`/api/v1/branches?categoryId=${main}&openNow=true&new=true`), ["Souq Waqif"]);
    // Offers: open now = one of its branches is open; each card has isNew / isOpenNow
    const openOffers = (await call("GET", `/api/v1/partners/${partner}/offers?openNow=true`, { token })).body.data;
    assert.deepEqual([openOffers.items.map((o) => o.id), openOffers.items[0].isOpenNow, openOffers.items[0].isNew, openOffers.total], [[live], true, true, 1]);
    const byTitle = (await call("GET", `/api/v1/categories/${main}/offers?sort=desc`, { token })).body.data.items.map((o) => o.id);
    assert.deepEqual(byTitle, [locked, live], "VIP only ... before Buy 1 ...");
    const offerPage2 = (await call("GET", `/api/v1/categories/${main}/offers?sort=asc&pageSize=1&page=2`, { token })).body.data;
    assert.deepEqual([offerPage2.items.map((o) => o.id), offerPage2.total, offerPage2.hasMore], [[locked], 2, false]);
    // Partners: the card has isNew / isOpenNow; filters and sorts
    const partnerCard = (await call("GET", `/api/v1/categories/${main}/partners?openNow=true&sort=popular`, { token })).body.data;
    assert.deepEqual([partnerCard.items.map((p) => p.id), partnerCard.items[0].isOpenNow, partnerCard.items[0].isNew], [[partner], true, true]);
    await sql(`UPDATE partners SET created_at = now() - interval '60 days' WHERE id = $1`, [partner]);
    assert.equal((await call("GET", `/api/v1/categories/${main}/partners?new=true`, { token })).body.data.total, 0);
    // Categories: asc / desc / popular (most opened by all members)
    const subIds = async (sort) => (await call("GET", `/api/v1/categories/${main}/sub-categories?sort=${sort}`, { token })).body.data.items.map((c) => c.id);
    assert.deepEqual(await subIds("asc"), [sub, vipSub]);
    assert.deepEqual(await subIds("desc"), [vipSub, sub]);
    await sql(`INSERT INTO member_usage_events (member_id, kind, category_id) SELECT $1, 'category', $2 FROM generate_series(1, 3)`, [m.auth.member.id, vipSub]);
    assert.deepEqual(await subIds("popular"), [vipSub, sub]);
    missing(await call("GET", "/api/v1/categories?sort=nearby", { token }), "VALIDATION_ERROR");
    // The sort / filter menus come with partner and branch lists (branches: no "new" filter)
    const partnerMenus = (await call("GET", `/api/v1/categories/${main}/partners?sort=popular&openNow=true`, { token, lang: "en" })).body.data;
    assert.deepEqual(partnerMenus.sortOptions.map((o) => o.key), ["default", "nearby", "popular", "asc", "desc"]);
    assert.deepEqual(
      [partnerMenus.sortOptions.find((o) => o.selected).key, partnerMenus.sortOptions.find((o) => o.key === "nearby").needsLocation],
      ["popular", true],
    );
    assert.deepEqual(partnerMenus.filterOptions, [
      { key: "new", label: "New", selected: false },
      { key: "openNow", label: "Open now", selected: true },
    ]);
    const branchMenus = (await call("GET", `/api/v1/partners/${partner}/branches?new=true`, { token, lang: "ar" })).body.data;
    assert.deepEqual(branchMenus.filterOptions, [{ key: "openNow", label: "مفتوح الآن", selected: false }]);
    assert.equal(branchMenus.items.length, 3, "new=true is ignored for branches");
    assert.equal(branchMenus.sortOptions[0].label, "المقترحة");
    assert.deepEqual((await call("GET", "/api/v1/branches?pageSize=1", { token })).body.data.filterOptions.map((f) => f.key), ["openNow"]);

    // "Recommended" (the default): distance, popularity and the best deals blended
    const deli = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Deli ${stamp}`, main]);
    const deliBranch = (name, lat, lng, order) =>
      one(
        `INSERT INTO partner_branches (partner_id, name_en, name_ar, latitude, longitude, sort_order, category_id) VALUES ($1, $2, $2, $3, $4, $5, $6) RETURNING id`,
        [deli, name, lat, lng, order, sub],
      );
    const far = await deliBranch("Far Branch", 25.37, 51.55, 10); // about 9.5 km from the member
    const close = await deliBranch("Close Branch", 25.2867, 51.5333, 20); // where the member is
    const deliOffer = async (title, was, now, branchId) => {
      const id = await one(
        `INSERT INTO offers (partner_id, title_en, title_ar, original_price, offer_price, all_branches) VALUES ($1, $2, $2, $3, $4, false) RETURNING id`,
        [deli, title, was, now],
      );
      await sql(`INSERT INTO offer_branches (offer_id, branch_id) VALUES ($1, $2)`, [id, branchId]);
      return id;
    };
    const bigDeal = await deliOffer(`Half price ${stamp}`, 100, 50, far);
    const smallDeal = await deliOffer(`Ten off ${stamp}`, 100, 90, close);
    const ids = async (url) => (await call("GET", url, { token })).body.data.items.map((x) => x.id);
    // No location: the better deal wins
    assert.deepEqual(await ids(`/api/v1/partners/${deli}/branches`), [far, close]);
    assert.deepEqual(await ids(`/api/v1/partners/${deli}/offers`), [bigDeal, smallDeal]);
    // With the member's location: the close one wins
    const here = "lat=25.2870&lng=51.5330";
    assert.deepEqual(await ids(`/api/v1/partners/${deli}/branches?${here}`), [close, far]);
    assert.deepEqual(await ids(`/api/v1/partners/${deli}/offers?${here}`), [smallDeal, bigDeal]);
    // ... unless the far one is much more popular
    await sql(`INSERT INTO member_usage_events (member_id, kind, partner_id, branch_id) SELECT $1, 'branch', $2, $3 FROM generate_series(1, 10)`, [
      m.auth.member.id,
      deli,
      far,
    ]);
    assert.deepEqual(await ids(`/api/v1/partners/${deli}/branches?${here}`), [far, close]);
    await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [deli]);

    // "Your Interests!": the member's most-used sub-categories (3 months), then popular, then the rest
    const interests = (await call("GET", "/api/v1/categories/interests", { token })).body.data;
    assert.equal(interests.personalized, true);
    const mine = interests.items.filter((c) => c.reason === "yours").map((c) => c.id);
    assert.ok(mine.includes(sub) && mine.includes(vipSub), JSON.stringify(interests.items.map((c) => [c.name, c.reason])));
    // A short, flat item
    assert.deepEqual(Object.keys(interests.items[0]).sort(), ["icon", "iconSvg", "id", "image", "isLocked", "name", "offerCount", "parentName", "reason"]);
    assert.equal(interests.total, interests.items.length);
    assert.equal(interests.items[0].reason, "yours", "the member's own come first");
    assert.ok(!interests.items.some((c) => c.id === main), "a category with sub-categories isn't listed, its sub-categories are");
    assert.ok(interests.items.every((c) => c.offerCount > 0));
    assert.equal(interests.items.find((c) => c.id === sub).parentName, `Food ${stamp}`);
    assert.equal(interests.items.find((c) => c.id === vipSub).isLocked, true, "locked ones are marked");
    // Opening more in "Sushi" puts it first
    await sql(`INSERT INTO member_usage_events (member_id, kind, category_id) SELECT $1, 'category', $2 FROM generate_series(1, 30)`, [m.auth.member.id, sub]);
    assert.equal((await call("GET", "/api/v1/categories/interests?limit=2", { token })).body.data.items[0].id, sub);
    // A new member: nothing of their own yet, so what's popular and what has offers
    const newcomer = await registerMember({ phone: null });
    const fresh = (await call("GET", "/api/v1/categories/interests?limit=3", { token: newcomer.auth.accessToken })).body.data;
    assert.deepEqual([fresh.personalized, fresh.items.length, fresh.items.some((c) => c.reason === "yours")], [false, 3, false]);
    missing(await call("GET", "/api/v1/categories/interests?limit=50", { token }), "VALIDATION_ERROR");

    // Search: one search over everything, answered as branches (each says why it matched)
    await sql(`UPDATE partner_branches SET address_en = 'Ezdan Mall, Al Gharrafa' WHERE id = $1`, [souq]);
    const byAddress = (await call("GET", `/api/v1/search?q=${encodeURIComponent("ezdan mall")}`, { token })).body.data;
    const souqHit = byAddress.items.find((b) => b.id === souq);
    assert.ok(souqHit, JSON.stringify(byAddress.items.map((b) => b.title)));
    assert.deepEqual(
      [souqHit.title, souqHit.address, souqHit.matchedBy, Object.keys(souqHit).sort()],
      [
        `Sushiminto ${stamp} - Souq Waqif`,
        "Ezdan Mall, Al Gharrafa",
        "branch",
        ["address", "category", "distanceKm", "id", "isLiked", "isLocked", "isOpenNow", "locationId", "locationName", "logo", "matchedBy", "matchedText", "name", "offerCount", "partnerId", "partnerName", "title"],
      ],
    );
    assert.deepEqual([byAddress.page, byAddress.pageSize], [1, 10]);
    // By the partner's name: its branches
    const byName = (await call("GET", `/api/v1/search?q=${encodeURIComponent(`sushiminto ${stamp}`)}`, { token })).body.data;
    assert.ok(byName.items.length > 0 && byName.items.every((b) => b.partnerId === partner && b.matchedBy === "partner"));
    // By a category name: the branches in it
    const byCategory = (await call("GET", `/api/v1/search?q=${encodeURIComponent(`Sushi ${stamp}`)}`, { token })).body.data;
    assert.ok(byCategory.items.some((b) => b.matchedBy === "category"), JSON.stringify(byCategory.items.map((b) => [b.title, b.matchedBy])));
    // Neither q nor type: nothing
    const nothing = (await call("GET", "/api/v1/search?q=", { token })).body.data;
    assert.deepEqual([nothing.items, nothing.total], [[], 0]);

    // Recent searches: only saved ones (save=true), one per different search, the latest first
    const fresh2 = await registerMember({ phone: null });
    const t2 = fresh2.auth.accessToken;
    await call("GET", `/api/v1/search?q=${encodeURIComponent("ezdan")}`, { token: t2 }); // typing: not saved
    await call("GET", `/api/v1/search?q=${encodeURIComponent("Ezdan Mall")}&save=true`, { token: t2 });
    await call("GET", `/api/v1/search?q=${encodeURIComponent("pizza")}&save=true`, { token: t2 });
    await call("GET", `/api/v1/search?q=${encodeURIComponent("ezdan  mall")}&save=true`, { token: t2 }); // the same search again
    let recent = (await call("GET", "/api/v1/search/recent", { token: t2 })).body.data.items;
    assert.deepEqual(recent.map((r) => r.query), ["ezdan  mall", "pizza"]);
    assert.deepEqual((await call("DELETE", `/api/v1/search/recent/${recent[1].id}`, { token: t2 })).body.data, { removed: 1 });
    assert.deepEqual((await call("GET", "/api/v1/search/recent", { token: t2 })).body.data.items.map((r) => r.query), ["ezdan  mall"]);
    expectError(await call("DELETE", `/api/v1/search/recent/${recent[1].id}`, { token: t2 }), 400, "SEARCH_NOT_FOUND");
    assert.deepEqual((await call("DELETE", "/api/v1/search/recent", { token: t2 })).body.data, { removed: 1 });
    assert.deepEqual((await call("GET", "/api/v1/search/recent", { token: t2 })).body.data.items, []);
    const [history] = await sql(`SELECT count(*)::int AS n FROM member_recent_searches WHERE member_id = $1`, [fresh2.auth.member.id]);
    assert.equal(history.n, 2, "cleared ones are kept (marked removed)");

    // Recently viewed branches: the latest first
    await call("GET", `/api/v1/branches/${souq}`, { token: t2 });
    await call("GET", `/api/v1/branches/${pearl}`, { token: t2 });
    const viewed = (await call("GET", "/api/v1/search/recently-viewed", { token: t2 })).body.data.items;
    assert.deepEqual(viewed.map((b) => b.id), [pearl, souq]);
    assert.ok(viewed[0].viewedAt && viewed[0].title.endsWith("Porto Arabia"));

    // Trending: the most searched (found something), topped up with popular categories
    const trending = (await call("GET", "/api/v1/search/trending", { token })).body.data.items;
    assert.ok(trending.length > 0 && trending.length <= 8 && trending.every((t) => t.text && ["searches", "categories"].includes(t.source)));
    const home = (await call("GET", "/api/v1/search/home", { token: t2 })).body.data;
    assert.deepEqual(Object.keys(home).sort(), ["recentSearches", "recentlyViewed", "trending"]);
    assert.equal(home.recentlyViewed[0].id, pearl);

    // Near you: branches and offers within the radius, the nearest first; the location is required
    const nearBranches = (await call("GET", "/api/v1/branches/nearby?lat=25.2870&lng=51.5330&radiusKm=1", { token })).body.data;
    assert.ok(nearBranches.items.some((b) => b.id === souq) && !nearBranches.items.some((b) => b.id === pearl), "Porto Arabia is about 10 km away");
    assert.ok(nearBranches.items.every((b, i, all) => i === 0 || b.distanceKm >= all[i - 1].distanceKm));
    missing(await call("GET", "/api/v1/branches/nearby", { token }), "VALIDATION_ERROR");
    const nearOffers = (await call("GET", "/api/v1/offers/nearby?lat=25.2870&lng=51.5330&radiusKm=1", { token })).body.data;
    const nearLive = nearOffers.items.find((o) => o.id === live);
    assert.deepEqual([nearLive.branchId, nearLive.distanceKm < 0.1, nearOffers.radiusKm], [souq, true, 1]);
    missing(await call("GET", "/api/v1/offers/nearby?lat=25.28", { token }), "VALIDATION_ERROR");

    // My List for places: liked partners and branches, the last liked first; the heart on every card
    const likeP = (id, t = token) => call("POST", "/api/v1/my-list/partners", { token: t, body: { partnerId: id } });
    const likeB = (id, t = token) => call("POST", "/api/v1/my-list/branches", { token: t, body: { branchId: id } });
    assert.deepEqual((await likeP(partner)).body.data, { partnerId: partner, isLiked: true });
    assert.equal((await likeP(partner)).status, 200, "liking twice is fine");
    assert.deepEqual((await likeB(souq)).body.data, { branchId: souq, isLiked: true });
    await likeB(pearl);
    let myPartners = (await call("GET", "/api/v1/my-list/partners", { token })).body.data;
    assert.deepEqual([myPartners.items.map((p) => p.id), myPartners.items[0].isLiked, myPartners.total], [[partner], true, 1]);
    let myBranches = (await call("GET", "/api/v1/my-list/branches?lat=25.2870&lng=51.5330", { token })).body.data;
    assert.deepEqual(myBranches.items.map((b) => b.id), [pearl, souq], "the last liked first, even with the location");
    assert.ok(myBranches.items.every((b) => b.isLiked));
    // The heart everywhere: partner and branch cards, the branch page, search and near-you items
    assert.equal((await call("GET", `/api/v1/partners/${partner}`, { token })).body.data.isLiked, true);
    const hearts = (await call("GET", `/api/v1/partners/${partner}/branches`, { token })).body.data.items;
    assert.deepEqual(Object.fromEntries(hearts.map((b) => [b.id, b.isLiked])), { [pearl]: true, [souq]: true, [vipLounge]: false });
    assert.equal((await call("GET", `/api/v1/branches/${souq}`, { token })).body.data.isLiked, true);
    assert.equal((await call("GET", "/api/v1/branches/nearby?lat=25.2870&lng=51.5330&radiusKm=1", { token })).body.data.items.find((b) => b.id === souq).isLiked, true);
    // Another member's hearts are their own
    const other = await registerMember({ phone: null });
    assert.equal((await call("GET", `/api/v1/partners/${partner}`, { token: other.auth.accessToken })).body.data.isLiked, false);
    assert.equal((await call("GET", "/api/v1/my-list/branches", { token: other.auth.accessToken })).body.data.total, 0);
    // Removing (kept, marked removed); a closed branch leaves the list but its like is kept
    assert.deepEqual((await call("DELETE", `/api/v1/my-list/branches/${pearl}`, { token })).body.data, { branchId: pearl, isLiked: false });
    await sql(`UPDATE partner_branches SET status = 'inactive' WHERE id = $1`, [souq]);
    assert.equal((await call("GET", "/api/v1/my-list/branches", { token })).body.data.total, 0);
    await sql(`UPDATE partner_branches SET status = 'active' WHERE id = $1`, [souq]);
    assert.deepEqual((await call("GET", "/api/v1/my-list/branches", { token })).body.data.items.map((b) => b.id), [souq], "back with the branch");
    const [keptLike] = await sql(`SELECT removed_at FROM member_favorite_branches WHERE member_id = $1 AND branch_id = $2`, [m.auth.member.id, pearl]);
    assert.ok(keptLike.removed_at, "removed, never deleted");
    assert.deepEqual((await call("DELETE", `/api/v1/my-list/partners/${partner}`, { token })).body.data, { partnerId: partner, isLiked: false });
    assert.equal((await call("GET", "/api/v1/my-list/partners", { token })).body.data.total, 0);
    expectError(await likeP("00000000-0000-0000-0000-000000000000"), 400, "PARTNER_NOT_FOUND");
    expectError(await likeB("not-a-uuid"), 400, "VALIDATION_ERROR");
    expectError(await call("DELETE", "/api/v1/my-list/branches/00000000-0000-0000-0000-000000000000", { token }), 400, "BRANCH_NOT_FOUND");
    // Offers' My List is unchanged
    assert.equal((await call("GET", "/api/v1/my-list", { token })).status, 200);
    // Opens and searches are recorded (server side) for "popular"
    await call("GET", `/api/v1/partners?search=${encodeURIComponent(`Sushiminto ${stamp}`)}`, { token });
    const kinds = await sql(`SELECT kind, count(*)::int AS n FROM member_usage_events WHERE member_id = $1 AND partner_id = $2 GROUP BY kind`, [m.auth.member.id, partner]);
    const counted = Object.fromEntries(kinds.map((k) => [k.kind, k.n]));
    assert.ok(counted.partner >= 1 && counted.branch >= 6 && counted.offer >= 1 && counted.search >= 1, JSON.stringify(counted));
    await sql(`UPDATE partner_branches SET opening_hours = NULL WHERE id = ANY($1::uuid[])`, [[souq, vipLounge]]);

    // Only active: a closed branch goes, an inactive partner goes
    await sql(`UPDATE partner_branches SET status = 'inactive' WHERE id = $1`, [pearl]);
    assert.deepEqual((await call("GET", `/api/v1/partners/${partner}`, { token })).body.data.branches.map((b) => b.name), ["Souq Waqif", "VIP Lounge"]);
    await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    const gonePartner = (await call("GET", `/api/v1/partners/${partner}`, { token })).body;
    assert.deepEqual([gonePartner.success, gonePartner.code], [false, "PARTNER_NOT_FOUND"]);
    assert.equal((await call("GET", `/api/v1/partners?categoryId=${main}`, { token })).body.data.items.some((p) => p.id === partner), false);
    missing(await call("GET", `/api/v1/branches/${souq}`, { token }), "BRANCH_NOT_FOUND");
    missing(await call("GET", `/api/v1/partners/${partner}/branches`, { token }), "PARTNER_NOT_FOUND");

    await sql(`UPDATE categories SET is_active = false WHERE id = $1`, [main]);
  });
});

describe("subscription plans", () => {
  test("every card type (Free too) with prices, benefits, the categories it opens and the offer block, in the app's language", async () => {
    const res = await call("GET", "/api/v1/subscription-plans");
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const keys = res.body.data.map((p) => p.key);
    assert.ok(keys.includes("premium") && keys.includes("vip"), keys.join(","));
    const free = res.body.data.find((p) => p.key === "free");
    assert.deepEqual([free.isFree, free.prices, free.fromPrice], [true, [], 0]);
    for (const plan of res.body.data) {
      assert.ok(Array.isArray(plan.benefits) && Array.isArray(plan.categories), plan.key);
      assert.equal(plan.benefitCount, plan.benefits.length);
      assert.ok(Number.isInteger(plan.offerBlockAmount) && plan.offerBlockUnit && plan.offerBlockText, plan.key);
      assert.ok("frontImageUrl" in plan && "backImageUrl" in plan, plan.key);
      assert.ok(Number.isInteger(plan.priority) && plan.priority > 0, plan.key);
    }
    // Which card is higher: the super admin's priority (1 = the highest)
    const byKey = Object.fromEntries(res.body.data.map((p) => [p.key, p.priority]));
    assert.ok(byKey.vip < byKey.premium && byKey.premium < byKey.free, JSON.stringify(byKey));
    const premium = res.body.data.find((p) => p.key === "premium");
    const year = premium.prices.find((p) => p.periodKey === "1_year");
    assert.equal(year.months, 12);
    assert.equal(year.finalPrice, Math.round(year.price * (100 - year.discountPercent)) / 100);
    assert.equal(premium.fromPrice, Math.min(...premium.prices.map((p) => p.finalPrice)));
    assert.ok(Array.isArray(premium.benefits));
    const ar = await call("GET", "/api/v1/subscription-plans", { lang: "ar" });
    assert.equal(ar.body.data.find((p) => p.key === "premium").prices.find((p) => p.periodKey === "1_year").periodName, "سنة واحدة");
  });
});

describe("sign up on the Free card, then choose a membership (or skip)", () => {
  test("no card type at sign-up: active on Free; then a paid membership starts today", async () => {
    const m = await registerMember({ cardType: undefined, phone: null });
    const me = m.auth.member;
    assert.equal(me.status, "active");
    assert.equal(me.card.type.key, "free");
    assert.equal(me.membership.period, "none");
    assert.equal(me.membership.endDate, null);
    assert.match(me.card.number, /^90\d{10}$/);
    const token = m.auth.accessToken;
    const url = "/api/v1/profile/membership";

    expectError(await call("POST", url, { body: { cardType: "premium", membershipPeriod: "1_year" } }), 401, "AUTH_REQUIRED");
    expectError(await call("POST", url, { token, body: {} }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", url, { token, body: { cardType: "no-such-card" } }), 400, "CARD_TYPE_NOT_FOUND");
    expectError(await call("POST", url, { token, body: { cardType: "premium" } }), 400, "MEMBERSHIP_PERIOD_REQUIRED");
    // Skipping = choosing nothing; picking Free again changes nothing
    assert.equal((await call("POST", url, { token, body: { cardType: "free" } })).body.data.card.number, me.card.number);

    const chosen = await call("POST", url, { token, body: { cardType: "premium", membershipPeriod: "1_year" } });
    assert.equal(chosen.status, 200, JSON.stringify(chosen.body));
    const p = chosen.body.data;
    assert.deepEqual([p.status, p.card.type.key, p.card.number, p.membership.period], ["active", "premium", me.card.number, "1_year"]);
    assert.equal(p.membership.startDate, me.membership.startDate);
    assert.ok(p.membership.endDate > p.membership.startDate);
    // A running paid membership is changed by upgrading it, not chosen again
    const again = await call("POST", url, { token, body: { cardType: "vip", membershipPeriod: "1_month" } });
    expectError(again, 400, "MEMBERSHIP_ALREADY_CHOSEN");
    assert.equal(again.body.message, "You already have a membership. To change it, upgrade it.");
  });

  test("Google sign-up without a card type starts on Free", { skip: !GOOGLE_PORT && "set TEST_GOOGLE_PORT" }, async () => {
    const idToken = await googleIdToken({ sub: `g-${unique()}`, email: `google.${unique()}@gmail.com`, name: "Free Google" });
    const res = await call("POST", "/api/v1/auth/google", { body: { idToken } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([res.body.data.isNewMember, res.body.data.member.card.type.key, res.body.data.member.membership.period], [true, "free", "none"]);
  });
});

describe("card types and who can sign in", () => {
  // GET /api/v1/card-types is switched off for now (the app uses /subscription-plans)
  // test("GET /card-types lists the active cards with their periods, in the app's language", async () => {
  //   const en = await call("GET", "/api/v1/card-types");
  //   assert.equal(en.status, 200, JSON.stringify(en.body));
  //   const free = en.body.data.find((c) => c.key === "free");
  //   assert.deepEqual({ isFree: free.isFree, fromPrice: free.fromPrice, periods: free.periods.map((p) => p.key) }, { isFree: true, fromPrice: 0, periods: [] });
  //   const premium = en.body.data.find((c) => c.key === "premium");
  //   const year = premium.periods.find((p) => p.key === "1_year");
  //   assert.ok(year, "premium is offered for a year");
  //   assert.equal(year.months, 12);
  //   assert.equal(year.finalPrice, Math.round(year.price * (100 - year.discountPercent)) / 100);
  //   assert.ok(!premium.periods.some((p) => p.key === "lifetime"), "inactive periods aren't offered");
  //   const ar = await call("GET", "/api/v1/card-types", { headers: { "Accept-Language": "ar" } });
  //   assert.equal(ar.body.data.find((c) => c.key === "premium").periods.find((p) => p.key === "1_year").label, "سنة واحدة");
  // });
  test("GET /card-types is switched off for now", async () => {
    const res = await call("GET", "/api/v1/card-types");
    assert.equal(res.body.success, false);
    assert.equal(res.body.code, "ROUTE_NOT_FOUND");
  });

  test("a paid card chosen in the app is active right away, with its period", async () => {
    const m = await registerMember({ cardType: "premium", membershipPeriod: "1_year", phone: null });
    assert.equal(m.auth.member.status, "active");
    assert.equal(m.auth.member.card.type.key, "premium");
    assert.equal(m.auth.member.membership.period, "1_year");
    assert.ok(m.auth.member.membership.endDate);
  });

  test("only active (or expired: as Free) members can sign in or stay signed in", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    for (const [status, code] of [["suspended", "ACCOUNT_SUSPENDED"], ["deactivated", "ACCOUNT_DEACTIVATED"], ["waiting", "ACCOUNT_NOT_ACTIVE"]]) {
      const m = await registerMember({ phone: null });
      await sql("UPDATE members SET status = $2 WHERE id = $1", [m.auth.member.id, status]);
      expectError(await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } }), 400, code);
      expectError(await call("GET", "/api/v1/profile", { token: m.auth.accessToken }), 401, code);
      expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } }), 401, code);
      // Before the account is proved theirs, nothing about it is told: the same answer as an unknown email
      expectError(await call("POST", "/api/v1/auth/otp/send", { body: { email: m.email } }), 400, "INVALID_CREDENTIALS");
      expectError(await call("POST", "/api/v1/auth/forgot-password", { body: { email: m.email } }), 400, "INVALID_CREDENTIALS");
      // A wrong password still looks like any wrong password
      expectError(await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: "Wrong1234!" } }), 400, "INVALID_CREDENTIALS");
    }
  });

  test("a deactivated member keeps their email; a deleted one frees it", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember({ phone: null });
    await sql("UPDATE members SET status = 'deactivated' WHERE id = $1", [m.auth.member.id]);
    expectError(await call("POST", "/api/v1/auth/register", { body: { name: "Someone Else", email: m.email, password: PASSWORD, cardType: CARD } }), 400, "EMAIL_ALREADY_EXISTS");
    await sql("UPDATE members SET status = 'deleted' WHERE id = $1", [m.auth.member.id]);
    assert.equal((await call("POST", "/api/v1/auth/register", { body: { name: "Someone Else", email: m.email, password: PASSWORD, cardType: CARD } })).status, 200);
  });
});

describe("delete account", () => {
  test("needs confirm and the password; closes the account, never erases it", async () => {
    const m = await registerMember();
    const token = m.auth.accessToken;
    const del = (body, t = token) => call("DELETE", "/api/v1/profile", { token: t, body });

    expectError(await del({}), 400, "VALIDATION_ERROR");
    expectError(await del({ confirm: true }), 400, "PASSWORD_REQUIRED");
    expectError(await del({ confirm: true, password: "Wrong1234!" }), 400, "CURRENT_PASSWORD_INCORRECT");
    expectError(await call("DELETE", "/api/v1/profile", { body: { confirm: true, password: PASSWORD } }), 401, "AUTH_REQUIRED");

    const done = await del({ confirm: true, password: PASSWORD, reason: "Testing" });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.deepEqual(done.body.data, { deleted: true });

    // Signed out everywhere, can't sign in again
    expectError(await call("GET", "/api/v1/profile", { token }), 401, "ACCOUNT_DELETED");
    expectError(await call("POST", "/api/v1/auth/refresh", { body: { refreshToken: m.auth.refreshToken } }), 401, "REFRESH_TOKEN_INVALID");
    expectError(await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: PASSWORD } }), 400, "INVALID_CREDENTIALS");

    // The email and number are free again: a new sign-up can use them
    const again = await call("POST", "/api/v1/auth/register", { body: { name: "Came Back", email: m.email, password: PASSWORD, cardType: CARD } });
    assert.equal(again.status, 200, JSON.stringify(again.body));

    if (DATABASE_URL) {
      const [row] = await sql("SELECT status, closed_by_member_at IS NOT NULL AS by_member, close_reason FROM members WHERE id = $1", [m.auth.member.id]);
      assert.deepEqual({ ...row }, { status: "deleted", by_member: true, close_reason: "Testing" }, "the row is kept");
      const [s] = await sql("SELECT count(*) FILTER (WHERE revoked_at IS NULL)::int AS open, max(revoked_reason) AS reason FROM member_sessions WHERE member_id = $1", [m.auth.member.id]);
      assert.deepEqual({ ...s }, { open: 0, reason: "account_closed" });
    }
  });

  test("Google-only accounts delete with just the confirmation", { skip: !GOOGLE_PORT && "set TEST_GOOGLE_PORT" }, async () => {
    const sub = `g-${unique()}`;
    const signIn = await call("POST", "/api/v1/auth/google", { body: { idToken: await googleIdToken({ sub, email: `gdel.${unique()}@gmail.com` }), cardType: CARD } });
    assert.equal(signIn.status, 200, JSON.stringify(signIn.body));
    assert.equal(signIn.body.data.member.hasPassword, false);
    const done = await call("DELETE", "/api/v1/profile", { token: signIn.body.data.accessToken, body: { confirm: true } });
    assert.deepEqual(done.body.data, { deleted: true });
    // The same Google account can sign up again: a new member (the deleted one is kept)
    const again = await call("POST", "/api/v1/auth/google", { body: { idToken: await googleIdToken({ sub, email: `gdel.${unique()}@gmail.com` }) } });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.data.isNewMember, true);
    assert.notEqual(again.body.data.member.id, signIn.body.data.member.id);
    assert.equal(again.body.data.member.status, "active");
  });
});

describe("docs", () => {
  test("OpenAPI spec and Swagger UI are served", async () => {
    const spec = await fetch(`${API_URL}/api/openapi.json`).then((r) => r.json());
    assert.equal(spec.openapi, "3.0.3");
    for (const path of [
      "/api/v1/auth/register",
      "/api/v1/auth/register/verify",
      "/api/v1/subscription-plans",
      "/api/v1/auth/otp/send",
      "/api/v1/auth/otp/verify",
      "/api/v1/auth/login",
      "/api/v1/auth/google",
      "/api/v1/auth/refresh",
      "/api/v1/auth/logout",
      "/api/v1/auth/forgot-password",
      "/api/v1/auth/reset-password",
      "/api/v1/auth/change-password",
      "/api/v1/profile",
      "/api/v1/devices/register",
      "/api/v1/devices",
      "/api/v1/notifications",
      "/api/v1/notifications/{id}/read",
      "/api/v1/notifications/read-all",
      "/api/v1/app/version",
      "/api/v1/app/errors",
      "/api/v1/app/usage",
    ]) {
      assert.ok(spec.paths[path], `spec documents ${path}`);
    }
    const page = await fetch(`${API_URL}/api/docs`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /swagger-ui/);
  });
});

describe("notification settings and partner applications", () => {
  test("the app's notification switches; types the super admin turned off aren't listed", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const settings = (await call("GET", "/api/v1/notifications/settings", { token, lang: "en" })).body.data.items;
    assert.deepEqual(
      settings.map((s) => [s.key, s.enabled]),
      [
        ["new_offers", true],
        ["expiring_savings", true],
        ["partner_news", false],
      ],
      "account and announcements can't be turned off, so they aren't listed",
    );
    assert.deepEqual(Object.keys(settings[0]).sort(), ["description", "enabled", "key", "title"]);
    assert.equal(settings[0].title, "New Deals & Offers");
    const turnedOn = (await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "partner_news", enabled: true } })).body.data.items;
    assert.equal(turnedOn.find((s) => s.key === "partner_news").enabled, true);
    const turnedOff = (await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "new_offers", enabled: false } })).body.data.items;
    assert.equal(turnedOff.find((s) => s.key === "new_offers").enabled, false);
    expectError(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "account", enabled: false } }), 400, "NOTIFICATION_TYPE_NOT_FOUND");
    expectError(await call("PATCH", "/api/v1/notifications/settings", { token, body: { key: "new_offers" } }), 400, "VALIDATION_ERROR");
    assert.equal((await call("GET", "/api/v1/notifications/settings", { token, lang: "ar" })).body.data.items[0].title, "العروض والصفقات الجديدة");
    if (DATABASE_URL) {
      await sql("UPDATE notification_types SET is_active = false WHERE key = 'partner_news'");
      try {
        const listed = (await call("GET", "/api/v1/notifications/settings", { token })).body.data.items.map((s) => s.key);
        assert.deepEqual(listed, ["new_offers", "expiring_savings"], "switched off by the super admin: not shown");
      } finally {
        await sql("UPDATE notification_types SET is_active = true WHERE key = 'partner_news'");
      }
    }
  });

  test("apply to become a partner: the form's categories, sending, the member's own applications", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const categories = (await call("GET", "/api/v1/partner-applications/categories", { token })).body.data.items;
    assert.ok(categories.length > 0 && categories.every((c) => c.id && c.name), JSON.stringify(categories));
    const body = {
      businessName: "Vela Doha Marine",
      categoryId: categories[0].id,
      locationsCount: 3,
      contactName: "Sara Ali",
      phone: "+974 5512 3344",
      email: "Sara@Vela.qa",
      website: "",
      about: "Boat trips around Doha",
    };
    const mailsBefore = emailCount("sara@vela.qa");
    const sent = await call("POST", "/api/v1/partner-applications", { token, body });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.data.status, "pending");
    // "We've received your application" goes to the contact email (English and Arabic)
    for (let i = 0; i < 50 && emailCount("sara@vela.qa") === mailsBefore; i++) await new Promise((r) => setTimeout(r, 100));
    const mail = inbox.filter((m) => m.to === "sara@vela.qa").at(-1).raw.replace(/=\r?\n/g, "");
    assert.equal(emailCount("sara@vela.qa"), mailsBefore + 1);
    for (const part of ["Hello Sara Ali,", "Vela Doha Marine", "What happens next", "Kind regards,", sent.body.data.id.slice(0, 8).toUpperCase()]) {
      assert.ok(mail.includes(part), `the email has "${part}"`);
    }
    const mine = (await call("GET", "/api/v1/partner-applications", { token })).body.data.items;
    assert.deepEqual([mine[0].id, mine[0].businessName, mine[0].status, mine[0].decidedAt], [sent.body.data.id, "Vela Doha Marine", "pending", null]);
    if (DATABASE_URL) {
      const [row] = await sql("SELECT member_id, email, website, locations_count FROM partner_applications WHERE id = $1", [sent.body.data.id]);
      assert.deepEqual([row.member_id, row.email, row.website, row.locations_count], [m.auth.member.id, "sara@vela.qa", null, 3]);
    }
    expectError(await call("POST", "/api/v1/partner-applications", { token, body: { ...body, email: "not-an-email" } }), 400, "VALIDATION_ERROR");
    expectError(await call("POST", "/api/v1/partner-applications", { token, body: { ...body, locationsCount: 0 } }), 400, "VALIDATION_ERROR");
    expectError(
      await call("POST", "/api/v1/partner-applications", { token, body: { ...body, categoryId: "00000000-0000-0000-0000-000000000000" } }),
      400,
      "CATEGORY_NOT_FOUND",
    );
    expectError(await call("POST", "/api/v1/partner-applications", { body }), 401, "AUTH_REQUIRED");
  });
});

describe("help & support, trending categories and new brands", () => {
  test("GET /support answers without sign-in, in the app's language", async () => {
    const en = (await call("GET", "/api/v1/support")).body.data;
    assert.ok(en.faqs.length > 0 && en.faqs.every((f) => f.id && f.question && f.answer), JSON.stringify(en.faqs));
    assert.ok(en.contact.email.includes("@") && en.contact.title && Array.isArray(en.contact.tips));
    const ar = (await call("GET", "/api/v1/support", { headers: { "Accept-Language": "ar" } })).body.data;
    assert.match(ar.faqs[0].question, /[؀-ۿ]/);
    assert.deepEqual(ar.faqs.map((f) => f.id), en.faqs.map((f) => f.id));
  });

  test("trending: pinned first, then the most used; hidden ones and ones without offers left out", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const main = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Trend ${stamp}`]);
    const hot = await one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $2) RETURNING id`, [main, `Hot ${stamp}`]);
    const pin = await one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $2) RETURNING id`, [main, `Pin ${stamp}`]);
    const empty = await one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $2) RETURNING id`, [main, `Empty ${stamp}`]);
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id, joined_at) VALUES ($1, $1, $2, now()) RETURNING id`, [`Newest ${stamp}`, main]);
    for (const categoryId of [hot, pin]) {
      const branch = await one(`INSERT INTO partner_branches (partner_id, name_en, name_ar, category_id) VALUES ($1, 'B', 'B', $2) RETURNING id`, [partner, categoryId]);
      const offer = await one(`INSERT INTO offers (partner_id, title_en, title_ar, all_branches) VALUES ($1, 'Deal', 'Deal', false) RETURNING id`, [partner]);
      await sql(`INSERT INTO offer_branches (offer_id, branch_id) VALUES ($1, $2)`, [offer, branch]);
    }
    await sql(`INSERT INTO member_usage_events (member_id, kind, category_id) SELECT $1, 'category', $2 FROM generate_series(1, 5000)`, [m.auth.member.id, hot]);
    await sql(`INSERT INTO member_usage_events (member_id, kind, category_id) SELECT $1, 'category', $2 FROM generate_series(1, 9000)`, [m.auth.member.id, empty]);
    try {
      let items = (await call("GET", "/api/v1/categories/trending?limit=30", { token })).body.data.items;
      assert.deepEqual([items[0].id, items[0].name, items[0].parentName, items[0].isPinned], [hot, `Hot ${stamp}`, `Trend ${stamp}`, false]);
      assert.ok(!items.some((c) => c.id === empty), "no offers, not trending");

      // Home section: the first ones and the total for "View all"; "View all": pages, 10 by default
      const home = (await call("GET", "/api/v1/categories/trending?limit=2", { token })).body.data;
      assert.deepEqual([home.items.length, home.total, home.page], [2, items.length, undefined]);
      const p1 = (await call("GET", "/api/v1/categories/trending?page=1&pageSize=2", { token })).body.data;
      const p2 = (await call("GET", "/api/v1/categories/trending?page=2&pageSize=2", { token })).body.data;
      assert.deepEqual([p1.page, p1.pageSize, p1.total, p1.hasMore], [1, 2, items.length, items.length > 2]);
      assert.deepEqual([...p1.items, ...p2.items].map((c) => c.id), items.slice(0, 4).map((c) => c.id));
      const all = (await call("GET", "/api/v1/categories/trending?page=1", { token })).body.data;
      assert.deepEqual([all.pageSize, all.items.length], [10, Math.min(10, items.length)]);

      await sql(`INSERT INTO trending_category_settings (category_id, mode, position) VALUES ($1, 'pinned', 0), ($2, 'hidden', 0)`, [pin, hot]);
      items = (await call("GET", "/api/v1/categories/trending?limit=3", { token })).body.data.items;
      assert.equal(items.length, 3);
      assert.deepEqual([items[0].id, items[0].isPinned], [pin, true]);
      assert.ok(!items.some((c) => c.id === hot), "hidden");
      const bad = await call("GET", "/api/v1/categories/trending?limit=0", { token });
      assert.deepEqual([bad.status, bad.body.success, bad.body.code], [200, false, "VALIDATION_ERROR"]);
      expectError(await call("GET", "/api/v1/categories/trending"), 401, "AUTH_REQUIRED");

      // New brands: the newest partner first, short items
      const brands = (await call("GET", "/api/v1/partners/new-brands?limit=5", { token })).body.data.items;
      assert.ok(brands.length <= 5);
      assert.deepEqual([brands[0].id, brands[0].name, brands[0].isNew, brands[0].offerCount, brands[0].branchCount, brands[0].isLiked], [partner, `Newest ${stamp}`, true, 2, 2, false]);
      assert.ok(Date.parse(brands[0].joinedAt) >= Date.parse(brands[1]?.joinedAt ?? 0));
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
      assert.ok(!(await call("GET", "/api/v1/partners/new-brands", { token })).body.data.items.some((p) => p.id === partner), "inactive partners aren't listed");
    } finally {
      await sql(`UPDATE trending_category_settings SET mode = 'auto' WHERE category_id = ANY($1)`, [[pin, hot]]);
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    }
  });
});

describe("redeeming offers by QR (partner app)", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  // A partner with two branches and two offers, and a staff account for it
  async function setup() {
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const category = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Cafes ${stamp}`]);
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Beans ${stamp}`, category]);
    const branch = (name, lat, lng) =>
      one(`INSERT INTO partner_branches (partner_id, name_en, name_ar, latitude, longitude, category_id) VALUES ($1, $2, $2, $3, $4, $5) RETURNING id`, [partner, name, lat, lng, category]);
    const pearl = await branch("Pearl", 25.3705, 51.5512);
    const souq = await branch("Souq", 25.2867, 51.5333);
    const offer = (title) =>
      one(`INSERT INTO offers (partner_id, title_en, title_ar, original_price, offer_price, all_branches) VALUES ($1, $2, $2, 50, 30, true) RETURNING id`, [partner, title]);
    const latte = await offer(`Latte ${stamp}`);
    const cake = await offer(`Cake ${stamp}`);
    const { default: bcrypt } = await import("bcryptjs");
    const email = `cashier.${stamp}@beans.qa`;
    const password = "Cashier#2026";
    const staffId = await one(`INSERT INTO partner_users (partner_id, name, email, password_hash) VALUES ($1, 'Cashier One', $2, $3) RETURNING id`, [
      partner,
      email,
      await bcrypt.hash(password, 4),
    ]);
    return { stamp, category, partner, pearl, souq, latte, cake, email, password, staffId, one };
  }
  const partnerAppHeaders = { "X-Device-Id": "till-1", "X-Platform": "android", "X-App-Version": "1.0.0" };
  const m = (method, path, opts = {}) => call(method, `/api/v1/partner-app${path}`, { ...opts, headers: { ...partnerAppHeaders, ...(opts.headers ?? {}) } });

  test("staff sign in with their own tokens: refresh rotates, a reused one ends the sign-in; member tokens don't work", async () => {
    const s = await setup();
    expectError(await m("POST", "/auth/login", { body: { email: s.email, password: "wrong" } }), 400, "INVALID_CREDENTIALS");
    const login = await m("POST", "/auth/login", { body: { email: s.email.toUpperCase(), password: s.password } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const auth = login.body.data;
    assert.deepEqual([auth.user.partnerId, auth.user.branchId, auth.tokenType], [s.partner, null, "Bearer"]);
    assert.equal((await m("GET", "/me", { token: auth.accessToken })).body.data.id, s.staffId);
    // Not tied to a branch: the app asks which one
    assert.deepEqual((await m("GET", "/branches", { token: auth.accessToken })).body.data.items.map((b) => b.id).sort(), [s.pearl, s.souq].sort());
    // A member's token isn't a partner app token, and the other way round
    const member = await registerMember({ phone: null });
    assert.equal((await m("GET", "/me", { token: member.auth.accessToken })).status, 401);
    assert.equal((await call("GET", "/api/v1/profile", { token: auth.accessToken })).status, 401);
    // Refresh rotates; the old one used again ends the sign-in
    const next = (await m("POST", "/auth/refresh", { body: { refreshToken: auth.refreshToken } })).body.data;
    assert.ok(next.refreshToken && next.refreshToken !== auth.refreshToken);
    expectError(await m("POST", "/auth/refresh", { body: { refreshToken: auth.refreshToken } }), 401, "TOKEN_INVALID");
    expectError(await m("POST", "/auth/refresh", { body: { refreshToken: next.refreshToken } }), 401, "TOKEN_INVALID");
    // Switched off: signed out at once
    await sql(`UPDATE partner_users SET status = 'inactive' WHERE id = $1`, [s.staffId]);
    expectError(await m("POST", "/auth/login", { body: { email: s.email, password: s.password } }), 400, "PARTNER_USER_INACTIVE");
    assert.equal((await m("GET", "/me", { token: next.accessToken })).status, 401);
    const [signIns] = await sql(`SELECT count(*)::int AS n FROM partner_user_sign_ins WHERE partner_user_id = $1`, [s.staffId]);
    assert.equal(signIns.n, 3, "every sign-in attempt is kept");
  });

  test("the app QR: claim, scan, confirm once; blocked for the card type's time; every scan kept", async () => {
    const s = await setup();
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const staff = (await m("POST", "/auth/login", { body: { email: s.email, password: s.password } })).body.data.accessToken;
    // Two branches: the member says where (the QR carries it)
    expectError(await call("POST", `/api/v1/offers/${s.latte}/claim`, { token, body: {} }), 400, "BRANCH_REQUIRED");
    const claim = (await call("POST", `/api/v1/offers/${s.latte}/claim`, { token, body: { branchId: s.souq } })).body.data;
    assert.deepEqual([claim.branchId, claim.branchName, claim.offerId, claim.savings], [s.souq, "Souq", s.latte, 20]);
    assert.match(claim.qr, /^TAMELITE-R:[0-9a-f-]{36}$/);
    assert.equal(claim.expiresInSeconds, 300);
    assert.equal((await call("GET", `/api/v1/offers/claims/${claim.idempotencyKey}`, { token })).body.data.status, "pending");

    // First Card or App; for App the QR carries the branch (no dropdown)
    expectError(await m("POST", "/scan", { token: staff, body: { qr: claim.qr } }), 400, "VALIDATION_ERROR");
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "app", branchId: s.pearl, qr: claim.qr } }), 400, "QR_OTHER_BRANCH");
    const wrongMode = await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.pearl, qr: claim.qr } });
    expectError(wrongMode, 400, "WRONG_QR_TYPE");
    assert.match(wrongMode.body.message, /choose App/);
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "app", qr: "hello", branchId: s.pearl } }), 400, "INVALID_QR");
    const scan = await m("POST", "/scan", { token: staff, body: { mode: "app", qr: claim.qr } });
    assert.equal(scan.status, 200, JSON.stringify(scan.body));
    const d = scan.body.data;
    assert.deepEqual([d.mode, d.offer.id, d.branchId, d.branchName, d.memberName], ["app", s.latte, s.souq, "Souq", "App Member"]);

    // Confirmed twice at the same moment: redeemed once
    const [a, b] = await Promise.all([
      m("POST", "/redeem", { token: staff, body: { scanId: scan.body.data.scanId } }),
      m("POST", "/redeem", { token: staff, body: { scanId: scan.body.data.scanId } }),
    ]);
    const done = [a, b].find((r) => r.status === 200);
    const refused = [a, b].find((r) => r.status !== 200);
    assert.ok(done && refused, JSON.stringify([a.body, b.body]));
    expectError(refused, 400, "SCAN_ALREADY_USED");
    const r = done.body.data;
    assert.deepEqual([r.source, r.offerId, r.branchId, r.scannedBy, r.savings], ["app_qr", s.latte, s.souq, "Cashier One", 20]);

    // The app sees it; the same QR can't be used again; the offer is blocked (1 month by default)
    const status = (await call("GET", `/api/v1/offers/claims/${claim.idempotencyKey}`, { token })).body.data;
    assert.deepEqual([status.status, status.redemption.id], ["redeemed", r.id]);
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "app", qr: claim.qr } }), 400, "CLAIM_ALREADY_USED");
    const page = (await call("GET", `/api/v1/offers/${s.latte}`, { token })).body.data;
    assert.deepEqual([page.isRedeemed, page.canRedeem], [true, false]);
    const month = Date.parse(r.availableAgainAt) - Date.parse(r.redeemedAt);
    assert.ok(month >= 28 * 86_400_000 && month <= 31 * 86_400_000, "1 month by default");
    expectError(await call("POST", `/api/v1/offers/${s.latte}/claim`, { token, body: { branchId: s.pearl } }), 400, "OFFER_ALREADY_REDEEMED");

    // The block follows the member's card type (Redemption Rules): 3 days for Free, from now on
    const [plan] = await sql(`SELECT plan FROM members WHERE id = $1`, [member.auth.member.id]);
    await sql(`UPDATE redemption_rules SET block_amount = 3, block_unit = 'day' WHERE card_type_key = $1`, [plan.plan]);
    try {
      const c2 = (await call("POST", `/api/v1/offers/${s.cake}/claim`, { token, body: { branchId: s.pearl } })).body.data;
      const scan2 = (await m("POST", "/scan", { token: staff, body: { mode: "app", qr: c2.qr } })).body.data;
      const r2 = (await m("POST", "/redeem", { token: staff, body: { scanId: scan2.scanId } })).body.data;
      assert.equal(Date.parse(r2.availableAgainAt) - Date.parse(r2.redeemedAt), 3 * 86_400_000);
    } finally {
      await sql(`UPDATE redemption_rules SET block_amount = 1, block_unit = 'month' WHERE card_type_key = $1`, [plan.plan]);
    }

    // A QR that timed out, and another partner's staff
    const other = await registerMember({ phone: null });
    const late = (await call("POST", `/api/v1/offers/${s.latte}/claim`, { token: other.auth.accessToken, body: { branchId: s.pearl } })).body.data;
    await sql(`UPDATE offer_redemptions SET expires_at = now() - interval '1 second' WHERE idempotency_key = $1`, [late.idempotencyKey]);
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "app", qr: late.qr } }), 400, "CLAIM_EXPIRED");
    const elsewhere = await setup();
    const otherStaff = (await m("POST", "/auth/login", { body: { email: elsewhere.email, password: elsewhere.password } })).body.data.accessToken;
    const fresh = (await call("POST", `/api/v1/offers/${s.latte}/claim`, { token: other.auth.accessToken, body: { branchId: s.pearl } })).body.data;
    expectError(await m("POST", "/scan", { token: otherStaff, body: { mode: "app", qr: fresh.qr } }), 400, "QR_OTHER_PARTNER");

    // Every scan is kept with its result
    const results = (await sql(`SELECT result FROM qr_scans WHERE partner_user_id = $1 ORDER BY scanned_at`, [s.staffId])).map((x) => x.result);
    assert.deepEqual(results, ["other_branch", "wrong_mode", "invalid_qr", "ok", "claim_used", "ok", "claim_expired"]);
    const history = (await m("GET", "/redemptions", { token: staff })).body.data;
    assert.deepEqual([history.total, history.summary.redemptions, history.summary.membersSaved, history.summary.today], [2, 2, 40, 2]);
    // One branch only
    const atSouq = (await m("GET", `/redemptions?branchId=${s.souq}`, { token: staff })).body.data;
    assert.deepEqual([atSouq.total, atSouq.items[0].branchId, atSouq.summary.today], [1, s.souq, 1]);
    const atPearl = (await m("GET", `/redemptions?branchId=${s.pearl}`, { token: staff })).body.data;
    assert.deepEqual([atPearl.total, atPearl.items[0].offerId], [1, s.cake]);
    const notOurs = await m("GET", `/redemptions?branchId=${elsewhere.pearl}`, { token: staff });
    assert.deepEqual([notOurs.body.success, notOurs.body.code], [false, "BRANCH_NOT_FOUND"]);
  });

  test("the card QR: the member's own QR, the staff pick the offer; a replaced card stops working", async () => {
    const s = await setup();
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const card = (await call("GET", "/api/v1/profile/card-qr", { token })).body.data;
    assert.match(card.qr, /^https:\/\/tamelite\.com\/m\/[0-9a-f]{32}$/);
    // Tied to the Pearl branch: no need to say which
    await sql(`UPDATE partner_users SET branch_id = $2 WHERE id = $1`, [s.staffId, s.pearl]);
    const staff = (await m("POST", "/auth/login", { body: { email: s.email, password: s.password } })).body.data.accessToken;

    // Tied to Pearl: another branch is refused
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.souq, qr: card.qr } }), 400, "BRANCH_NOT_FOUND");
    const scan = (await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.pearl, qr: card.qr } })).body.data;
    assert.deepEqual([scan.mode, scan.branchId, scan.cardNumber], ["card", s.pearl, card.cardNumber]);
    assert.deepEqual(scan.offers.map((o) => [o.id, o.canRedeem]).sort(), [[s.latte, true], [s.cake, true]].sort());
    expectError(await m("POST", "/redeem", { token: staff, body: { scanId: scan.scanId } }), 400, "OFFER_REQUIRED");
    const r = (await m("POST", "/redeem", { token: staff, body: { scanId: scan.scanId, offerId: s.cake } })).body.data;
    // The member gets a receipt by email (English and Arabic)
    for (let i = 0; i < 50 && !inbox.some((x) => x.to === member.email.toLowerCase() && x.raw.includes("Offer redeemed")); i++) await new Promise((res) => setTimeout(res, 100));
    const receipt = inbox.filter((x) => x.to === member.email.toLowerCase() && x.raw.includes("Offer redeemed")).at(-1)?.raw.replace(/=\r?\n/g, "");
    assert.ok(receipt, "redemption email sent");
    for (const part of [`Cake ${s.stamp}`, "Pearl", r.reference, "QAR 20", "Your membership card", "Kind regards,"]) assert.ok(receipt.includes(part), `the email has "${part}"`);
    assert.deepEqual([r.source, r.offerId, r.branchId, r.cardNumber], ["card_qr", s.cake, s.pearl, card.cardNumber]);
    // Scanned again: the used offer shows as used
    const again = (await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.pearl, qr: card.qr.split("/").pop() } })).body.data;
    const cake = again.offers.find((o) => o.id === s.cake);
    assert.deepEqual([cake.canRedeem, cake.isRedeemed, typeof cake.availableAgainAt], [false, true, "string"]);
    expectError(await m("POST", "/redeem", { token: staff, body: { scanId: again.scanId, offerId: s.cake } }), 400, "OFFER_ALREADY_REDEEMED");
    const [row] = await sql(`SELECT source, partner_user_id, scan_id, member_id, savings::int FROM offer_redemptions WHERE id = $1`, [r.id]);
    assert.deepEqual([row.source, row.partner_user_id, row.scan_id, row.member_id, row.savings], ["card_qr", s.staffId, scan.scanId, member.auth.member.id, 20]);

    // Lost card: a new QR; the old one is refused (and kept)
    await sql(`UPDATE member_qr_codes SET status = 'replaced', replaced_at = now() WHERE member_id = $1 AND status = 'active'`, [member.auth.member.id]);
    await sql(`INSERT INTO member_qr_codes (member_id) VALUES ($1)`, [member.auth.member.id]);
    expectError(await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.pearl, qr: card.qr } }), 400, "QR_REPLACED");
    const renewed = (await call("GET", "/api/v1/profile/card-qr", { token })).body.data;
    assert.notEqual(renewed.qr, card.qr);
    assert.equal((await m("POST", "/scan", { token: staff, body: { mode: "card", branchId: s.pearl, qr: renewed.qr } })).status, 200);
  });
  test("one scan at a time per QR: another phone is refused while it's in progress; same phone resumes; cancel frees it", async () => {
    const s = await setup();
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const staff = (await m("POST", "/auth/login", { body: { email: s.email, password: s.password } })).body.data.accessToken;
    const phone = (id) => ({ ...partnerAppHeaders, "X-Device-Id": id });
    const modeOf = (qr) => (qr.startsWith("TAMELITE-R:") ? "app" : "card");
    const scanOn = (id, qr, branchId = s.pearl) => call("POST", "/api/v1/partner-app/scan", { token: staff, body: { mode: modeOf(qr), qr, branchId }, headers: phone(id) });
    const claim = (await call("POST", `/api/v1/offers/${s.latte}/claim`, { token, body: { branchId: s.pearl } })).body.data;

    // No device id: refused
    expectError(await call("POST", "/api/v1/partner-app/scan", { token: staff, body: { mode: "app", qr: claim.qr, branchId: s.pearl } }), 400, "INVALID_DEVICE_HEADERS");
    // Two phones at the same moment: one gets it, the other is told it's in use
    const [a, b] = await Promise.all([scanOn("till-a", claim.qr), scanOn("till-b", claim.qr)]);
    const won = [a, b].find((r) => r.status === 200);
    const lost = [a, b].find((r) => r.status !== 200);
    assert.ok(won && lost, JSON.stringify([a.body, b.body]));
    expectError(lost, 400, "QR_IN_USE");
    assert.match(lost.body.message, /being scanned at Pearl/);
    const winner = won === a ? "till-a" : "till-b";
    const other = winner === "till-a" ? "till-b" : "till-a";
    // The member's app sees it's being scanned
    assert.equal((await call("GET", `/api/v1/offers/claims/${claim.idempotencyKey}`, { token })).body.data.status, "scanned");
    // The same phone scanning again gets the same scan back
    const again = (await scanOn(winner, claim.qr)).body.data;
    assert.deepEqual([again.scanId, again.resumed], [won.body.data.scanId, true]);
    // Only the phone that scanned can confirm or cancel
    expectError(await call("POST", "/api/v1/partner-app/redeem", { token: staff, body: { scanId: again.scanId }, headers: phone(other) }), 400, "SCAN_NOT_FOUND");
    expectError(await call("POST", `/api/v1/partner-app/scans/${again.scanId}/cancel`, { token: staff, headers: phone(other) }), 400, "SCAN_NOT_FOUND");
    // Cancel frees the QR for the other phone; the cancelled scan can't be confirmed
    assert.equal((await call("POST", `/api/v1/partner-app/scans/${again.scanId}/cancel`, { token: staff, headers: phone(winner) })).body.data.cancelled, true);
    expectError(await call("POST", "/api/v1/partner-app/redeem", { token: staff, body: { scanId: again.scanId }, headers: phone(winner) }), 400, "SCAN_CANCELLED");
    const taken = (await scanOn(other, claim.qr)).body.data;
    assert.equal(taken.resumed, false);
    const done = await call("POST", "/api/v1/partner-app/redeem", { token: staff, body: { scanId: taken.scanId }, headers: phone(other) });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    expectError(await scanOn(winner, claim.qr), 400, "CLAIM_ALREADY_USED");

    // The card QR too, and an expired scan frees it by itself
    const card = (await call("GET", "/api/v1/profile/card-qr", { token })).body.data;
    const first = (await scanOn("till-a", card.qr)).body.data;
    expectError(await scanOn("till-b", card.qr), 400, "QR_IN_USE");
    await sql(`UPDATE qr_scans SET expires_at = now() - interval '1 second' WHERE id = $1`, [first.scanId]);
    assert.equal((await scanOn("till-b", card.qr)).status, 200);
    const results = (await sql(`SELECT result, count(*)::int AS n FROM qr_scans WHERE partner_user_id = $1 GROUP BY result`, [s.staffId])).reduce((o, r) => ({ ...o, [r.result]: r.n }), {});
    assert.equal(results.qr_in_use, 2, "refused scans are kept");
  });
});

describe("global search: the branches anything leads to", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("branch, location, partner, category, sub-category and offer matches; one row per branch; 10 per page", async () => {
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const main = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Zorbcat ${stamp}`]);
    const sub = await one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $2) RETURNING id`, [main, `Zorbsub ${stamp}`]);
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Zorbpartner ${stamp}`, main]);
    const branch = (name, extra = {}) =>
      one(`INSERT INTO partner_branches (partner_id, name_en, name_ar, category_id, address_en) VALUES ($1, $2, $2, $3, $4) RETURNING id`, [partner, name, extra.categoryId ?? null, extra.address ?? ""]);
    const bay = await branch(`Zorbbay ${stamp}`, { categoryId: sub });
    const mall = await branch(`Mall ${stamp}`, { address: `Zorbstreet ${stamp}` });
    const plain = await branch(`Plain ${stamp}`);
    const location = await one(`INSERT INTO popular_locations (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Zorbplace ${stamp}`]);
    await sql(`UPDATE partner_branches SET location_id = $2 WHERE id = $1`, [plain, location]);
    // An offer only at "Mall"
    const offer = await one(`INSERT INTO offers (partner_id, title_en, title_ar, all_branches) VALUES ($1, $2, $2, false) RETURNING id`, [partner, `Zorbride ${stamp}`]);
    await sql(`INSERT INTO offer_branches (offer_id, branch_id) VALUES ($1, $2)`, [offer, mall]);
    // Branches are sent only with a live offer: Bay and Plain get "Basic"; Ghost gets none
    const basic = await one(`INSERT INTO offers (partner_id, title_en, title_ar, all_branches) VALUES ($1, $2, $2, false) RETURNING id`, [partner, `Basic ${stamp}`]);
    await sql(`INSERT INTO offer_branches (offer_id, branch_id) VALUES ($1, $2), ($1, $3)`, [basic, bay, plain]);
    const ghost = await branch(`Zorbghost ${stamp}`);
    try {
      const search = async (q, extra = "") => (await call("GET", `/api/v1/search?q=${encodeURIComponent(q)}${extra}`, { token })).body.data;
      const hits = async (q) => (await search(q)).items.map((b) => [b.id, b.matchedBy]).sort();
      assert.deepEqual(await hits(`Zorbbay ${stamp}`), [[bay, "branch"]], "a branch's name");
      assert.deepEqual(await hits(`Zorbghost ${stamp}`), [], "no live offer: never sent");
      assert.deepEqual(await hits(`Zorbstreet ${stamp}`), [[mall, "branch"]], "a branch's address");
      assert.deepEqual(await hits(`Zorbplace ${stamp}`), [[plain, "location"]], "a popular location: its branches");
      assert.deepEqual(await hits(`Zorbsub ${stamp}`), [[bay, "category"]], "a sub-category: the branches in it");
      assert.deepEqual((await hits(`Zorbcat ${stamp}`)).map(([id]) => id).sort(), [bay, mall, plain].sort(), "a main category: everything under it");
      assert.deepEqual(await hits(`Zorbride ${stamp}`), [[mall, "offer"]], "an offer: where it can be used");
      const byPartner = await search(`Zorbpartner ${stamp}`);
      assert.deepEqual([byPartner.total, byPartner.items.every((b) => b.matchedBy === "partner")], [3, true]);
      // Matching several ways: once, by its best match
      const all = await search(stamp);
      assert.equal(new Set(all.items.map((b) => b.id)).size, all.items.length);
      assert.deepEqual([all.total, all.items.find((b) => b.id === plain).locationName], [3, `Zorbplace ${stamp}`]);
      // Pages: 10 by default
      const paged = await search(stamp, "&page=2&pageSize=2");
      assert.deepEqual([paged.page, paged.pageSize, paged.total, paged.items.length, paged.hasMore], [2, 2, 3, 1, false]);
      // An inactive location isn't a match any more
      await sql(`UPDATE popular_locations SET status = 'inactive' WHERE id = $1`, [location]);
      assert.deepEqual(await hits(`Zorbplace ${stamp}`), []);
      const bad = await call("GET", "/api/v1/search?q=x&pageSize=500", { token });
      assert.deepEqual([bad.status, bad.body.success, bad.body.code], [200, false, "VALIDATION_ERROR"]);

      // No q: the branches of one kind. With q, type is ignored
      const byType = async (type, extra = "") => (await call("GET", `/api/v1/search?type=${type}&pageSize=50${extra}`, { token })).body.data;
      const allTypes = await byType("branches", "&pageSize=50");
      assert.equal(allTypes.type, "branches");
      assert.ok(allTypes.total >= 3 && allTypes.items.every((b) => b.matchedBy === "branch"));
      // Nearest first with lat / lng
      const nearMe = await byType("branches", "&lat=25.2867&lng=51.5333");
      const distances = nearMe.items.map((b) => b.distanceKm ?? Infinity);
      assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
      const pages = await byType("branches", "&pageSize=1");
      assert.ok(pages.items.length === 1 && pages.hasMore);
      const find = (list, id) => list.items.find((b) => b.id === id) ?? null;
      const everything = async (type) => {
        const first = await byType(type);
        const items = [...first.items];
        for (let page = 2; items.length < first.total; page++) items.push(...(await byType(type, `&page=${page}`)).items);
        return { items };
      };
      const cats = await everything("categories");
      assert.deepEqual([find(cats, bay)?.matchedBy, find(cats, bay)?.matchedText], ["category", `Zorbcat ${stamp}`], "a sub-category's branch: its main category");
      const subs = await everything("subcategories");
      assert.equal(find(subs, bay)?.matchedText, `Zorbsub ${stamp}`);
      assert.equal(find(subs, mall), null, "not in a sub-category");
      const partners = await everything("partners");
      assert.equal(find(partners, plain)?.matchedText, `Zorbpartner ${stamp}`);
      const withOffers = await everything("offers");
      assert.deepEqual([find(withOffers, mall)?.matchedBy, find(withOffers, mall)?.matchedText], ["offer", `Zorbride ${stamp}`]);
      assert.equal(find(withOffers, bay)?.matchedText, `Basic ${stamp}`);
      assert.equal(find(withOffers, ghost), null, "no offer at this branch");
      for (const list of [allTypes, cats, subs, partners]) assert.equal(find(list, ghost), null, "a branch without an offer isn't sent");
      const both = (await call("GET", `/api/v1/search?q=${encodeURIComponent(`Zorbbay ${stamp}`)}&type=offers`, { token })).body.data;
      assert.deepEqual(both.items.map((b) => b.id), [bay], "q wins over type");
      const wrong = await call("GET", "/api/v1/search?type=malls", { token });
      assert.deepEqual([wrong.body.success, wrong.body.code], [false, "VALIDATION_ERROR"]);
    } finally {
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    }
  });

  test("popular locations: active ones with branches that have offers, and the branches of one by its id, in pages", async () => {
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const category = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Loccat ${stamp}`]);
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Locpartner ${stamp}`, category]);
    const location = await one(`INSERT INTO popular_locations (name_en, name_ar) VALUES ($1, $2) RETURNING id`, [`Vendome ${stamp}`, `فاندوم ${stamp}`]);
    const empty = await one(`INSERT INTO popular_locations (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Empty ${stamp}`]);
    for (const n of [1, 2, 3]) {
      await sql(`INSERT INTO partner_branches (partner_id, name_en, name_ar, location_id) VALUES ($1, $2, $2, $3)`, [partner, `Shop ${n} ${stamp}`, location]);
    }
    // One offer for all its branches (a location is sent only with branches that have offers)
    await sql(`INSERT INTO offers (partner_id, title_en, title_ar) VALUES ($1, $2, $2)`, [partner, `Shop deal ${stamp}`]);
    try {
      const list = (await call("GET", "/api/v1/popular-locations?pageSize=50", { token, lang: "ar" })).body.data;
      const mine = list.items.find((l) => l.id === location);
      assert.deepEqual([mine.name, mine.branchCount, "image" in mine], [`فاندوم ${stamp}`, 3, true]);
      // Without a branch that has an offer: not sent
      assert.ok(!list.items.some((l) => l.id === empty));
      const none = await call("GET", `/api/v1/popular-locations/${empty}/branches`, { token });
      assert.deepEqual([none.body.success, none.body.code], [false, "LOCATION_NOT_FOUND"]);
      const branches = (await call("GET", `/api/v1/popular-locations/${location}/branches?pageSize=2`, { token })).body.data;
      assert.deepEqual([branches.location.name, branches.total, branches.items.length, branches.hasMore, branches.items[0].locationId], [`Vendome ${stamp}`, 3, 2, true, location]);
      await sql(`UPDATE popular_locations SET status = 'inactive' WHERE id = $1`, [location]);
      const gone = await call("GET", `/api/v1/popular-locations/${location}/branches`, { token });
      assert.deepEqual([gone.body.success, gone.body.code], [false, "LOCATION_NOT_FOUND"]);
    } finally {
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    }
  });

  test("lists that can grow come in pages: a partner's branches, new brands, sub-categories, applications, promotions", async () => {
    const member = await registerMember({ phone: null });
    const token = member.auth.accessToken;
    const paged = (body) => ["items", "total", "page", "pageSize", "hasMore"].every((k) => k in body);
    for (const url of ["/api/v1/partners/new-brands?pageSize=2", "/api/v1/partner-applications", "/api/v1/promotions", "/api/v1/popular-locations"]) {
      const res = await call("GET", url, { token });
      assert.ok(res.body.success && paged(res.body.data), `${url}: ${JSON.stringify(res.body).slice(0, 200)}`);
    }
    const brands = (await call("GET", "/api/v1/partners/new-brands?limit=1", { token })).body.data;
    assert.equal(brands.pageSize, 1, "limit is still accepted");
    const [{ id: partner }] = await sql(`SELECT p.id FROM partners p WHERE p.status = 'active' AND EXISTS (SELECT 1 FROM partner_branches b WHERE b.partner_id = p.id AND b.status = 'active') LIMIT 1`);
    const branches = (await call("GET", `/api/v1/partners/${partner}/branches?pageSize=1`, { token })).body.data;
    assert.ok(paged(branches) && branches.items.length <= 1 && branches.partner);
    const [{ id: main }] = await sql(`SELECT c.id FROM categories c WHERE c.parent_id IS NULL AND c.is_active AND EXISTS (SELECT 1 FROM categories s WHERE s.parent_id = c.id) LIMIT 1`);
    const subs = (await call("GET", `/api/v1/categories/${main}/sub-categories?pageSize=1`, { token })).body.data;
    assert.ok(subs.success === undefined && paged(subs) && subs.items.length <= 1, JSON.stringify(subs).slice(0, 200));
  });
});

describe("cancel and upgrade the membership", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("upgrade to a higher card from today; never down; cancel goes back to Free with a note (kept)", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    // Two paid cards: Silver (QAR 50 / month) and Gold (QAR 120 / month), 1 month and 1 year
    const card = async (name, monthly) => {
      const key = `${name.toLowerCase()}-${stamp}`;
      await sql(`INSERT INTO card_types (key, name_en, name_ar, price, is_free, is_active) VALUES ($1, $2, $2, $3, false, true)`, [key, `${name} ${stamp}`, monthly]);
      await sql(
        `INSERT INTO card_type_prices (card_type_key, period_key, price) VALUES ($1, '1_month', $2), ($1, '1_year', $3)`,
        [key, monthly, monthly * 10],
      );
      return key;
    };
    // Priority: 1 = the highest; each new card type goes last, so Gold (added first) is above Silver
    const gold = await card("Gold", 120);
    const silver = await card("Silver", 50);
    try {
      expectError(await call("POST", "/api/v1/profile/membership/cancel", { token, body: { confirm: true } }), 400, "NO_MEMBERSHIP_TO_CANCEL");
      await call("POST", "/api/v1/profile/membership", { token, body: { cardType: gold, membershipPeriod: "1_month" } });
      // Gold -> Silver is not an upgrade
      expectError(await call("POST", "/api/v1/profile/membership/upgrade", { token, body: { cardType: silver } }), 400, "NOT_AN_UPGRADE");
      expectError(await call("POST", "/api/v1/profile/membership/upgrade", { token, body: { cardType: gold } }), 400, "ALREADY_ON_THIS_CARD");
      await sql(`UPDATE members SET plan = $2 WHERE id = $1`, [m.auth.member.id, silver]);
      await sql(`UPDATE membership_periods SET card_type = $2 WHERE member_id = $1 AND source = 'app_signup'`, [m.auth.member.id, silver]);
      // Silver -> Gold: from today, for the same period as now
      const up = await call("POST", "/api/v1/profile/membership/upgrade", { token, body: { cardType: gold } });
      assert.equal(up.status, 200, JSON.stringify(up.body));
      assert.deepEqual([up.body.data.card.type.key, up.body.data.membership.period], [gold, "1_month"]);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar" }).format(new Date());
      assert.equal(up.body.data.membership.startDate, today);

      const cancel = await call("POST", "/api/v1/profile/membership/cancel", { token, body: { confirm: true, reason: "Too expensive" } });
      assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
      const [{ is_free: isFree }] = await sql(`SELECT t.is_free FROM members m JOIN card_types t ON t.key = m.plan WHERE m.id = $1`, [m.auth.member.id]);
      assert.equal(isFree, true, "back on the Free card");
      assert.equal(cancel.body.data.membership.period, "none");
      const history = await sql(`SELECT source, card_type, note, ended_early_at IS NOT NULL AS ended_early FROM membership_periods WHERE member_id = $1 ORDER BY created_at`, [m.auth.member.id]);
      assert.deepEqual(history.map((h) => h.source), ["app_signup", "app_signup", "upgrade", "member_cancel"]);
      assert.match(history[2].note, /Membership cancelled by the member \(was Gold .*\): Too expensive/);
      assert.equal(history[2].ended_early, true);
      assert.match(history[3].note, /Membership cancelled by the member/);
      expectError(await call("POST", "/api/v1/profile/membership/cancel", { token, body: {} }), 400, "VALIDATION_ERROR");
    } finally {
      await sql(`UPDATE card_types SET is_active = false WHERE key = ANY($1)`, [[silver, gold]]);
    }
  });
});

describe("the personalised card (front and back photos)", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("upload, save the framing (both sides at once), restore after signing in again, signed private links, reset", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const { default: sharp } = await import("sharp");
    const photo = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 90, b: 120 } } }).jpeg().toBuffer();
    const upload = async (side, body) => {
      const form = new FormData();
      if (side) form.append("side", side);
      form.append("file", new Blob([body]), "card.jpg");
      const res = await fetch(`${API_URL}/api/v1/profile/card-design/photos`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
      return { status: res.status, body: await res.json() };
    };
    // Nothing yet: both sides show the card type's default artwork
    let design = (await call("GET", "/api/v1/profile/card-design", { token })).body.data;
    assert.deepEqual([design.front, design.back, design.holderName, design.cardNumber], [null, null, "App Member", m.auth.member.card.number]);
    assert.match(design.qr, /\/m\/[0-9a-f]{32}$/, "the card QR, not the card number");
    assert.ok("defaultFrontUrl" in design && "defaultBackUrl" in design);

    expectError(await upload(null, await photo(1600, 1200)), 400, "VALIDATION_ERROR");
    expectError(await upload("front", Buffer.from("nope")), 400, "FILE_NOT_IMAGE");
    const front = await upload("front", await photo(3000, 2000));
    assert.equal(front.status, 201, JSON.stringify(front.body));
    assert.deepEqual([front.body.data.width, front.body.data.height, front.body.data.side], [3000, 2000, "front"]);
    const back = (await upload("back", await photo(1200, 900))).body.data;

    // The photo is private: only the signed link works, and only unchanged
    const got = await fetch(front.body.data.url);
    assert.deepEqual([got.status, got.headers.get("content-type")], [200, "image/webp"]);
    assert.equal((await fetch(front.body.data.url.replace(/sig=[0-9a-f]+/, "sig=" + "0".repeat(64)))).status, 401);
    assert.equal((await fetch(front.body.data.url.replace(/expires=\d+/, "expires=1"))).status, 401);

    // Crops must have the card's shape and stay inside the photo
    const card = 816 / 514;
    const cropFor = (p, w) => ({ x: 0.1, y: 0.1, w, h: (w * p.width) / card / p.height });
    const frontCrop = cropFor(front.body.data, 0.5);
    expectError(await call("PUT", "/api/v1/profile/card-design", { token, body: { front: { photoId: front.body.data.photoId, crop: { x: 0, y: 0, w: 1, h: 1 } }, back: null } }), 400, "CROP_INVALID");
    expectError(await call("PUT", "/api/v1/profile/card-design", { token, body: { front: { photoId: front.body.data.photoId, crop: { ...frontCrop, x: 0.8 } }, back: null } }), 400, "CROP_INVALID");
    const other = await registerMember({ phone: null });
    expectError(await call("PUT", "/api/v1/profile/card-design", { token: other.auth.accessToken, body: { front: { photoId: front.body.data.photoId, crop: frontCrop }, back: null } }), 400, "PHOTO_NOT_FOUND");
    const saved = await call("PUT", "/api/v1/profile/card-design", {
      token,
      body: { front: { photoId: front.body.data.photoId, crop: frontCrop }, back: { photoId: back.photoId, crop: cropFor(back, 0.6) } },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual([saved.body.data.front.photoId, saved.body.data.front.lowResolution, saved.body.data.back.lowResolution], [front.body.data.photoId, false, true]);

    // Signing in again (another phone): the same design and framing come back
    const again = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: m.password } });
    design = (await call("GET", "/api/v1/profile/card-design", { token: again.body.data.accessToken })).body.data;
    assert.deepEqual([design.front.photoId, design.front.crop, design.back.photoId], [front.body.data.photoId, frontCrop, back.photoId]);

    // Reset: both sides back to the default; the photos are kept, marked removed
    const reset = (await call("DELETE", "/api/v1/profile/card-design", { token })).body.data;
    assert.deepEqual([reset.front, reset.back], [null, null]);
    const rows = await sql(`SELECT status FROM attachments WHERE id = ANY($1::uuid[])`, [[front.body.data.photoId, back.photoId]]);
    assert.deepEqual(rows.map((r) => r.status), ["removed", "removed"]);
  });
});

describe("an expired membership and renewing it", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("after it ends the member still signs in (as Free), sees it expired, and renews it from the app", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    const key = `gold-${stamp}`;
    await sql(`INSERT INTO card_types (key, name_en, name_ar, price, is_free, is_active) VALUES ($1, $2, $2, 120, false, true)`, [key, `Gold ${stamp}`]);
    await sql(`INSERT INTO card_type_prices (card_type_key, period_key, price) VALUES ($1, '1_month', 120), ($1, '1_year', 1200)`, [key]);
    try {
      expectError(await call("POST", "/api/v1/profile/membership/renew", { token, body: {} }), 400, "NOTHING_TO_RENEW");
      assert.equal((await call("GET", "/api/v1/profile", { token })).body.data.membershipState.status, "none");
      await call("POST", "/api/v1/profile/membership", { token, body: { cardType: key, membershipPeriod: "1_month" } });
      let state = (await call("GET", "/api/v1/profile", { token })).body.data.membershipState;
      assert.deepEqual([state.status, state.canRenew, state.renewCardType], ["active", false, key]);

      // It ends: the daily job's way (back to the Free card, still active)
      await sql(`UPDATE membership_periods SET start_date = CURRENT_DATE - 31, end_date = CURRENT_DATE - 1 WHERE member_id = $1 AND card_type = $2`, [m.auth.member.id, key]);
      await sql(`UPDATE members SET plan = 'free', membership_period = 'none', membership_start = CURRENT_DATE, membership_end = NULL WHERE id = $1`, [m.auth.member.id]);
      await sql(`INSERT INTO membership_periods (member_id, period, start_date, card_type, source) VALUES ($1, 'none', CURRENT_DATE, 'free', 'ended_to_free')`, [m.auth.member.id]);
      state = (await call("GET", "/api/v1/profile", { token })).body.data.membershipState;
      assert.deepEqual([state.status, state.endedMembership.cardType, state.endedMembership.period, state.canRenew], ["expired", key, "1_month", true]);

      // Even with the "expired" status (no Free card to move to) the member signs in
      await sql(`UPDATE members SET status = 'expired' WHERE id = $1`, [m.auth.member.id]);
      const again = await call("POST", "/api/v1/auth/login", { body: { email: m.email, password: m.password } });
      assert.equal(again.status, 200, JSON.stringify(again.body));

      // Renew: the same card and period, from today; active again
      const renewed = await call("POST", "/api/v1/profile/membership/renew", { token: again.body.data.accessToken, body: {} });
      assert.equal(renewed.status, 200, JSON.stringify(renewed.body));
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Qatar" }).format(new Date());
      assert.deepEqual([renewed.body.data.status, renewed.body.data.card.type.key, renewed.body.data.membership.period, renewed.body.data.membership.startDate], ["active", key, "1_month", today]);
      assert.equal(renewed.body.data.membershipState.status, "active");
      assert.equal(renewed.body.data.request.status, "completed", "payments not connected: completes at once");
      const t2 = again.body.data.accessToken;
      // While it runs: not yet (more than 15 days left)
      const tooEarly = await call("POST", "/api/v1/profile/membership/renew", { token: t2, body: {} });
      expectError(tooEarly, 400, "RENEWAL_NOT_OPEN");
      assert.match(tooEarly.body.message, /You can renew from \d{4}-\d{2}-\d{2}/);
      state = (await call("GET", "/api/v1/profile", { token: t2 })).body.data.membershipState;
      assert.deepEqual([state.canRenew, typeof state.renewOpensOn], [false, "string"]);
      // In its last 15 days: once; the next period starts the day after it ends
      await sql(`UPDATE members SET membership_end = CURRENT_DATE + 10 WHERE id = $1`, [m.auth.member.id]);
      assert.equal((await call("GET", "/api/v1/profile", { token: t2 })).body.data.membershipState.canRenew, true);
      const early = (await call("POST", "/api/v1/profile/membership/renew", { token: t2, body: { membershipPeriod: "1_year" } })).body.data;
      assert.ok(early.membership.startDate > today, "starts after the current one ends");
      expectError(await call("POST", "/api/v1/profile/membership/renew", { token: t2, body: {} }), 400, "ALREADY_RENEWED");
      state = (await call("GET", "/api/v1/profile", { token: t2 })).body.data.membershipState;
      assert.deepEqual([state.canRenew, state.renewed], [false, true]);
      const [last] = await sql(`SELECT source, note FROM membership_periods WHERE member_id = $1 ORDER BY created_at DESC LIMIT 1`, [m.auth.member.id]);
      assert.deepEqual([last.source, last.note], ["renewal", "Renewed by the member in the app"]);

      // A request waiting for payment blocks any other until it's paid, cancelled or expired
      await sql(
        `INSERT INTO membership_requests (member_id, kind, card_type_key, period_key, amount, status, expires_at) VALUES ($1, 'upgrade', $2, '1_month', 120, 'pending_payment', now() + interval '30 minutes')`,
        [m.auth.member.id, key],
      );
      expectError(await call("POST", "/api/v1/profile/membership/cancel", { token: t2, body: { confirm: true } }).then(async (r) => {
        // (cancelling the membership itself isn't a payment request: allowed)
        assert.equal(r.status, 200, JSON.stringify(r.body));
        return call("POST", "/api/v1/profile/membership", { token: t2, body: { cardType: key, membershipPeriod: "1_month" } });
      }), 400, "REQUEST_PENDING");
      const open = (await call("GET", "/api/v1/profile/membership/request", { token: t2 })).body.data.request;
      assert.deepEqual([open.status, open.kind, open.amount], ["pending_payment", "upgrade", 120]);
      assert.equal((await call("GET", "/api/v1/profile", { token: t2 })).body.data.membershipState.pendingRequest.id, open.id);
      assert.equal((await call("DELETE", "/api/v1/profile/membership/request", { token: t2 })).body.data.request.status, "cancelled");
      expectError(await call("DELETE", "/api/v1/profile/membership/request", { token: t2 }), 400, "NO_PENDING_REQUEST");
      const chosen = await call("POST", "/api/v1/profile/membership", { token: t2, body: { cardType: key, membershipPeriod: "1_month" } });
      assert.deepEqual([chosen.status, chosen.body.data.request.amount, chosen.body.data.request.kind], [200, 120, "choose"]);
      // Only one pending request per member, enforced by the database
      await sql(`INSERT INTO membership_requests (member_id, kind, card_type_key, period_key, amount, status, expires_at) VALUES ($1, 'renew', $2, '1_month', 120, 'pending_payment', now() + interval '30 minutes')`, [m.auth.member.id, key]);
      await assert.rejects(
        sql(`INSERT INTO membership_requests (member_id, kind, card_type_key, period_key, amount, status, expires_at) VALUES ($1, 'renew', $2, '1_month', 120, 'pending_payment', now() + interval '30 minutes')`, [m.auth.member.id, key]),
        /membership_requests_one_pending/,
      );
    } finally {
      await sql(`UPDATE card_types SET is_active = false WHERE key = $1`, [key]);
    }
  });
});

describe("partner promotions", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("only live ones: active, in their dates, partner active, with a picture", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    const [{ id: partner }] = await sql(`INSERT INTO partners (name_en, name_ar, status) VALUES ($1, $2, 'active') RETURNING id`, [`Promo ${stamp}`, `ترويج ${stamp}`]);
    // A partner is sent only with an open branch that has a live offer
    await sql(`INSERT INTO partner_branches (partner_id, name_en, name_ar) VALUES ($1, 'Main', 'Main')`, [partner]);
    const [{ id: promoOffer }] = await sql(`INSERT INTO offers (partner_id, title_en, title_ar) VALUES ($1, $2, $2) RETURNING id`, [partner, `Promo deal ${stamp}`]);
    const promo = async (startOffset, endOffset, status = "active", picture = true) => {
      const [{ id }] = await sql(
        `INSERT INTO partner_promotions (partner_id, starts_on, ends_on, status) VALUES ($1, CURRENT_DATE + $2::int, CURRENT_DATE + $3::int, $4) RETURNING id`,
        [partner, startOffset, endOffset, status],
      );
      if (picture) {
        const key = `promotions/test/${id}`;
        await sql(
          `INSERT INTO attachments (owner_type, owner_id, purpose, mime_type, size_bytes, width, height, storage_key, variants)
           VALUES ('promotion', $1, 'cover', 'image/webp', 1000, 1600, 800, $2, $3)`,
          [id, key, JSON.stringify({ small: { key: `${key}-small.webp` }, medium: { key: `${key}-medium.webp` }, large: { key: `${key}-large.webp` } })],
        );
      }
      return id;
    };
    const live = await promo(-1, 5);
    const lastDay = await promo(-3, 0);
    const scheduled = await promo(2, 9);
    const ended = await promo(-9, -1);
    const off = await promo(-1, 5, "inactive");
    const removed = await promo(-1, 5, "removed");
    const noPicture = await promo(-1, 5, "active", false);
    try {
      const res = await call("GET", "/api/v1/promotions", { token, lang: "ar" });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const mine = res.body.data.items.filter((p) => p.partnerId === partner);
      assert.deepEqual(mine.map((p) => p.id).sort(), [live, lastDay].sort(), "the end date is the last day shown");
      for (const id of [scheduled, ended, off, removed, noPicture]) assert.ok(!mine.some((p) => p.id === id));
      const one = mine.find((p) => p.id === live);
      assert.deepEqual([one.partnerName, one.image.endsWith(`${live}-large.webp`), one.imageMedium.endsWith(`${live}-medium.webp`)], [`ترويج ${stamp}`, true, true]);
      assert.match(one.startsOn, /^\d{4}-\d{2}-\d{2}$/);
      // Its offer ends: the partner has nothing to offer, so its promotions aren't sent
      await sql(`UPDATE offers SET status = 'inactive' WHERE id = $1`, [promoOffer]);
      assert.ok(!(await call("GET", "/api/v1/promotions", { token })).body.data.items.some((p) => p.partnerId === partner));
      await sql(`UPDATE offers SET status = 'active' WHERE id = $1`, [promoOffer]);
      // The partner goes inactive: none of its promotions are sent
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
      assert.ok(!(await call("GET", "/api/v1/promotions", { token })).body.data.items.some((p) => p.partnerId === partner));
      expectError(await call("GET", "/api/v1/promotions"), 401, "AUTH_REQUIRED");
    } finally {
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
      await sql(`UPDATE partner_promotions SET status = 'removed' WHERE partner_id = $1`, [partner]);
    }
  });
});

describe("offer prices per card type", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("a member sees the price for their own card; a card the offer isn't for sees it locked", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    // A category open to every card type (no plan limits)
    const category = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Pricecat ${stamp}`]);
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Priced ${stamp}`, category]);
    await sql(`INSERT INTO partner_branches (partner_id, name_en, name_ar) VALUES ($1, 'Main', 'Main')`, [partner]);
    const [{ plan }] = await sql(`SELECT plan FROM members WHERE id = $1`, [m.auth.member.id]);
    const offer = async (title, prices) => {
      const id = await one(`INSERT INTO offers (partner_id, title_en, title_ar, original_price, offer_price) VALUES ($1, $2, $2, 100, 40) RETURNING id`, [partner, title]);
      for (const [key, price, percent] of prices) {
        await sql(`INSERT INTO offer_card_prices (offer_id, card_type_key, discount_kind, discount_percent, offer_price) VALUES ($1, $2, 'percent', $3, $4)`, [id, key, percent, price]);
      }
      return id;
    };
    const forMine = await offer(`Mine ${stamp}`, [[plan, 80, 20], ["vip", 40, 60]]);
    const notMine = await offer(`Others ${stamp}`, [["vip", 40, 60]]);
    try {
      const mine = (await call("GET", `/api/v1/offers/${forMine}`, { token })).body.data;
      assert.deepEqual([mine.offerPrice, mine.savings, mine.discountPercent, mine.isLocked, mine.canRedeem], [80, 20, 20, false, true]);
      assert.deepEqual(mine.cardPrices.map((c) => [c.cardType, c.offerPrice, c.isYours]).find((c) => c[0] === plan), [plan, 80, true]);
      assert.ok(mine.cardPrices.some((c) => c.cardType === "vip" && c.offerPrice === 40 && !c.isYours));
      const other = (await call("GET", `/api/v1/offers/${notMine}`, { token })).body.data;
      assert.deepEqual([other.isLocked, other.canRedeem, other.offerPrice], [true, false, 40], "locked; shows the best price");
      assert.ok(other.availableOn.every((p) => p.key === "vip") && other.availableOn.length === 1, JSON.stringify(other.availableOn));
      // In lists too (flat items carry the discount)
      const listed = (await call("GET", `/api/v1/partners/${partner}/offers`, { token })).body.data.items;
      assert.equal(listed.find((o) => o.id === forMine).offerPrice, 80);
    } finally {
      await sql(`UPDATE partners SET status = 'inactive' WHERE id = $1`, [partner]);
    }
  });
});

describe("your interests (picked by the member)", { skip: !DATABASE_URL && "set TEST_DATABASE_URL" }, () => {
  test("pick categories that have something (sub-categories, or a main one without them), change the list, kept when taken out", async () => {
    const m = await registerMember({ phone: null });
    const token = m.auth.accessToken;
    const stamp = unique();
    const one = async (text, values) => (await sql(text, values))[0].id;
    const main = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Hobby ${stamp}`]);
    const sub = (name) => one(`INSERT INTO categories (parent_id, name_en, name_ar) VALUES ($1, $2, $2) RETURNING id`, [main, `${name} ${stamp}`]);
    const golf = await sub("Golf");
    const spa = await sub("Spa");
    const yoga = await sub("Yoga");
    const empty = await sub("Empty");
    // A main category without sub-categories: picked itself
    const solo = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Solo ${stamp}`]);
    const nothing = await one(`INSERT INTO categories (name_en, name_ar) VALUES ($1, $1) RETURNING id`, [`Nothing ${stamp}`]);
    // Open branches (of an active partner) in each, except "Empty" and "Nothing"
    const partner = await one(`INSERT INTO partners (name_en, name_ar, category_id) VALUES ($1, $1, $2) RETURNING id`, [`Club ${stamp}`, main]);
    const branchIn = (category) => one(`INSERT INTO partner_branches (partner_id, name_en, name_ar, category_id) VALUES ($1, 'B', 'B', $2) RETURNING id`, [partner, category]);
    await branchIn(golf);
    await branchIn(spa);
    const yogaBranch = await branchIn(yoga);
    await branchIn(solo);
    // One offer for all the club's branches: a category counts only with a branch that has a live offer
    await sql(`INSERT INTO offers (partner_id, title_en, title_ar) VALUES ($1, $2, $2)`, [partner, `Club deal ${stamp}`]);
    try {
      assert.deepEqual((await call("GET", "/api/v1/your-interests", { token })).body.data, { total: 0, items: [] });
      // The choices: only what has something; a main one without sub-categories can be picked itself
      const options = (await call("GET", "/api/v1/your-interests/options", { token })).body.data;
      const group = options.items.find((g) => g.id === main);
      assert.deepEqual([group.isPickable, group.subCategories.map((x) => [x.name, x.isSelected])], [false, [[`Golf ${stamp}`, false], [`Spa ${stamp}`, false], [`Yoga ${stamp}`, false]]]);
      const soloGroup = options.items.find((g) => g.id === solo);
      assert.deepEqual([soloGroup.isPickable, soloGroup.isSelected, soloGroup.subCategories], [true, false, []]);
      assert.ok(!options.items.some((g) => g.id === nothing), "nothing in it: left out");

      // Pick a sub-category and the main one without sub-categories
      const saved = (await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: [golf, solo] } })).body.data;
      assert.deepEqual(saved.items.map((x) => [x.id, x.parentId]), [[golf, main], [solo, null]]);
      assert.deepEqual([saved.items[0].parentName, typeof saved.items[0].selectedAt], [`Hobby ${stamp}`, "string"]);
      assert.deepEqual((await call("GET", "/api/v1/your-interests", { token })).body.data.items.map((x) => x.id), [golf, solo], "read back");
      const marked = (await call("GET", "/api/v1/your-interests/options", { token })).body.data;
      assert.equal(marked.items.find((g) => g.id === solo).isSelected, true);
      assert.deepEqual(marked.items.find((g) => g.id === main).subCategories.map((x) => x.isSelected), [true, false, false]);

      // Change it: Golf out, Spa and Yoga in (Golf kept, marked removed); picked again: back
      const changed = (await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: [spa, yoga, solo] } })).body.data;
      assert.deepEqual(changed.items.map((x) => x.id).sort(), [spa, yoga, solo].sort());
      const [golfRow] = await sql(`SELECT removed_at FROM member_selected_interests WHERE member_id = $1 AND category_id = $2`, [m.auth.member.id, golf]);
      assert.ok(golfRow.removed_at, "kept, marked removed");
      assert.equal((await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: [spa, yoga, solo, golf] } })).body.data.total, 4);

      // Not pickable: a main category with sub-categories, an empty one, one with nothing, a hidden one
      for (const id of [main, empty, nothing]) {
        expectError(await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: [id] } }), 400, "INTEREST_NOT_AVAILABLE");
      }
      // Yoga loses its branch: kept but not sent; then hidden ones aren't sent either
      await sql(`UPDATE partner_branches SET status = 'inactive', inactive_reason = 'manual' WHERE id = $1`, [yogaBranch]);
      assert.ok(!(await call("GET", "/api/v1/your-interests", { token })).body.data.items.some((x) => x.id === yoga), "empty now: not sent");
      await sql(`UPDATE categories SET is_active = false WHERE id = $1`, [spa]);
      const now = (await call("GET", "/api/v1/your-interests", { token })).body.data.items.map((x) => x.id);
      assert.deepEqual(now.sort(), [solo, golf].sort());
      expectError(await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: ["nope"] } }), 400, "VALIDATION_ERROR");
      assert.equal((await call("PUT", "/api/v1/your-interests", { token, body: { categoryIds: [] } })).body.data.total, 0);
      expectError(await call("GET", "/api/v1/your-interests"), 401, "AUTH_REQUIRED");
    } finally {
      await sql(`UPDATE partners SET status = 'inactive', inactive_reason = 'manual' WHERE id = $1`, [partner]);
    }
  });
});
