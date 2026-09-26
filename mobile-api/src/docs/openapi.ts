// OpenAPI 3 description of the Mobile API, served at /api/openapi.json and shown by Swagger UI at
// /api/docs. Keep it in step with the routes in src/app/api/v1 and the modules they call.

const errorExample = (code: string, message: string) => ({ success: false, message, code });

/** A 400 / 401 response listing the error codes the endpoint can return. */
function errors(status: 400 | 401, list: [string, string][]) {
  return {
    description: `${status === 400 ? "Application error" : "Authentication error"}. Branch on \`code\`:\n\n${list
      .map(([code, message]) => `- \`${code}\` — ${message}`)
      .join("\n")}`,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/Error" },
        examples: Object.fromEntries(list.map(([code, message]) => [code, { value: errorExample(code, message) }])),
      },
    },
  };
}

const ok = (description: string, schema: object, example?: object) => ({
  description,
  content: {
    "application/json": {
      schema: { type: "object", required: ["success", "data"], properties: { success: { type: "boolean", example: true }, data: schema } },
      ...(example ? { example: { success: true, data: example } } : {}),
    },
  },
});

const jsonBody = (schema: object, example: object) => ({
  required: true,
  content: { "application/json": { schema, example } },
});

const VALIDATION: [string, string] = ["VALIDATION_ERROR", "A field is missing or invalid; `message` names the field"];
const BAD_JSON: [string, string] = ["INVALID_REQUEST", "The body isn't valid JSON"];
const TOO_MANY: [string, string] = ["TOO_MANY_ATTEMPTS", "Rate limit hit; wait a few minutes"];
const TOKEN_ERRORS: [string, string][] = [
  ["AUTH_REQUIRED", "No `Authorization: Bearer <accessToken>` header"],
  ["TOKEN_EXPIRED", "Access token expired: call /auth/refresh, then retry"],
  ["TOKEN_INVALID", "Access token is invalid: sign in again"],
  ["ACCOUNT_SUSPENDED", "The member was suspended by an admin"],
  ["ACCOUNT_DEACTIVATED", "The membership was closed by an admin"],
];

// Device details recorded with every sign-in (with X-Device-Id, X-Platform, X-App-Version, X-Locale, IP)
const SIGN_IN_DEVICE = {
  deviceName: { type: "string", maxLength: 100, description: "Optional label the member may have set" },
  deviceModel: { type: "string", maxLength: 100, description: "Phone model, e.g. \"Pixel 8\" (device_info_plus)" },
  osVersion: { type: "string", maxLength: 50, description: "Android / iOS version, e.g. \"15\" or \"17.5\"" },
};
const SIGN_IN_DEVICE_EXAMPLE = { deviceModel: "Pixel 8", osVersion: "15" };

const profileExample = {
  id: "5b0f5c1e-8e2a-4c55-9b0e-3f2f6f1d9a10",
  name: "Mona Saeed",
  email: "mona@example.com",
  phone: "+97455123344",
  status: "active",
  statusLabel: "Active",
  source: "mobile_app",
  card: { number: "TE000000018", type: { key: "vip", name: "VIP" } },
  membership: { period: "1_year", startDate: "2026-09-24", endDate: "2027-09-23", daysLeft: 364 },
  mustChangePassword: false,
  hasPassword: true,
  googleLinked: false,
  lastLoginAt: "2026-09-24T10:15:00.000Z",
  createdAt: "2026-09-24T10:14:00.000Z",
};

const tokensExample = {
  tokenType: "Bearer",
  accessToken: "eyJhbGciOiJIUzI1NiJ9.eyJzaWQiOiI…",
  expiresIn: 900,
  refreshToken: "q8Zb0Q3tV1…",
  refreshTokenExpiresAt: "2026-10-24T10:15:00.000Z",
};

const authResultExample = { ...tokensExample, mustChangePassword: false, member: profileExample };

const deviceExample = {
  id: "8c7a2b1e-0f4d-4f7a-9d1e-5b6c7d8e9f00",
  deviceId: "3f1c9a52-7d7e-4c1b-9b1f-2c4f0a8e6d11",
  platform: "android",
  locale: "en",
  appVersion: "2.4.1",
  pushEnabled: true,
  current: true,
  lastSeenAt: "2026-09-24T12:00:00.000Z",
  registeredAt: "2026-09-24T12:00:00.000Z",
};

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "TAM Elite Mobile API",
    version: "1.0.0",
    description: [
      "API for the TAM Elite Flutter app. Every response uses the same envelope (root README §25):",
      "",
      "- Success: `{ \"success\": true, \"data\": … }` with HTTP 200 (201 when something is created).",
      "- Error: `{ \"success\": false, \"message\": \"…\", \"code\": \"ERROR_CODE\" }`. The app should branch on `code`, never on `message`.",
      "  - **POST / PATCH:** HTTP **400**.",
      "  - **GET:** HTTP **200** with `success: false` and empty `data` (`null`, `[]` or an empty page, as documented per endpoint),",
      "    so a screen shows its empty state instead of breaking. Check `success`, not only the status.",
      "  - **401** (any method) only for sign-in / token problems, so the refresh flow below keeps working.",
      "  - Unknown paths answer `ROUTE_NOT_FOUND` the same way. Every error is recorded server-side (api_error_logs) with the",
      "    app version, device and cause.",
      "",
      "**Language:** send `X-Locale: en` or `ar` (or `Accept-Language`). Everything comes back in that language: error",
      "`message`s, card type names, notifications, and display labels (`statusLabel`, `sourceLabel`, `periodLabel`).",
      "",
      "**Passwords:** 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol",
      "(`WEAK_PASSWORD` otherwise) for registration, reset and change.",
      "",
      "**App versions:** call `GET /api/v1/app/version` at start. If the app is older than the minimum version for its",
      "platform, **every** endpoint answers `APP_UPDATE_REQUIRED`: show a \"please update\" screen with `storeUrl`.",
      "The path version (`/api/v1`) is the API contract: v1 never changes in a breaking way; a breaking change ships as",
      "`/api/v2` while v1 keeps serving older apps until they're below the minimum version.",
      "",
      "**Tokens:** sign-in returns a short-lived `accessToken` (send it as `Authorization: Bearer …`) and a long-lived",
      "`refreshToken`. When a request fails with 401 `TOKEN_EXPIRED`, call `/auth/refresh` with the refresh token, store",
      "the new pair, and retry. Every refresh returns a **new** refresh token and the old one stops working; if refresh",
      "fails with 401, send the member to the sign-in screen.",
      "",
      "**Temporary passwords:** members added by an admin sign in with a temporary password and get",
      "`mustChangePassword: true`; the app should show the change-password screen before anything else.",
      "",
      "**Device headers:** the app's HTTP interceptor sends these on every request (all endpoints accept them):",
      "",
      "| Header | Example | |",
      "| --- | --- | --- |",
      "| `X-App-Version` | `2.4.1` | The app's own version (the API contract version is the `/api/v1` in the path) |",
      "| `X-Platform` | `android` / `ios` | |",
      "| `X-Device-Id` | `3f1c…` | Created once per app install and kept |",
      "| `X-Locale` | `en` / `ar` | The app's language: replies use it (before `Accept-Language`), and so will push notifications |",
      "",
      "They identify the device at sign-in, keep its app version, language and last-seen time current on signed-in",
      "requests, and let sign-out stop that device's notifications. `/devices/register` requires `X-Device-Id` and `X-Platform`.",
      "",
      "**Push notifications (FCM):** call `POST /devices/register` with the FCM token after sign-in, when the app",
      "starts signed in, and whenever Firebase gives a new token; not on every request.",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "This server" }],
  tags: [
    { name: "Auth", description: "Registration, sign-in, tokens and passwords" },
    { name: "Profile", description: "The signed-in member" },
    { name: "Devices", description: "Push notification (FCM) registration" },
    { name: "Notifications", description: "The member's in-app inbox (every push is also saved here)" },
    { name: "App", description: "Version check and error reports from the app" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The `accessToken` from sign-in or refresh" },
    },
    parameters: {
      XAppVersion: { name: "X-App-Version", in: "header", required: false, schema: { type: "string", example: "2.4.1" }, description: "The app's version" },
      XPlatform: { name: "X-Platform", in: "header", required: false, schema: { type: "string", enum: ["android", "ios"] }, description: "The phone's platform" },
      XDeviceId: {
        name: "X-Device-Id",
        in: "header",
        required: false,
        schema: { type: "string", maxLength: 200, pattern: "^[A-Za-z0-9._:-]+$", example: "3f1c9a52-7d7e-4c1b-9b1f-2c4f0a8e6d11" },
        description: "Id created once per app install",
      },
      XLocale: {
        name: "X-Locale",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["en", "ar"], default: "en" },
        description: "The app's language. Replies use it (it wins over Accept-Language); the device keeps it for push notifications",
      },
      AcceptLanguage: {
        name: "Accept-Language",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["en", "ar"], default: "en" },
        description: "Language for localized content (card type names)",
      },
    },
    schemas: {
      InboxItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          kind: {
            type: "string",
            enum: ["card_approved", "membership_renewed", "renewal_reminder", "membership_expired", "admin_message"],
          },
          title: { type: "string", description: "In the request's language (X-Locale / Accept-Language)" },
          body: { type: "string" },
          data: {
            type: "object",
            additionalProperties: { type: "string" },
            description: "For the app, e.g. `{ \"screen\": \"membership\" }`; the same keys arrive in the push payload with `notificationId` and `kind`",
          },
          read: { type: "boolean" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Device: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          deviceId: { type: "string", description: "X-Device-Id" },
          platform: { type: "string", enum: ["android", "ios"] },
          locale: { type: "string", enum: ["en", "ar"], nullable: true, description: "The app's language (X-Locale)" },
          appVersion: { type: "string", nullable: true },
          pushEnabled: { type: "boolean", description: "An FCM token is registered for this device" },
          current: { type: "boolean", description: "The device making this request" },
          lastSeenAt: { type: "string", format: "date-time" },
          registeredAt: { type: "string", format: "date-time" },
        },
      },
      Error: {
        type: "object",
        required: ["success", "message", "code"],
        properties: {
          success: { type: "boolean", example: false },
          message: { type: "string", description: "Human-readable; for display or logs only" },
          code: { type: "string", description: "Stable error code for app logic" },
        },
      },
      Tokens: {
        type: "object",
        required: ["tokenType", "accessToken", "expiresIn", "refreshToken", "refreshTokenExpiresAt"],
        properties: {
          tokenType: { type: "string", enum: ["Bearer"] },
          accessToken: { type: "string", description: "Send as `Authorization: Bearer <accessToken>`" },
          expiresIn: { type: "integer", description: "Seconds until the access token expires (default 900 = 15 min)" },
          refreshToken: { type: "string", description: "Store securely (Keychain / Keystore). Single use: each refresh returns a new one." },
          refreshTokenExpiresAt: { type: "string", format: "date-time", description: "After this the member must sign in again (default 30 days)" },
        },
      },
      AuthResult: {
        allOf: [
          { $ref: "#/components/schemas/Tokens" },
          {
            type: "object",
            required: ["mustChangePassword", "member"],
            properties: {
              mustChangePassword: { type: "boolean", description: "True after signing in with a temporary password from an admin" },
              member: { $ref: "#/components/schemas/Profile" },
            },
          },
        ],
      },
      Profile: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string" },
          email: { type: "string", format: "email" },
          phone: { type: "string", nullable: true, example: "+97455123344", description: "Digits and a leading +, no spaces" },
          status: {
            type: "string",
            enum: ["waiting", "active", "suspended", "expired", "deactivated"],
            description: "waiting = registered, no card yet · active = card in use · expired = membership ended without renewal",
          },
          statusLabel: { type: "string", example: "Active", description: "`status` in the request's language (\"نشط\" in Arabic)" },
          source: { type: "string", enum: ["mobile_app", "admin_request"], description: "Signed up in the app, or added by an admin" },
          sourceLabel: { type: "string", example: "Signed up in the app", description: "`source` in the request's language" },
          card: {
            type: "object",
            properties: {
              number: { type: "string", nullable: true, example: "TE000000018", description: "TE + 8 digits + check digit" },
              type: {
                type: "object",
                nullable: true,
                properties: { key: { type: "string", example: "vip" }, name: { type: "string", example: "VIP", description: "In the Accept-Language language" } },
              },
            },
          },
          membership: {
            type: "object",
            nullable: true,
            description: "Null until the member has a membership period",
            properties: {
              period: { type: "string", enum: ["1_month", "3_months", "1_year", "lifetime"] },
              periodLabel: { type: "string", example: "1 year", description: "`period` in the request's language (\"سنة واحدة\")" },
              startDate: { type: "string", format: "date", description: "First valid day (YYYY-MM-DD)" },
              endDate: { type: "string", format: "date", nullable: true, description: "Last valid day; null for lifetime" },
              daysLeft: { type: "integer", nullable: true, description: "0 = last day, negative = ended; null for lifetime" },
            },
          },
          mustChangePassword: { type: "boolean" },
          hasPassword: { type: "boolean", description: "False for Google-only accounts" },
          googleLinked: { type: "boolean" },
          lastLoginAt: { type: "string", format: "date-time", nullable: true },
          createdAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  paths: {
    "/api/v1/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Register a new member",
        description:
          "Creates a member with status `waiting` (no card yet) and signs them in. Email and mobile number must not belong to another member. " +
          "Password: 8–72 characters with at least one letter and one number.",
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["name", "email", "phone", "password"],
            properties: {
              name: { type: "string", minLength: 2, maxLength: 100 },
              email: { type: "string", format: "email" },
              phone: { type: "string", description: "7–15 digits; spaces, dashes, brackets and a leading + are fine" },
              password: { type: "string", minLength: 8, maxLength: 72, format: "password", description: "Upper + lower case letter, number and symbol" },
              ...SIGN_IN_DEVICE,
            },
          },
          { name: "Mona Saeed", email: "mona@example.com", phone: "+974 5512 3344", password: "Secret123!", ...SIGN_IN_DEVICE_EXAMPLE },
        ),
        responses: {
          201: ok("Registered and signed in", { $ref: "#/components/schemas/AuthResult" }, { ...authResultExample, member: { ...profileExample, status: "waiting", card: { number: null, type: null }, membership: null } }),
          400: errors(400, [
            ["EMAIL_ALREADY_EXISTS", "An account with this email already exists"],
            ["PHONE_ALREADY_EXISTS", "An account with this mobile number already exists"],
            ["INVALID_EMAIL", "The email address is invalid"],
            ["WEAK_PASSWORD", "The password needs 8+ characters with upper and lower case letters, a number and a symbol"],
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with email and password",
        description: "If `mustChangePassword` is true (temporary password from an admin), show the change-password screen next.",
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["email", "password"],
            properties: {
              email: { type: "string", format: "email" },
              password: { type: "string", format: "password" },
              ...SIGN_IN_DEVICE,
            },
          },
          { email: "mona@example.com", password: "Secret123!", ...SIGN_IN_DEVICE_EXAMPLE },
        ),
        responses: {
          200: ok("Signed in", { $ref: "#/components/schemas/AuthResult" }, authResultExample),
          400: errors(400, [
            ["INVALID_CREDENTIALS", "Email or password is incorrect (same answer for unknown emails)"],
            ["ACCOUNT_SUSPENDED", "The member was suspended by an admin"],
            ["INVALID_EMAIL", "The email address is invalid"],
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/google": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with Google",
        description:
          "Send the **ID token** from Google Sign-In on the phone (not the access token). The server checks Google's signature and that the token " +
          "was issued for one of its `GOOGLE_CLIENT_IDS`. It signs in the member linked to that Google account; otherwise links the account to the " +
          "member with the same verified email; otherwise creates a new member (`isNewMember: true`, no phone yet).",
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["idToken"],
            properties: { idToken: { type: "string", description: "Google ID token (JWT)" }, ...SIGN_IN_DEVICE },
          },
          { idToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6…", deviceModel: "iPhone 15 Pro", osVersion: "17.5" },
        ),
        responses: {
          200: ok(
            "Signed in",
            {
              allOf: [
                { $ref: "#/components/schemas/AuthResult" },
                { type: "object", properties: { isNewMember: { type: "boolean", description: "A member was just created for this Google account" } } },
              ],
            },
            { ...authResultExample, isNewMember: false, member: { ...profileExample, googleLinked: true } },
          ),
          400: errors(400, [
            ["GOOGLE_TOKEN_INVALID", "The ID token is invalid, expired, or for another app"],
            ["GOOGLE_EMAIL_NOT_VERIFIED", "The Google account's email isn't verified"],
            ["GOOGLE_ACCOUNT_MISMATCH", "This email is already linked to a different Google account"],
            ["GOOGLE_SIGN_IN_DISABLED", "Google sign-in isn't set up on the server (GOOGLE_CLIENT_IDS)"],
            ["ACCOUNT_SUSPENDED", "The member was suspended by an admin"],
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Get new tokens with the refresh token",
        description:
          "Call when a request fails with 401 `TOKEN_EXPIRED`. Returns a new access token **and a new refresh token**; the old refresh token stops " +
          "working. If this fails with 401, the member must sign in again.",
        requestBody: jsonBody({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }, { refreshToken: "q8Zb0Q3tV1…" }),
        responses: {
          200: ok("New tokens", { $ref: "#/components/schemas/Tokens" }, tokensExample),
          400: errors(400, [VALIDATION, BAD_JSON]),
          401: errors(401, [
            ["REFRESH_TOKEN_INVALID", "Unknown or signed-out refresh token"],
            ["REFRESH_TOKEN_EXPIRED", "The session is older than REFRESH_TOKEN_DAYS"],
            ["REFRESH_TOKEN_REUSED", "An old refresh token was used again; the whole sign-in was revoked for safety"],
            ["ACCOUNT_SUSPENDED", "The member was suspended by an admin"],
            ["ACCOUNT_DEACTIVATED", "The membership was closed by an admin"],
          ]),
        },
      },
    },
    "/api/v1/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Sign out this device",
        description: "The refresh token (and every token refreshed from it) stops working. Always succeeds. The app should also delete its stored tokens.",
        requestBody: jsonBody({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }, { refreshToken: "q8Zb0Q3tV1…" }),
        responses: {
          200: ok("Signed out", { type: "object", properties: { loggedOut: { type: "boolean", example: true } } }, { loggedOut: true }),
          400: errors(400, [VALIDATION, BAD_JSON]),
        },
      },
    },
    "/api/v1/auth/forgot-password": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: email a 6-digit code",
        description:
          "Emails a 6-digit code, valid 15 minutes; requesting again replaces the previous code. The response is the same whether or not the email " +
          "is registered, so it can't be used to discover accounts. Next: `/auth/reset-password`.",
        requestBody: jsonBody({ type: "object", required: ["email"], properties: { email: { type: "string", format: "email" } } }, { email: "mona@example.com" }),
        responses: {
          200: ok(
            "Code sent if the account exists",
            { type: "object", properties: { sent: { type: "boolean" }, expiresInMinutes: { type: "integer" } } },
            { sent: true, expiresInMinutes: 15 },
          ),
          400: errors(400, [["INVALID_EMAIL", "The email address is invalid"], VALIDATION, TOO_MANY]),
        },
      },
    },
    "/api/v1/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: set a new password with the code",
        description:
          "Checks the code from the email and sets the new password. All devices are signed out; the app then signs in with the new password. " +
          "A code allows 5 wrong tries.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["email", "code", "newPassword"],
            properties: {
              email: { type: "string", format: "email" },
              code: { type: "string", pattern: "^\\d{6}$" },
              newPassword: { type: "string", minLength: 8, maxLength: 72, format: "password", description: "Upper + lower case letter, number and symbol" },
            },
          },
          { email: "mona@example.com", code: "482913", newPassword: "NewSecret456!" },
        ),
        responses: {
          200: ok("Password changed", { type: "object", properties: { passwordReset: { type: "boolean", example: true } } }, { passwordReset: true }),
          400: errors(400, [
            ["RESET_CODE_INVALID", "Wrong, expired, replaced or over-used code: request a new one"],
            ["INVALID_EMAIL", "The email address is invalid"],
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/change-password": {
      post: {
        tags: ["Auth"],
        summary: "Change password (signed in)",
        description:
          "Also replaces a temporary password from an admin (clears `mustChangePassword`). Other devices are signed out; this one stays signed in.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["currentPassword", "newPassword"],
            properties: {
              currentPassword: { type: "string", format: "password" },
              newPassword: { type: "string", minLength: 8, maxLength: 72, format: "password", description: "Upper + lower case letter, number and symbol" },
            },
          },
          { currentPassword: "Temp1234abcd", newPassword: "NewSecret456!" },
        ),
        responses: {
          200: ok(
            "Password changed",
            { type: "object", properties: { passwordChanged: { type: "boolean" }, mustChangePassword: { type: "boolean" } } },
            { passwordChanged: true, mustChangePassword: false },
          ),
          400: errors(400, [
            ["CURRENT_PASSWORD_INCORRECT", "Current password is incorrect"],
            ["PASSWORD_UNCHANGED", "The new password is the same as the current one"],
            ["NO_PASSWORD_SET", "Google-only account: use forgot password to set one"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/devices/register": {
      post: {
        tags: ["Devices"],
        summary: "Register this device's FCM token",
        description:
          "Saves the FCM token for the signed-in member on this device (from `X-Device-Id` / `X-Platform`, both **required** here; " +
          "`X-App-Version` / `X-Locale` are saved too). The member comes from the access token, never from the body. One record " +
          "per member and device: calling again updates it. An FCM token belongs to one install, so if another member was registered " +
          "with this token or this device, they stop getting notifications here.\n\nCall after sign-in, when the app starts signed in, " +
          "and when Firebase gives a new token. Sign-out (logout, password reset, or a password change on another device) stops " +
          "notifications to that device until it registers again.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["fcmToken"], properties: { fcmToken: { type: "string", description: "From FirebaseMessaging.getToken()" } } },
          { fcmToken: "dGhpcyBpcyBhbiBGQ00gdG9rZW4…" },
        ),
        responses: {
          201: ok("Device registered for the first time", { $ref: "#/components/schemas/Device" }, deviceExample),
          200: ok("Device updated (new token or versions)", { $ref: "#/components/schemas/Device" }, deviceExample),
          400: errors(400, [
            ["INVALID_DEVICE_HEADERS", "X-Device-Id and/or X-Platform (android | ios) is missing or invalid"],
            VALIDATION,
            BAD_JSON,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/app/version": {
      get: {
        tags: ["App"],
        summary: "Is this app version supported?",
        description:
          "Call at app start (no sign-in). Uses `X-Platform` and `X-App-Version`. `updateRequired`: block the app and open `storeUrl`. " +
          "`updateAvailable`: suggest the update. This endpoint answers even for versions below the minimum.",
        responses: {
          200: ok(
            "Version status",
            {
              type: "object",
              properties: {
                platform: { type: "string", enum: ["android", "ios"] },
                version: { type: "string", nullable: true },
                apiVersion: { type: "string", example: "v1", description: "The API contract this server offers the app at /api/v1" },
                minVersion: { type: "string", nullable: true },
                latestVersion: { type: "string", nullable: true },
                updateRequired: { type: "boolean" },
                updateAvailable: { type: "boolean" },
                storeUrl: { type: "string", nullable: true },
              },
            },
            { platform: "android", version: "1.0.0", apiVersion: "v1", minVersion: "1.0.0", latestVersion: "1.2.0", updateRequired: false, updateAvailable: true, storeUrl: "https://play.google.com/store/apps/details?id=…" },
          ),
        },
      },
    },
    "/api/v1/app/errors": {
      post: {
        tags: ["App"],
        summary: "Report an error or crash from the app",
        description:
          "Stored in api_error_logs with the device headers, so app-side problems can be traced like API ones. No sign-in needed; send the " +
          "access token if there is one and the member is attached. Never include passwords or tokens. Rate limited per device.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["message"],
            properties: {
              level: { type: "string", enum: ["crash", "error"], default: "error" },
              code: { type: "string", maxLength: 100, description: "The app's own error code" },
              message: { type: "string", maxLength: 2000 },
              stack: { type: "string", maxLength: 20000 },
              screen: { type: "string", maxLength: 200 },
              deviceModel: { type: "string", maxLength: 100 },
              osVersion: { type: "string", maxLength: 50 },
              context: { type: "object", additionalProperties: true, description: "Up to 30 small string / number / boolean values" },
            },
          },
          { level: "error", code: "PROFILE_PARSE_FAILED", message: "type 'Null' is not a subtype of type 'String'", screen: "ProfileScreen", deviceModel: "Pixel 8", osVersion: "15" },
        ),
        responses: {
          201: ok("Stored", { type: "object", properties: { received: { type: "boolean" } } }, { received: true }),
          400: errors(400, [VALIDATION, BAD_JSON, TOO_MANY]),
        },
      },
    },
    "/api/v1/app/usage": {
      post: {
        tags: ["App"],
        summary: "Report time spent in the app",
        description:
          "One session = the app in the foreground until it goes to the background. Create a `sessionId` when the app comes to the " +
          "foreground, then send the running `durationSeconds` about every minute and once more on `AppLifecycleState.paused`. " +
          "Repeats and out-of-order reports are safe: a session only ever grows, and only the growth is added to the member's total " +
          "(shown in the dashboard's Members list). Failed reports can be retried later with the same values.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["sessionId", "startedAt", "durationSeconds"],
            properties: {
              sessionId: { type: "string", minLength: 8, maxLength: 100 },
              startedAt: { type: "string", format: "date-time", description: "When the app came to the foreground (within the last 7 days)" },
              durationSeconds: { type: "integer", minimum: 0, maximum: 86400 },
            },
          },
          { sessionId: "6f1d8c2e-3b4a-4f5e-9d7c-1a2b3c4d5e6f", startedAt: "2026-09-26T09:15:00.000Z", durationSeconds: 245 },
        ),
        responses: {
          200: ok(
            "Saved",
            {
              type: "object",
              properties: { sessionId: { type: "string" }, durationSeconds: { type: "integer" }, totalSeconds: { type: "integer", description: "The member's total time in the app" } },
            },
            { sessionId: "6f1d8c2e-3b4a-4f5e-9d7c-1a2b3c4d5e6f", durationSeconds: 245, totalSeconds: 5410 },
          ),
          400: errors(400, [VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/devices": {
      get: {
        tags: ["Devices"],
        summary: "List my devices",
        description: "The member's devices that can currently receive notifications, most recently seen first. The FCM token is never returned.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("Devices", { type: "array", items: { $ref: "#/components/schemas/Device" } }, [deviceExample]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications": {
      get: {
        tags: ["Notifications"],
        summary: "The member's inbox",
        description:
          "Newest first, in the request's language. Every push notification is also saved here, so the app can show it later even if " +
          "the push was missed. `unreadCount` is for the badge.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 20 } },
          { name: "unreadOnly", in: "query", schema: { type: "boolean", default: false } },
        ],
        responses: {
          200: ok(
            "Inbox page",
            {
              type: "object",
              properties: {
                items: { type: "array", items: { $ref: "#/components/schemas/InboxItem" } },
                total: { type: "integer" },
                unreadCount: { type: "integer" },
                page: { type: "integer" },
                pageSize: { type: "integer" },
              },
            },
            { items: [{
  id: "0f3c2a1b-7e6d-4c5b-8a9f-1e2d3c4b5a60",
  kind: "card_approved",
  title: "Your Premium card is ready",
  body: "Your TAM Elite membership is active (card TE000000976), valid until 23 December 2026.",
  data: { screen: "membership" },
  read: false,
  createdAt: "2026-09-24T12:00:00.000Z",
}], total: 1, unreadCount: 1, page: 1, pageSize: 20 },
          ),
          400: errors(400, [VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications/{id}/read": {
      post: {
        tags: ["Notifications"],
        summary: "Mark one notification read",
        description: "For example when the member opens it, or taps the push (its `data.notificationId`).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("The notification, now read", { $ref: "#/components/schemas/InboxItem" }, { ...{
  id: "0f3c2a1b-7e6d-4c5b-8a9f-1e2d3c4b5a60",
  kind: "card_approved",
  title: "Your Premium card is ready",
  body: "Your TAM Elite membership is active (card TE000000976), valid until 23 December 2026.",
  data: { screen: "membership" },
  read: false,
  createdAt: "2026-09-24T12:00:00.000Z",
}, read: true }),
          400: errors(400, [["NOTIFICATION_NOT_FOUND", "No such notification for this member"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications/read-all": {
      post: {
        tags: ["Notifications"],
        summary: "Mark all notifications read",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("How many were marked", { type: "object", properties: { markedRead: { type: "integer" } } }, { markedRead: 3 }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile": {
      patch: {
        tags: ["Profile"],
        summary: "Update name and / or mobile number",
        description:
          "Members who signed in with Google have no mobile number yet: ask for it after `isNewMember: true` and send it here. " +
          "The email can't be changed here (it's the sign-in). The mobile number must not belong to another member.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            properties: {
              name: { type: "string", minLength: 2, maxLength: 100 },
              phone: { type: "string", description: "7–15 digits; spaces, dashes, brackets and a leading + are fine" },
            },
          },
          { name: "Mona Saeed", phone: "+974 5512 3344" },
        ),
        responses: {
          200: ok("The updated profile", { $ref: "#/components/schemas/Profile" }, profileExample),
          400: errors(400, [["PHONE_ALREADY_EXISTS", "Another member has this mobile number"], VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      get: {
        tags: ["Profile"],
        summary: "Get the signed-in member's profile",
        description: "Card number and type, membership period and dates, and account flags.",
        security: [{ bearerAuth: [] }],
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        responses: {
          200: ok("The member", { $ref: "#/components/schemas/Profile" }, profileExample),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
  },
};

// Every endpoint accepts the device headers (the app's interceptor sends them on all requests), and
// every endpoint except the app ones can answer APP_UPDATE_REQUIRED.
const DEVICE_HEADERS = ["XAppVersion", "XPlatform", "XDeviceId", "XLocale"].map((name) => ({ $ref: `#/components/parameters/${name}` }));
const UPDATE_REQUIRED: [string, string] = ["APP_UPDATE_REQUIRED", "This app version is below the minimum: show the update screen"];

type Response = { description: string; content?: { "application/json": { examples?: Record<string, { value: { code: string; message: string } }> } } };
type Operation = { parameters?: object[]; responses: Record<string, Response> };

/** The [code, message] pairs an errors() response lists. */
const codesOf = (response?: Response): [string, string][] =>
  Object.values(response?.content?.["application/json"].examples ?? {}).map(({ value }) => [value.code, value.message]);

for (const [path, operations] of Object.entries(openApiSpec.paths)) {
  for (const [method, operation] of Object.entries(operations) as [string, Operation][]) {
    operation.parameters = [...(operation.parameters ?? []), ...DEVICE_HEADERS];
    const codes = [...codesOf(operation.responses[400]), ...(path.startsWith("/api/v1/app/") ? [] : [UPDATE_REQUIRED])];
    if (!codes.length) continue;
    if (method === "get") {
      // GET failures come back as HTTP 200 with success: false (documented on the 200 response)
      delete operation.responses[400];
      operation.responses[200].description +=
        `\n\n**On failure:** HTTP 200 with \`{ "success": false, "data": <empty>, "message", "code" }\`. Codes:\n\n` +
        codes.map(([code, message]) => `- \`${code}\` — ${message}`).join("\n");
    } else {
      operation.responses[400] = errors(400, codes);
    }
  }
}
