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

const FEEDBACK_ATTACHMENT = {
  type: "object",
  properties: {
    attachmentId: { type: "string", format: "uuid" },
    url: { type: "string", description: "Full size, signed (1 hour)" },
    previewUrl: { type: "string", description: "Small, signed (1 hour)" },
    width: { type: "integer" },
    height: { type: "integer" },
  },
};
const FEEDBACK_TICKET = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    ticket: { type: "string", example: "FB-1048", description: "The reference to quote" },
    subject: { type: "string" },
    category: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } },
    status: { type: "string", enum: ["new", "in_progress", "waiting_member", "resolved", "closed"] },
    statusName: { type: "string", example: "Waiting for your reply", description: "The status in the member's language" },
    unread: { type: "boolean", description: "A reply from the team not opened yet" },
    lastMessage: { type: "string", nullable: true },
    lastMessageAt: { type: "string", format: "date-time" },
    createdAt: { type: "string", format: "date-time" },
    canReply: { type: "boolean", description: "false when closed: send a new ticket" },
  },
};
const FEEDBACK_TICKET_DETAIL = {
  allOf: [
    FEEDBACK_TICKET,
    {
      type: "object",
      properties: {
        messages: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", format: "uuid" },
              sender: { type: "string", enum: ["member", "team", "system"] },
              body: { type: "string" },
              at: { type: "string", format: "date-time" },
              attachments: {
                type: "array",
                items: { type: "object", properties: { id: { type: "string" }, url: { type: "string" }, previewUrl: { type: "string" }, width: { type: "integer" }, height: { type: "integer" } } },
              },
            },
          },
        },
      },
    },
  ],
};
const FEEDBACK_EXAMPLE = {
  id: "e9b92b42-bc59-43cc-bb97-3f64ee38dab0",
  ticket: "FB-1048",
  subject: "Unable to complete payment",
  category: { key: "payment", name: "Payment" },
  status: "waiting_member",
  statusName: "Waiting for your reply",
  unread: false,
  lastMessage: "Your bank declined the payment; please try another card.",
  lastMessageAt: "2026-10-14T10:40:00.000Z",
  createdAt: "2026-10-14T10:24:00.000Z",
  canReply: true,
  messages: [
    { id: "1b…", sender: "member", body: "Payment fails every time I try to renew my card.", at: "2026-10-14T10:24:00.000Z", attachments: [] },
    { id: "2c…", sender: "team", body: "Your bank declined the payment; please try another card.", at: "2026-10-14T10:40:00.000Z", attachments: [] },
  ],
};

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
// Only active members can sign in or stay signed in; each other status has its own code
const NOT_ACTIVE: [string, string][] = [
  ["ACCOUNT_SUSPENDED", "Suspended by an admin"],
  ["ACCOUNT_EXPIRED", "The membership ended without renewal"],
  ["ACCOUNT_DEACTIVATED", "Deactivated by an admin"],
  ["ACCOUNT_DELETED", "The member deleted this account"],
  ["ACCOUNT_NOT_ACTIVE", "Not active yet (older sign-ups without a card)"],
];

const TOKEN_ERRORS: [string, string][] = [
  ["AUTH_REQUIRED", "No `Authorization: Bearer <accessToken>` header"],
  ["TOKEN_EXPIRED", "Access token expired: call /auth/refresh, then retry"],
  ["TOKEN_INVALID", "Access token is invalid: sign in again"],
  ...NOT_ACTIVE,
];

// The card chosen (GET /subscription-plans); free cards have no period, paid ones need one
const CARD_CHOICE = {
  cardType: { type: "string", example: "premium", description: "`key` from GET /api/v1/subscription-plans" },
  membershipPeriod: { type: "string", example: "1_year", description: "One of the plan's `prices[].periodKey` (GET /subscription-plans). Required for paid cards; not sent for free cards (they have no period)" },
};
const CARD_ERRORS: [string, string][] = [
  ["CARD_TYPE_NOT_FOUND", "No active card type with this key"],
  ["MEMBERSHIP_PERIOD_REQUIRED", "A paid card needs membershipPeriod"],
  ["MEMBERSHIP_PERIOD_NOT_OFFERED", "The card type isn't offered for that period"],
];

// Recorded with every sign-in (with X-Device-Id, X-Platform, X-App-Version, the language and IP)
const SIGN_IN_DEVICE = {
  deviceName: { type: "string", maxLength: 100, description: "Optional label the member may have set" },
};

// Members are identified by an email OR a mobile number: exactly one of the two
// Optional on the endpoints that send a code: the Android SMS Retriever hash
const APP_SIGNATURE = {
  appSignature: {
    type: "string",
    pattern: "^[A-Za-z0-9+/]{11}$",
    example: "FA+9qCX9VSu",
    description:
      "Optional. The Android app's SMS Retriever hash (11 characters). When sent and the code goes by SMS, it's added as the last " +
      "line of the message, so Android hands the code to the app automatically. Ignored for email.",
  },
};
const CONTACT = {
  email: { type: "string", format: "email", description: "Either this…" },
  phone: { type: "string", description: "…or this: 7–15 digits; spaces, dashes, brackets and a leading + are fine" },
};
// Forgot / reset password: the email or mobile number must belong to an active member
// Before the member proves the account is theirs, nothing about it is told: an unknown email / number
// and an account that can't sign in (suspended, deactivated...) get the same answer
const NOT_REGISTERED: [string, string][] = [
  ["INVALID_CREDENTIALS", "Unknown or badly written email / mobile number, or an account that can't sign in (no reason given)"],
];

const CONTACT_ERRORS: [string, string][] = [
  ["EMAIL_OR_PHONE_REQUIRED", "Send exactly one of `email` or `phone`"],
  ["INVALID_CREDENTIALS", "Badly written email / mobile number: \"Invalid credentials. Please check your details and try again.\""],
];
const CODE_SENT_ERRORS: [string, string][] = [
  ["OTP_DELIVERY_UNAVAILABLE", "Codes can't be sent on this channel right now (e.g. SMS not set up): offer email"],
  ["OTP_DELIVERY_FAILED", "The email / SMS couldn't be sent: try again"],
];
const CODE_SENT = {
  type: "object",
  properties: {
    otpSent: { type: "boolean" },
    channel: { type: "string", enum: ["email", "sms"] },
    destination: { type: "string", description: "Masked, for \"code sent to …\"" },
    expiresInSeconds: { type: "integer", example: 60, description: "Every code is valid for 1 minute" },
    resendAfterSeconds: { type: "integer", example: 60, description: "Show \"resend\" after this" },
  },
};
const codeSentExample = { otpSent: true, channel: "sms", destination: "+974*****344", expiresInSeconds: 60, resendAfterSeconds: 60 };
const OTP_CODE = { type: "string", pattern: "^\\d{6}$", description: "The 6-digit code" };

// The physical card's design (dashboard "Card Design"), in GET / PUT / DELETE /profile/card-design
const TEXT_STYLE = {
  x: { type: "number", description: "Left edge, in card pixels (0-816)" },
  y: { type: "number", description: "Top of the text, in card pixels (0-514)" },
  fontSize: { type: "number" },
  letterSpacing: { type: "number", description: "Optional; 0 when missing" },
  fontWeight: { type: "integer", example: 600 },
  color: { type: "string", example: "#F7ECDE" },
};
const CARD_TEMPLATE = {
  type: "object",
  nullable: true,
  description:
    "How to draw the card, or null when the card type has no physical card (Free). Each side, in this order: 1) the background: " +
    "`frontUrl` / `backUrl`; the member's own photo on that side replaces it, unless the side has a `photoWindow` - then the " +
    "artwork stays and the photo (its crop) covers that window, centred, with its rounded corners; 2) the overlay `frontOverlayUrl` / `backOverlayUrl` when set " +
    "(a transparent picture with the card's fixed details: logo, labels, the back's texts), stretched over the whole card; " +
    "3) `holderName`, `cardNumberDisplay` (or `cardNumber` grouped by `groupBy`) and `validThru` (left out when null) on the " +
    "front and `qr` on the back, at the layout's positions on an 816 x 514 card, scaled to the card's size on screen. Clip the card to rounded corners of `cornerRadius` (scaled the same way). " +
    "`version` changes whenever the layout, the artwork or an overlay changes.",
  properties: {
    cardType: { type: "string", example: "vip" },
    version: { type: "integer", example: 1 },
    cornerRadius: { type: "number", example: 34.27, description: "The card's rounded corners, in card pixels (816 wide), scaled like the layout: 4.2% of the card's width" },
    frontUrl: { type: "string", nullable: true, description: "The default front artwork (null until uploaded in the dashboard)" },
    backUrl: { type: "string", nullable: true, description: "The default back artwork (null until uploaded in the dashboard)" },
    frontOverlayUrl: { type: "string", nullable: true, description: "Transparent picture of the front's fixed details, drawn over the background (artwork or own photo); null: none" },
    backOverlayUrl: { type: "string", nullable: true, description: "Transparent picture of the back's fixed details, drawn over the background; null: none" },
    layout: {
      type: "object",
      properties: {
        canvas: { type: "object", properties: { width: { type: "integer", example: 816 }, height: { type: "integer", example: 514 } } },
        front: {
          type: "object",
          properties: {
            holderName: {
              type: "object",
              properties: { ...TEXT_STYLE, maxWidth: { type: "number", description: "Shrink or cut the name to fit" }, uppercase: { type: "boolean" } },
            },
            cardNumber: { type: "object", properties: { ...TEXT_STYLE, groupBy: { type: "integer", example: 4, description: "Digits per group; 0 = no spaces" } } },
            expiry: { type: "object", properties: { ...TEXT_STYLE, format: { type: "string", example: "MM/YY" } } },
            photoWindow: {
              type: "object",
              nullable: true,
              description: "Where the member's own photo goes on this side (the artwork stays around it); null / missing: the photo fills the side",
              properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" }, cornerRadius: { type: "number" } },
            },
          },
        },
        back: {
          type: "object",
          properties: {
            qr: {
              type: "object",
              properties: {
                x: { type: "number" },
                y: { type: "number" },
                size: { type: "number", description: "Width and height of the white box, padding included" },
                background: { type: "string", example: "#FFFFFF" },
                cornerRadius: { type: "number" },
                padding: { type: "number" },
              },
            },
            photoWindow: {
              type: "object",
              nullable: true,
              description: "Where the member's own photo goes on this side (the artwork stays around it); null / missing: the photo fills the side",
              properties: { x: { type: "number" }, y: { type: "number" }, width: { type: "number" }, height: { type: "number" }, cornerRadius: { type: "number" } },
            },
          },
        },
      },
    },
  },
  example: {
    cardType: "vip",
    version: 1,
    cornerRadius: 34.27,
    frontUrl: "https://api.tamelite.com/media/card-types/2026/10/front-large.webp",
    backUrl: "https://api.tamelite.com/media/card-types/2026/10/back-large.webp",
    layout: {
      canvas: { width: 816, height: 514 },
      front: {
        holderName: { x: 60, y: 263, fontSize: 29.4, letterSpacing: 3.3, fontWeight: 600, color: "#F7ECDE", maxWidth: 560, uppercase: true },
        cardNumber: { x: 60, y: 320, fontSize: 40.8, letterSpacing: 4.9, fontWeight: 600, color: "#F7ECDE", groupBy: 4 },
        expiry: { x: 60, y: 424, fontSize: 26.1, fontWeight: 600, color: "#F7ECDE", format: "MM/YY" },
      },
      back: { qr: { x: 68, y: 155, size: 144, background: "#FFFFFF", cornerRadius: 10, padding: 12 } },
    },
  },
};

const profileExample = {
  id: "5b0f5c1e-8e2a-4c55-9b0e-3f2f6f1d9a10",
  name: "Mona Saeed",
  email: "mona@example.com",
  phone: "+97455123344",
  emailVerified: true,
  phoneVerified: false,
  status: "active",
  statusLabel: "Active",
  source: "mobile_app",
  card: { number: "901000000017", numberDisplay: "9010 0000 0017", type: { key: "vip", name: "VIP" } },
  membership: { period: "1_year", startDate: "2026-09-24", endDate: "2027-09-23", daysLeft: 364 },
  mustChangePassword: false,
  hasPassword: true,
  googleLinked: false,
  appleLinked: false,
  twoFactorEnabled: false,
  lastLoginAt: "2026-09-24T10:15:00.000Z",
  createdAt: "2026-09-24T10:14:00.000Z",
};

const tokensExample = {
  tokenType: "Bearer",
  accessToken: "eyJhbGciOiJIUzI1NiJ9.eyJzaWQiOiI…",
  expiresIn: 900,
  refreshToken: "q8Zb0Q3tV1…",
  refreshTokenExpiresAt: "2026-10-24T10:15:00.000Z",
  refreshTokenExpiresIn: 604800,
  serverTime: "2026-10-17T10:15:00.000Z",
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

const CATEGORY_EXAMPLE = {
  id: "3f2c1a9e-7b1d-4c2e-9a4b-1c2d3e4f5a6b",
  parentId: null as string | null,
  name: "Dining",
  description: "Restaurants, cafes and more",
  icon: "🍽️",
  isLocked: false,
  availableOn: [
    { key: "free", name: "Free" },
    { key: "premium", name: "Premium" },
    { key: "vip", name: "VIP" },
  ],
  opens: 20,
  offerCount: 5,
  hasSubCategories: true,
  subCategoryCount: 3,
  iconKey: "dining" as string | null,
  iconSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">…</svg>' as string | null,
  image: {
    small: "https://api.tamelite.com/media/categories/2026/09/3f2c1a9e-small.webp",
    medium: "https://api.tamelite.com/media/categories/2026/09/3f2c1a9e-medium.webp",
    large: "https://api.tamelite.com/media/categories/2026/09/3f2c1a9e-large.webp",
    width: 1600,
    height: 900,
  } as Record<string, unknown> | null,
};

const PICTURE_EXAMPLE = {
  small: "https://api.tamelite.com/media/offers/2026/09/8951dd86-small.webp",
  medium: "https://api.tamelite.com/media/offers/2026/09/8951dd86-medium.webp",
  large: "https://api.tamelite.com/media/offers/2026/09/8951dd86-large.webp",
  width: 1600,
  height: 1067,
};

const OFFER_EXAMPLE = {
  id: "8951dd86-9832-4997-bcba-c7223fe23e74",
  title: "Buy 1 All-You-Can-Eat Sushi, Get 1 Free",
  partner: { id: "49890625-9be9-490d-a8e3-7e16137ee908", name: "Sushiminto", location: "Porto Arabia", logo: null },
  branch: {
    id: "b1f2c3d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    name: "Porto Arabia",
    address: "Tower 12, La Croisette, The Pearl",
    latitude: 25.370512,
    longitude: 51.5512,
    phone: "+974 4444 0000",
    email: "hello@sushiminto.qa" as string | null,
    distanceKm: 1.2 as number | null,
    directionsUrl: "https://www.google.com/maps/search/?api=1&query=25.370512,51.5512" as string | null,
    category: { id: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f", name: "Restaurants", icon: "🍽️", iconSvg: null as string | null },
  },
  branchCount: 2,
  category: { id: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f", name: "Restaurants", icon: "🍽️", iconSvg: null as string | null },
  originalPrice: 199,
  offerPrice: 60,
  savings: 139,
  currency: "QAR",
  validTo: "2026-12-31",
  image: PICTURE_EXAMPLE,
  isLiked: true,
  isLocked: false,
  availableOn: [
    { key: "free", name: "Free" },
    { key: "premium", name: "Premium" },
  ],
};

const PARTNER_EXAMPLE = {
  id: "49890625-9be9-490d-a8e3-7e16137ee908",
  name: "Sushiminto",
  logo: null,
  image: null,
  category: { id: "3f2c1a9e-7b1d-4c2e-9a4b-1c2d3e4f5a6b", name: "Food & Beverages", icon: "", iconSvg: "<svg …>" },
  isLocked: false,
  availableOn: [
    { key: "free", name: "Free" },
    { key: "premium", name: "Premium" },
  ],
  phone: "+974 4444 0000",
  email: "hello@sushiminto.qa",
  offerCount: 2,
  branchCount: 2,
  branch: OFFER_EXAMPLE.branch as unknown,
};

const NEAR_PARAMS = [
  { name: "lat", in: "query", required: false, schema: { type: "number", example: 25.2867 }, description: "The member's location (with `lng`), only if they allowed it: nearest branch first, with `distanceKm`. Never stored." },
  { name: "lng", in: "query", required: false, schema: { type: "number", example: 51.5333 } },
];

const LIST_PARAMS = [
  {
    name: "sort",
    in: "query",
    required: false,
    schema: { type: "string", enum: ["default", "asc", "desc", "nearby", "popular"], default: "default" },
    description:
      "`default` (\"Recommended\"): distance, popularity and the best deals blended: with `lat` / `lng` 40% closeness, 30% popularity, " +
      "30% deals; without them 50% popularity, 50% deals (deal = the discount; for a place, its best offer and a little for having several). " +
      "`asc` / `desc`: by name, A-Z / Z-A in the member's " +
      "language. `nearby`: nearest first (needs `lat` / `lng`, else `VALIDATION_ERROR`). `popular`: most opened and searched by all members in the last 90 days.",
  },
  { name: "new", in: "query", required: false, schema: { type: "boolean" }, description: "`true`: only what was added in the last 30 days (`isNew`)" },
  {
    name: "openNow",
    in: "query",
    required: false,
    schema: { type: "boolean" },
    description: "`true`: only places open right now by their opening hours (Qatar time; `isOpenNow`). Places without opening hours are left out.",
  },
];

// Branch lists: the same, without "new"
const BRANCH_LIST_PARAMS = LIST_PARAMS.filter((p) => p.name !== "new");

// Partner and branch lists also answer the menus to show
const OPTION_LISTS_SCHEMA = {
  sortOptions: {
    type: "array",
    description: "The sort menu, in the member's language: send `key` as `?sort=`. `needsLocation`: send lat / lng with it",
    items: {
      type: "object",
      properties: { key: { type: "string" }, label: { type: "string" }, selected: { type: "boolean" }, needsLocation: { type: "boolean" } },
    },
  },
  filterOptions: {
    type: "array",
    description: "The filters, in the member's language: send `?<key>=true` (partners: new, openNow; branches: openNow)",
    items: { type: "object", properties: { key: { type: "string" }, label: { type: "string" }, selected: { type: "boolean" } } },
  },
};
const SORT_OPTIONS_EXAMPLE = [
  { key: "default", label: "Recommended", selected: true, needsLocation: false },
  { key: "nearby", label: "Nearby", selected: false, needsLocation: true },
  { key: "popular", label: "Popular", selected: false, needsLocation: false },
  { key: "asc", label: "Name (A–Z)", selected: false, needsLocation: false },
  { key: "desc", label: "Name (Z–A)", selected: false, needsLocation: false },
];

const CATEGORY_SORT_PARAM = {
  name: "sort",
  in: "query",
  required: false,
  schema: { type: "string", enum: ["default", "asc", "desc", "popular"], default: "default" },
  description: "`default`: this member's most used first. `asc` / `desc`: by name. `popular`: most opened by all members (with everything under each).",
};

const BRANCH_PARAM = {
  name: "branchId",
  in: "query",
  required: false,
  schema: { type: "string", format: "uuid" },
  description: "The branch the member chose (e.g. the one on the card they tapped): it becomes `branch` and comes first",
};

// The branch place page's parts (GET /branches/{id} and GET /branches/{id}/offers)
const PLACE_PARTS_SCHEMA = {
  title: { type: "string", example: "&deli - Al Jazi Gardens", description: "Partner - branch" },
  image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The header picture (the partner's cover)" },
  logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The branch's own logo, else the partner's" },
  address: { type: "string" },
  call: {
    type: "object",
    description: "The Call button",
    properties: {
      phone: { type: "string", nullable: true, description: "The number to dial (main)" },
      phones: { type: "array", items: { type: "string" } },
      email: { type: "string", nullable: true },
    },
  },
  menu: { allOf: [{ $ref: "#/components/schemas/MenuFile" }], nullable: true, description: "The Menu button: the partner's menu file; null = no menu" },
  info: {
    type: "object",
    description: "The Info button",
    properties: {
      address: { type: "string" },
      latitude: { type: "number", nullable: true },
      longitude: { type: "number", nullable: true },
      directionsUrl: { type: "string", nullable: true },
      distanceKm: { type: "number", nullable: true },
      phone: { type: "string", nullable: true },
      phones: { type: "array", items: { type: "string" } },
      email: { type: "string", nullable: true },
      openingHours: { type: "array", nullable: true, items: { type: "object" }, description: "Monday to Sunday: { day, name, isToday, closed, slots }" },
      isOpenNow: { type: "boolean", nullable: true },
    },
  },
  description: { type: "string", description: "About the place; \"\" when not written" },
};
const WEEK_EXAMPLE = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((name, i) => ({
  day: i + 1,
  name,
  isToday: i === 2,
  closed: false,
  slots: [{ opens: "08:00", closes: i >= 3 && i <= 4 ? "00:00" : "23:00" }],
}));
const PLACE_PARTS_EXAMPLE = {
  title: "&deli - Al Jazi Gardens",
  image: PICTURE_EXAMPLE,
  logo: PICTURE_EXAMPLE,
  address: "Al Anood Club House, Al Jazi Gardens, Doha, Qatar",
  call: { phone: "+974 4444 1234", phones: ["+974 4444 1234", "+974 5555 9876"], email: "aljazi@anddeli.qa" },
  menu: { type: "pdf", url: "https://media.tamelite.com/partners/2026/10/0b1c2d3e.pdf" },
  info: {
    address: "Al Anood Club House, Al Jazi Gardens, Doha, Qatar",
    latitude: 25.2791,
    longitude: 51.4468,
    directionsUrl: "https://www.google.com/maps/search/?api=1&query=25.2791,51.4468",
    distanceKm: 2.4,
    phone: "+974 4444 1234",
    phones: ["+974 4444 1234", "+974 5555 9876"],
    email: "aljazi@anddeli.qa",
    openingHours: WEEK_EXAMPLE,
    isOpenNow: true,
  },
  description: "Fresh, seasonal dishes and bakery favourites in a relaxed setting.",
};

// Short, flat items (lib/flat): search, near you, recently viewed
const FLAT_BRANCH = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    title: { type: "string", example: "&deli - Al Jazi Gardens" },
    name: { type: "string", example: "Al Jazi Gardens" },
    partnerId: { type: "string", format: "uuid" },
    partnerName: { type: "string", example: "&deli" },
    logo: { type: "string", nullable: true, description: "Logo URL (the branch's, else the partner's)" },
    address: { type: "string", example: "Al Anood Club House, Al Jazi Gardens, Doha" },
    category: { type: "string", nullable: true, example: "Cafés & Bakeries" },
    locationId: { type: "string", format: "uuid", nullable: true, description: "Its popular location (mall, area...), or null" },
    locationName: { type: "string", nullable: true, example: "Place Vendome" },
    distanceKm: { type: "number", nullable: true, example: 1.4 },
    isOpenNow: { type: "boolean", nullable: true },
    offerCount: { type: "integer", example: 3 },
    isLocked: { type: "boolean" },
    isLiked: { type: "boolean" },
  },
};
const FLAT_OFFER = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    title: { type: "string", example: "4 Large Pizzas" },
    partnerId: { type: "string", format: "uuid" },
    partnerName: { type: "string", example: "Spar" },
    branchId: { type: "string", format: "uuid", nullable: true },
    branchName: { type: "string", nullable: true, example: "Tawar Mall" },
    logo: { type: "string", nullable: true },
    image: { type: "string", nullable: true },
    originalPrice: { type: "number", nullable: true, example: 79 },
    offerPrice: { type: "number", nullable: true, example: 49, description: "The price for the member's card type" },
    savings: { type: "number", nullable: true, example: 30 },
    discountPercent: { type: "number", nullable: true, example: 37.97, description: "The discount for the member's card, in %" },
    currency: { type: "string", example: "QAR" },
    distanceKm: { type: "number", nullable: true },
    isLiked: { type: "boolean" },
    isLocked: { type: "boolean" },
    isRedeemed: { type: "boolean", description: "Redeemed by the member in the last month" },
    availableAgainAt: { type: "string", format: "date-time", nullable: true },
  },
};
const REDEMPTION = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    reference: { type: "string", example: "13C1334A", description: "Short reference to show the partner's staff / support" },
    status: { type: "string", enum: ["redeemed", "void"], description: "void: cancelled by TAM Elite (the offer can be used again)" },
    offerId: { type: "string", format: "uuid" },
    offerTitle: { type: "string" },
    partnerId: { type: "string", format: "uuid" },
    partnerName: { type: "string" },
    branchId: { type: "string", format: "uuid", nullable: true },
    branchName: { type: "string", nullable: true },
    savings: { type: "number", nullable: true, example: 20 },
    currency: { type: "string", example: "QAR" },
    redeemedAt: { type: "string", format: "date-time" },
    availableAgainAt: { type: "string", format: "date-time", nullable: true, description: "One month after redeeming (null when voided)" },
  },
};
const PARTNER_USER_ME = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string" },
    email: { type: "string" },
    partnerId: { type: "string", format: "uuid" },
    partnerName: { type: "string" },
    partnerLogo: { type: "string", nullable: true },
    partnerActive: { type: "boolean" },
    branchId: { type: "string", format: "uuid", nullable: true, description: "null: any of the partner's branches" },
    branchName: { type: "string", nullable: true },
  },
};
const PARTNER_APP_OFFER = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    title: { type: "string" },
    image: { type: "string", nullable: true },
    originalPrice: { type: "number", nullable: true },
    offerPrice: { type: "number", nullable: true },
    savings: { type: "number", nullable: true },
    currency: { type: "string" },
    canRedeem: { type: "boolean" },
    isLocked: { type: "boolean", description: "Not in the member's card type" },
    isRedeemed: { type: "boolean", description: "Used already; see availableAgainAt" },
    availableAgainAt: { type: "string", format: "date-time", nullable: true },
  },
};
const PARTNER_APP_REDEMPTION = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    reference: { type: "string", example: "6A03B5D9" },
    status: { type: "string", enum: ["redeemed", "void"] },
    source: { type: "string", enum: ["app_qr", "card_qr", "code"] },
    memberName: { type: "string" },
    cardNumber: { type: "string", nullable: true },
    offerId: { type: "string", format: "uuid" },
    offerTitle: { type: "string" },
    branchId: { type: "string", format: "uuid", nullable: true },
    branchName: { type: "string", nullable: true },
    scannedBy: { type: "string", nullable: true },
    savings: { type: "number", nullable: true },
    currency: { type: "string" },
    redeemedAt: { type: "string", format: "date-time" },
    availableAgainAt: { type: "string", format: "date-time", nullable: true },
  },
};
const FLAT_PARTNER = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string", example: "Spar" },
    logo: { type: "string", nullable: true },
    category: { type: "string", nullable: true, example: "Food & Beverages" },
    offerCount: { type: "integer" },
    branchCount: { type: "integer" },
    distanceKm: { type: "number", nullable: true, description: "Its nearest branch" },
    isLocked: { type: "boolean" },
    isLiked: { type: "boolean" },
  },
};
const FLAT_CATEGORY = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string", example: "Pizza" },
    parentName: { type: "string", nullable: true, example: "Food & Beverages" },
    image: { type: "string", nullable: true },
    icon: { type: "string", example: "🍕" },
    iconSvg: { type: "string", nullable: true },
    offerCount: { type: "integer" },
    isLocked: { type: "boolean" },
  },
};
const FLAT_BRANCH_EXAMPLE = {
  id: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
  title: "&deli - Al Jazi Gardens",
  name: "Al Jazi Gardens",
  partnerId: "49890625-9be9-490d-a8e3-7e16137ee908",
  partnerName: "&deli",
  logo: "https://media.tamelite.com/partners/2026/10/anddeli-small.webp",
  address: "Al Anood Club House, Al Jazi Gardens, Doha",
  category: "Cafés & Bakeries",
  locationId: null,
  locationName: null,
  distanceKm: 1.4,
  isOpenNow: true,
  offerCount: 3,
  isLocked: false,
  isLiked: true,
};
const FLAT_OFFER_EXAMPLE = {
  id: "7f0e2b3a-1c4d-4e5f-8a9b-0c1d2e3f4a5b",
  title: "4 Large Pizzas",
  partnerId: "49890625-9be9-490d-a8e3-7e16137ee908",
  partnerName: "Spar",
  branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
  branchName: "Tawar Mall",
  logo: "https://media.tamelite.com/partners/2026/10/spar-small.webp",
  image: "https://media.tamelite.com/offers/2026/10/pizzas-medium.webp",
  originalPrice: 79,
  offerPrice: 49,
  savings: 30,
  currency: "QAR",
  distanceKm: 2.1,
  isLiked: false,
  isLocked: false,
};
const listOf = (item: object) => ({ type: "object", properties: { total: { type: "integer" }, items: { type: "array", items: item } } });
const NEAR_PAGE_PROPS = {
  total: { type: "integer" },
  page: { type: "integer" },
  pageSize: { type: "integer" },
  hasMore: { type: "boolean" },
  radiusKm: { type: "number", example: 15 },
};
const RADIUS_PARAM = { name: "radiusKm", in: "query", required: false, schema: { type: "number", minimum: 0.5, maximum: 50, default: 15 } };

const PAGE_PARAMS = [
  { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "pageSize", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 100, default: 10 }, description: "10, 20, 50 or 100 (any 1-100)" },
];
const PAGE_PROPS = {
  total: { type: "integer" },
  page: { type: "integer" },
  pageSize: { type: "integer" },
  hasMore: { type: "boolean", description: "There's another page" },
};

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "TAM Elite Mobile API",
    version: "1.0.0",
    description: [
      "API for the TAM Elite Flutter app. Every response uses the same envelope (docs/api-standard.md):",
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
      "**Language:** send `Accept-Language: en` or `ar`. Everything comes back in that language: error",
      "`message`s, card type names, notifications, and display labels (`statusLabel`, `sourceLabel`, `periodLabel`).",
      "",
      "**Email or mobile number:** members sign up and sign in with an email **or** a mobile number. Every auth body takes",
      "exactly one of `email` / `phone` (`EMAIL_OR_PHONE_REQUIRED` otherwise); codes go to whichever was used.",
      "",
      "- **Sign up:** `POST /auth/register` (name, email or phone, password) sends a 6-digit code →",
      "  `POST /auth/register/verify` with the code creates the account and signs in.",
      "- **Sign in with a password:** `POST /auth/login`.",
      "- **Sign in with a code:** `POST /auth/otp/send` → `POST /auth/otp/verify`.",
      "- **Forgot password:** `POST /auth/forgot-password` → `POST /auth/reset-password`.",
      "",
      "Codes are valid **1 minute**, allow 5 wrong tries (the 5th erases the code), work once, and can be re-sent after",
      "`resendAfterSeconds` (60) by calling the",
      "same send endpoint again (the new code replaces the old one); at most 5 per hour. Calling again sooner (a double",
      "tap) sends nothing and answers the same, with `resendAfterSeconds` = the seconds left: show a countdown.",
      "",
      "**Too many requests:** besides `TOO_MANY_ATTEMPTS` (per account / address limits, HTTP 400), the server's front door",
      "answers HTTP **429** `TOO_MANY_REQUESTS` when one address floods it. Treat both as \"wait a moment\". Disable a",
      "button while its request is running.",
      "",
      "**Passwords:** 8–72 characters with an uppercase letter, a lowercase letter, a number and a symbol",
      "(`WEAK_PASSWORD` otherwise) for registration, reset and change.",
      "",
      "**App versions:** call `GET /api/v1/app/version` at start. If the app is older than the minimum version for its",
      "platform, **every** endpoint answers `APP_UPDATE_REQUIRED`: show a \"please update\" screen with `storeUrl`.",
      "The path version (`/api/v1`) is the API contract: v1 never changes in a breaking way; a breaking change ships as",
      "`/api/v2` while v1 keeps serving older apps until they're below the minimum version.",
      "",
      "**Tokens and sessions:**",
      "",
      "- Sign-in (login, OTP, Google, two-factor verify, register) and `/auth/refresh` return an `accessToken` (send it as",
      "  `Authorization: Bearer …`, valid `expiresIn` seconds: 15 minutes) and a `refreshToken` (valid 7 days from the last",
      "  sign-in or refresh: a member who opens the app at least once a week stays signed in).",
      "- **Rotation:** every refresh returns a **new** refresh token and the old one stops working. Keep only the newest. Sending",
      "  an old one again counts as stolen: `REFRESH_TOKEN_REUSED` and that whole sign-in ends. With several web tabs, let one",
      "  refresh and the others pick up the stored new tokens.",
      "- **When to refresh:** when a request fails with 401 `TOKEN_EXPIRED` (refresh once, then retry once; requests failing",
      "  together share one refresh), or just before the access token's `exp`, judged by the **server's** clock.",
      "- **Time:** never compare the server's times with the device clock (it can be wrong by hours). Use `serverTime` from",
      "  the token responses (or the `Date` header on any response, readable from the web too) to know how far off the",
      "  device is, or use the countdowns `expiresIn` / `refreshTokenExpiresIn`.",
      "- **The session ends only when `/auth/refresh` answers 401:** `REFRESH_TOKEN_EXPIRED`, `REFRESH_TOKEN_INVALID`,",
      "  `REFRESH_TOKEN_REUSED` or a blocked account (`ACCOUNT_SUSPENDED`…). Then send the member to sign in. Time-outs and",
      "  lost connections never end it: keep the tokens and try again later.",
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
      "| `Accept-Language` | `en` / `ar` | The app's language: replies use it, and so will push notifications |",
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
    { name: "Two-factor", description: "Authenticator app codes (Google / Microsoft Authenticator, TOTP) at sign-in" },
    { name: "Devices", description: "Push notification (FCM) registration" },
    { name: "Notifications", description: "The member's in-app inbox (every push is also saved here)" },
    { name: "App", description: "Version check and error reports from the app" },
    { name: "Card", description: "The member's personalised card: their own photos on the front and back, or the card type's default artwork" },
    { name: "Help & Support", description: "The questions and the Contact Support screen (managed in the dashboard)" },
    { name: "Support tickets", description: "The member writes to the support team (Help & Support -> Contact Support): one ticket per issue, follow-ups on the same ticket, the team replies in the app, by push and by email" },
    { name: "Feedback", description: "One-way feedback (Help & Support -> Send feedback): an issue, an improvement idea or general feedback. No reply; the team reads it in the dashboard" },
    { name: "Offers & My List", description: "A category's offers, one offer, and the member's liked offers (the heart)" },
    { name: "Redeem", description: "Redeem Offer: a one-time QR (or the member's card QR) scanned by the partner's staff in the partner app" },
    {
      name: "Partner app",
      description:
        "For the partner's staff app (built separately). Sign in with the email and password TAM Elite gives them; every other route " +
        "needs `Authorization: Bearer <partner app accessToken>` (a member's token doesn't work here, and the other way round). Scan a " +
        "QR, then confirm. Every scan is kept, whatever the result.",
    },
    {
      name: "Partners",
      description: "The places that give the offers: a list (by category, nearest first), one partner, its branches and its offers",
    },
    {
      name: "Search",
      description:
        "The Search screen and \"near you\": one search over everything, recent searches, recently viewed branches, trending " +
        "searches, and branches / offers near the member. Every item is short and flat (pictures as one URL). The member is the one " +
        "signed in (Bearer token), never a parameter.",
    },
    {
      name: "Branches",
      description: "Each place of a partner, with its pin, phones and opening hours: every branch (e.g. for a map), one branch, and the offers at a branch",
    },
    {
      name: "Categories",
      description:
        "**Reading the catalog (only active data is ever sent).** Every list answers `{ items, total, page, pageSize, hasMore }` " +
        "(10 a page; `page` / `pageSize` to change). The same shapes are used everywhere: **Category** (a card), **CategoryRef** " +
        "`{ id, name, icon, iconSvg }` inside partners, branches and offers, **Picture** `{ small, medium, large, width, height }`, " +
        "**Branch** (with its pin and `directionsUrl`), **Partner** and **Offer**. Send `lat` / `lng` (optional) to get distances and " +
        "the nearest branch first.\n\n" +
        "**Flow 1 (category → partners → branches → offers):** `GET /categories` → `GET /categories/{id}/partners` → " +
        "`GET /partners/{id}/branches?categoryId=` → `GET /branches/{id}/offers` → `GET /offers/{id}?branchId=`.\n\n" +
        "**Flow 2 (with a sub-category):** `GET /categories` (each has its `subCategories`, or `GET /categories/{id}/sub-categories`) → " +
        "`GET /categories/{subId}/partners` → `GET /partners/{id}/branches?categoryId={subId}` → `GET /branches/{id}/offers` → `GET /offers/{id}`. " +
        "A sub-category is a category: its id works on every `/categories/{id}/...` call. Pass the category you came from as " +
        "`categoryId` to stay inside it.\n\n" +
        "**Each by its own id:** `GET /categories/{id}` (a category or sub-category), `GET /partners/{id}`, `GET /branches/{id}`, " +
        "`GET /offers/{id}`. **Everything:** `GET /categories`, `GET /partners`, `GET /branches`, `GET /offers` (search, paged). " +
        "Shortcuts: `GET /categories/{id}/offers` (all offers in a category), `GET /partners/{id}/offers` (a partner's offers, `branchId` optional).\n\n" +
        "**Sorting and filters** (every list of partners, branches and offers): `sort=asc|desc|nearby|popular` (nearby needs `lat` / `lng`), " +
        "`new=true` (added in the last 30 days), `openNow=true` (open right now by the opening hours). Categories: `sort=asc|desc|popular`. " +
        "Every card has `isNew` and `isOpenNow` for badges. Popular counts what members open and search (recorded by the server).",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The `accessToken` from sign-in or refresh" },
      partnerAppAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT", description: "The partner app's `accessToken` (POST /partner-app/auth/login)" },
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
      AcceptLanguage: {
        name: "Accept-Language",
        in: "header",
        required: false,
        schema: { type: "string", enum: ["en", "ar"], default: "en" },
        description: "The app's language: replies are in it, and the device keeps it for push notifications",
      },
    },
    schemas: {
      AppCategory: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          parentId: { type: "string", format: "uuid", nullable: true, description: "null for a main category" },
          name: { type: "string", example: "Dining" },
          description: { type: "string" },
          icon: { type: "string", example: "🍽️" },
          isLocked: { type: "boolean", description: "The member's plan doesn't include it: show a lock and an upgrade prompt" },
          availableOn: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } }, description: "The plans that include it" },
          opens: { type: "integer", description: "Times this member opened it in the last 90 days" },
          hasSubCategories: { type: "boolean", description: "Tap opens GET /categories/{id}" },
          subCategoryCount: { type: "integer" },
          offerCount: { type: "integer", description: "Offers available now in it and everything under it (\"5 offers\")" },
          iconKey: { type: "string", nullable: true, description: "Main categories: which icon (chosen automatically from the name)" },
          iconSvg: {
            type: "string",
            nullable: true,
            description: "Main categories: the icon as SVG (24×24, lines in currentColor — tint it). Draw with flutter_svg `SvgPicture.string`.",
          },
          image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The category's picture (card background)" },
          subCategories: {
            type: "array",
            items: { type: "object", description: "The same Category shape (without subCategories)" },
            description: "GET /categories only: its active sub-categories, most used first ([] when it has none)",
          },
        },
      },
      Picture: {
        type: "object",
        description: "An uploaded picture in three WebP widths (never larger than the upload). Lists: small or medium; full screen: large.",
        properties: {
          small: { type: "string", format: "uri", description: "About 400 px wide" },
          medium: { type: "string", format: "uri", description: "About 900 px wide" },
          large: { type: "string", format: "uri", description: "About 1600 px wide" },
          width: { type: "integer", nullable: true },
          height: { type: "integer", nullable: true },
        },
      },
      CategoryRef: {
        type: "object",
        description: "A category inside a partner, branch or offer. Main categories have `iconSvg`, sub-categories an emoji `icon`.",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string", example: "Food & Beverages" },
          icon: { type: "string", example: "🍽️" },
          iconSvg: { type: "string", nullable: true },
        },
      },
      Branch: {
        type: "object",
        description: "A place of the partner (and where an offer can be used), with its exact pin",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string", example: "Porto Arabia" },
          address: { type: "string", example: "Tower 12, La Croisette, The Pearl" },
          logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The branch's own logo, else its partner's (null if neither has one)" },
          latitude: { type: "number", nullable: true, example: 25.370512, description: "null until the pin is set in the dashboard" },
          longitude: { type: "number", nullable: true, example: 51.5512 },
          phone: { type: "string", nullable: true, description: "The main number: the first of `phones`" },
          phones: {
            type: "array",
            items: { type: "string" },
            example: ["+974 4400 1201", "+974 5500 1202"],
            description: "\"Call\": the branch's numbers (up to 5, main first), else the partner's phone; empty if neither has one",
          },
          email: { type: "string", nullable: true, description: "\"Call\": the branch's, else the partner's (null if neither has one)" },
          isOpenNow: { type: "boolean", nullable: true, description: "Open right now, by the server's clock in Qatar time (null when the hours aren't set)" },
          openingHours: {
            type: "array",
            nullable: true,
            description:
              "\"Info\": the week, Monday first (null when not set). A time range that closes before it opens runs past midnight (18:00-02:00); 00:00-24:00 is open all day.",
            items: {
              type: "object",
              properties: {
                day: { type: "integer", minimum: 1, maximum: 7, description: "1 = Monday ... 7 = Sunday" },
                name: { type: "string", example: "Monday", description: "In the member's language" },
                isToday: { type: "boolean", description: "Today in Qatar: highlight it" },
                closed: { type: "boolean", description: "Closed all day (no time ranges)" },
                slots: {
                  type: "array",
                  items: { type: "object", properties: { opens: { type: "string", example: "12:00" }, closes: { type: "string", example: "15:30" } } },
                },
              },
            },
          },
          directionsUrl: { type: "string", nullable: true, description: "\"Info\": opens directions to the pin in Google Maps / the phone's maps app (null without a pin)" },
          distanceKm: { type: "number", nullable: true, example: 1.2, description: "From the member, when `lat` / `lng` were sent and the branch has a pin" },
          category: { allOf: [{ $ref: "#/components/schemas/CategoryRef" }], nullable: true, description: "The partner's category or a sub-category of it" },
        },
      },
      BranchCard: {
        description: "A branch in a list: the Branch plus its partner, how many offers are available there now, and the lock",
        allOf: [
          { $ref: "#/components/schemas/Branch" },
          {
            type: "object",
            properties: {
              partner: {
                type: "object",
                properties: {
                  id: { type: "string", format: "uuid" },
                  name: { type: "string" },
                  logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true },
                },
              },
              offerCount: { type: "integer", description: "Offers available at this branch now" },
              isLiked: { type: "boolean", description: "In the member's My List (the heart)" },
              isNew: { type: "boolean", description: "Added in the last 30 days" },
              isLocked: { type: "boolean", description: "The member's plan doesn't include this branch's category" },
              availableOn: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } },
            },
          },
        ],
      },
      MenuFile: {
        type: "object",
        description: "A partner's menu file",
        properties: {
          type: { type: "string", enum: ["pdf", "image"], description: "pdf: open `url` in a PDF viewer; image: show `url` (zoomable)" },
          url: { type: "string", example: "https://media.tamelite.com/partners/2026/10/0b1c2d3e.pdf" },
        },
      },
      Partner: {
        type: "object",
        description: "A partner in a list: its nearest (or first) branch only. GET /partners/{id} adds `branches` and `offers`.",
        properties: {
          id: { type: "string", format: "uuid" },
          name: { type: "string", example: "Al Bidda Café" },
          logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true },
          image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "Its cover picture" },
          menu: { allOf: [{ $ref: "#/components/schemas/MenuFile" }], nullable: true, description: "Its menu, when one was uploaded" },
          category: { allOf: [{ $ref: "#/components/schemas/CategoryRef" }], nullable: true, description: "Its main category" },
          isLocked: { type: "boolean", description: "The member's plan doesn't include its category: show a lock and `availableOn`" },
          availableOn: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } },
          phone: { type: "string", nullable: true },
          email: { type: "string", nullable: true },
          offerCount: { type: "integer", description: "Offers available now" },
          branchCount: { type: "integer", description: "Open branches" },
          isLiked: { type: "boolean", description: "In the member's My List (the heart)" },
          isNew: { type: "boolean", description: "Added in the last 30 days: show a \"New\" badge" },
          isOpenNow: { type: "boolean", nullable: true, description: "One of its branches is open right now (Qatar time); null when none has opening hours" },
          branch: { allOf: [{ $ref: "#/components/schemas/Branch" }], nullable: true, description: "Nearest with lat / lng, else the first" },
        },
      },
      Offer: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          title: { type: "string" },
          partner: {
            type: "object",
            properties: {
              id: { type: "string", format: "uuid" },
              name: { type: "string", example: "Sushiminto" },
              location: { type: "string", example: "Porto Arabia", description: "The name of `branch` (nearest or first)" },
              logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true },
            },
          },
          branch: {
            allOf: [{ $ref: "#/components/schemas/Branch" }],
            nullable: true,
            description: "Where to use it: the nearest branch when `lat` / `lng` were sent, else the first. Directions: open https://www.google.com/maps/search/?api=1&query={latitude},{longitude}",
          },
          branchCount: { type: "integer", description: "How many branches it can be used at (all the partner's open ones, or the chosen ones)" },
          isNew: { type: "boolean", description: "Added in the last 30 days: show a \"New\" badge" },
          isOpenNow: { type: "boolean", nullable: true, description: "One of its branches is open right now (Qatar time); null when none has opening hours" },
          category: {
            allOf: [{ $ref: "#/components/schemas/CategoryRef" }],
            nullable: true,
            description: "The category of the branch shown (the partner's category or a sub-category of it). An offer is listed in the categories of the branches it's valid at.",
          },
          originalPrice: { type: "number", nullable: true, example: 199 },
          offerPrice: {
            type: "number",
            nullable: true,
            example: 60,
            description: "What the member pays with their own card type (each card type can have its own price). When the offer isn't for their card: the best price, with isLocked = true.",
          },
          savings: { type: "number", nullable: true, example: 139, description: "\"Save QR 139\" (null when the offer has no prices)" },
          discountPercent: { type: "number", nullable: true, example: 69.85, description: "The discount for the member's card, in %" },
          cardPrices: {
            type: "array",
            description: "Offer details only: the price for each card type it's for, the highest card first (\"VIP pays QAR 50\"). A card type not listed sees the offer locked.",
            items: {
              type: "object",
              properties: {
                cardType: { type: "string", example: "vip" },
                cardTypeName: { type: "string", example: "VIP" },
                offerPrice: { type: "number", nullable: true, example: 50 },
                discountPercent: { type: "number", nullable: true, example: 50 },
                isYours: { type: "boolean", description: "The member's own card type" },
              },
            },
          },
          currency: { type: "string", example: "QAR" },
          validTo: { type: "string", format: "date", nullable: true, description: "Last day (server date)" },
          image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The offer's picture (or its partner's cover)" },
          isLiked: { type: "boolean", description: "In My List: a filled heart" },
          isLocked: {
            type: "boolean",
            description:
              "The member's card doesn't include this offer (Free / basic, or a plan that doesn't cover its category): show **Unlock Offer**, " +
              "which leads to the plans in `availableOn` (`GET /subscription-plans`)",
          },
          availableOn: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } },
          isRedeemed: { type: "boolean", description: "The member redeemed it in the last month: show \"Redeemed\" and \"Available again on {availableAgainAt}\"" },
          redeemedAt: { type: "string", format: "date-time", nullable: true },
          availableAgainAt: { type: "string", format: "date-time", nullable: true, description: "When it can be redeemed again (one month after redeeming)" },
          canRedeem: { type: "boolean", description: "Show **Redeem Offer**: not locked and not redeemed in the last month" },
        },
      },
      InboxItem: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          kind: {
            type: "string",
            enum: ["card_approved", "membership_renewed", "renewal_reminder", "membership_expired", "admin_message"],
          },
          title: { type: "string", description: "In the request's language (Accept-Language)" },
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
          locale: { type: "string", enum: ["en", "ar"], nullable: true, description: "The app's language (Accept-Language)" },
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
        required: ["tokenType", "accessToken", "expiresIn", "refreshToken", "refreshTokenExpiresAt", "refreshTokenExpiresIn", "serverTime"],
        properties: {
          tokenType: { type: "string", enum: ["Bearer"] },
          accessToken: { type: "string", description: "Send as `Authorization: Bearer <accessToken>`" },
          expiresIn: { type: "integer", description: "Seconds until the access token expires (default 900 = 15 min)" },
          refreshToken: { type: "string", description: "Store securely (Keychain / Keystore). Single use: each refresh returns a new one." },
          refreshTokenExpiresAt: {
            type: "string",
            format: "date-time",
            description:
              "After this the member must sign in again: 7 days, renewed on every refresh. By the **server's** clock: don't compare it with " +
              "the device clock (use `refreshTokenExpiresIn` or `serverTime`). The refresh token is replaced on every use " +
              "(keep only the newest); keep both tokens in encrypted storage (Keychain / Keystore, e.g. flutter_secure_storage), never plain preferences",
          },
          refreshTokenExpiresIn: { type: "integer", example: 604800, description: "Seconds until the refresh token expires (604800 = 7 days): a countdown, no clock needed" },
          serverTime: {
            type: "string",
            format: "date-time",
            description:
              "The server's time when these tokens were issued (ISO 8601 UTC). The app's time source: device clock offset = serverTime - device time " +
              "at receipt; judge the access token's `exp` with it. (The `Date` response header gives the same on every response, also readable from the web.)",
          },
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
          membershipState: {
            type: "object",
            description: "The paid membership's state: show \"Membership expired\" and the Renew button",
            properties: {
              status: { type: "string", enum: ["active", "expired", "cancelled", "none"], description: "expired: it ended, the member is on the Free card" },
              endedMembership: {
                type: "object",
                nullable: true,
                properties: { cardType: { type: "string" }, cardTypeName: { type: "string" }, period: { type: "string" }, periodName: { type: "string" }, endedOn: { type: "string", format: "date", nullable: true } },
              },
              canRenew: { type: "boolean", description: "After it ended, or in the last 15 days of the current one (once)" },
              renewOpensOn: { type: "string", format: "date", nullable: true, description: "While it runs: the first day renewing is possible" },
              renewed: { type: "boolean", description: "The next period is already booked" },
              renewCardType: { type: "string", nullable: true },
              pendingRequest: { type: "object", nullable: true, description: "A membership request waiting for payment (GET / DELETE /profile/membership/request)" },
            },
          },
          name: { type: "string" },
          email: { type: "string", format: "email", nullable: true, description: "Null for members who signed up with a mobile number" },
          phone: { type: "string", nullable: true, example: "+97455123344", description: "Digits and a leading +, no spaces" },
          emailVerified: { type: "boolean", description: "A code sent to the email was entered (or Google confirmed it)" },
          phoneVerified: { type: "boolean", description: "A code sent to the number was entered; changing the number resets it" },
          status: {
            type: "string",
            enum: ["active", "suspended", "expired", "deactivated", "deleted", "waiting"],
            description:
              "active = can sign in and use the card (the only status that can sign in) · suspended / deactivated = turned off by an admin · " +
              "expired = membership ended without renewal · deleted = the member deleted the account · waiting = older sign-ups without a card",
          },
          statusLabel: { type: "string", example: "Active", description: "`status` in the request's language (\"نشط\" in Arabic)" },
          source: { type: "string", enum: ["mobile_app", "admin_request"], description: "Signed up in the app, or added by an admin" },
          sourceLabel: { type: "string", example: "Signed up in the app", description: "`source` in the request's language" },
          card: {
            type: "object",
            properties: {
              number: { type: "string", nullable: true, example: "901000000017", description: "12 digits: 90 + member number (9 digits) + check digit" },
              numberDisplay: { type: "string", nullable: true, example: "9010 0000 0017", description: "As printed on the card" },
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
              period: { type: "string", enum: ["1_month", "3_months", "1_year", "lifetime", "none"], description: "`none` = a free card: no period, never expires" },
              periodLabel: { type: "string", example: "1 year", description: "`period` in the request's language (\"سنة واحدة\")" },
              startDate: { type: "string", format: "date", description: "First valid day (YYYY-MM-DD)" },
              endDate: { type: "string", format: "date", nullable: true, description: "Last valid day; null for lifetime and free cards" },
              daysLeft: { type: "integer", nullable: true, description: "0 = last day, negative = ended; null for lifetime and free cards" },
            },
          },
          mustChangePassword: { type: "boolean" },
          hasPassword: { type: "boolean", description: "False for Google-only accounts" },
          googleLinked: { type: "boolean" },
          appleLinked: { type: "boolean", description: "Signed in with Apple at least once" },
          twoFactorEnabled: { type: "boolean", description: "Sign-in asks for an authenticator code (the app's Security switch)" },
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
        summary: "Sign up, step 1: send a code",
        description:
          "Name, an email **or** a mobile number and a password. The **card type is optional**: without it the member starts on the " +
          "**Free** card (no period, never expires); after sign-up the app shows the memberships and the member chooses one " +
          "(`POST /profile/membership`) or skips. (A `cardType` + `membershipPeriod` sent here is still used.) " +
          "Sends a 6-digit code to that email / number; **no account exists yet**. Next: `/auth/register/verify`. " +
          "To resend, call this again after `resendAfterSeconds`. The email / number must not belong to another member.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["name", "password"],
            properties: {
              name: { type: "string", minLength: 2, maxLength: 100 },
              ...CONTACT,
              password: { type: "string", minLength: 8, maxLength: 72, format: "password", description: "Upper + lower case letter, number and symbol" },
              ...CARD_CHOICE,
              ...APP_SIGNATURE,
            },
          },
          { name: "Mona Saeed", phone: "+974 5512 3344", password: "Secret123!", cardType: "premium", membershipPeriod: "1_year" },
        ),
        responses: {
          200: ok("Code sent", CODE_SENT, codeSentExample),
          400: errors(400, [
            ["EMAIL_ALREADY_EXISTS", "An account with this email already exists"],
            ["PHONE_ALREADY_EXISTS", "An account with this mobile number already exists"],
            ...CONTACT_ERRORS,
            ["WEAK_PASSWORD", "The password needs 8+ characters with upper and lower case letters, a number and a symbol"],
            ...CARD_ERRORS,
            ...CODE_SENT_ERRORS,
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/register/verify": {
      post: {
        tags: ["Auth"],
        summary: "Sign up, step 2: the code",
        description:
          "Creates the member **active** right away with the chosen card: a card number, and a membership period starting today. No " +
          "admin approval. Marks the email / number as verified and signs them in.",
        requestBody: jsonBody(
          { type: "object", required: ["code"], properties: { ...CONTACT, code: OTP_CODE, ...SIGN_IN_DEVICE } },
          { phone: "+974 5512 3344", code: "482913" },
        ),
        responses: {
          201: ok(
            "Registered and signed in",
            { $ref: "#/components/schemas/AuthResult" },
            { ...authResultExample, member: { ...profileExample, email: null, emailVerified: false, phoneVerified: true } },
          ),
          400: errors(400, [
            ["OTP_INVALID", "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one"],
            ["OTP_EXPIRED", "The code's minute is up: \"The OTP has expired. Please try again.\" Request a new one"],
            ["EMAIL_ALREADY_EXISTS", "Someone registered this email in the meantime"],
            ["PHONE_ALREADY_EXISTS", "Someone registered this number in the meantime"],
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with email or mobile number and password",
        description:
          "If `mustChangePassword` is true (temporary password from an admin), show the change-password screen next." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          "`code: \"TWO_FACTOR_REQUIRED\"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the " +
          "\"Enter your authenticator code\" screen and send the code with the challenge to `POST /auth/2fa/verify`.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["password"],
            properties: { ...CONTACT, password: { type: "string", format: "password" }, ...SIGN_IN_DEVICE },
          },
          { email: "mona@example.com", password: "Secret123!" },
        ),
        responses: {
          200: ok("Signed in", { $ref: "#/components/schemas/AuthResult" }, authResultExample),
          400: errors(400, [
            ["INVALID_CREDENTIALS", "Wrong or unknown email / number, or wrong password — one answer, no reason given"],
            ...NOT_ACTIVE,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/otp/send": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with a code, step 1: send it",
        description:
          "Sends a 6-digit code to the member's email or mobile number. An unknown or badly written email / number, and an " +
          "account that can't sign in, answer `INVALID_CREDENTIALS` (no reason given). Next: `/auth/otp/verify`.",
        requestBody: jsonBody({ type: "object", properties: { ...CONTACT, ...APP_SIGNATURE } }, { phone: "+974 5512 3344", appSignature: "FA+9qCX9VSu" }),
        responses: {
          200: ok("Code sent", CODE_SENT, codeSentExample),
          400: errors(400, [...NOT_REGISTERED, ...CONTACT_ERRORS, ...CODE_SENT_ERRORS, VALIDATION, TOO_MANY]),
        },
      },
    },
    "/api/v1/auth/otp/verify": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with a code, step 2",
        description: "Signs in and marks the email / number as verified." + "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          "`code: \"TWO_FACTOR_REQUIRED\"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the " +
          "\"Enter your authenticator code\" screen and send the code with the challenge to `POST /auth/2fa/verify`.",
        requestBody: jsonBody(
          { type: "object", required: ["code"], properties: { ...CONTACT, code: OTP_CODE, ...SIGN_IN_DEVICE } },
          { phone: "+974 5512 3344", code: "482913" },
        ),
        responses: {
          200: ok("Signed in", { $ref: "#/components/schemas/AuthResult" }, authResultExample),
          400: errors(400, [
            ["OTP_INVALID", "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one"],
            ["OTP_EXPIRED", "The code's minute is up: \"The OTP has expired. Please try again.\" Request a new one"],
            ...NOT_ACTIVE,
            ...CONTACT_ERRORS,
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
          "member with the same verified email; otherwise creates a new member (`isNewMember: true`, no phone yet).\n\n" +
          "**New members start on the Free card** (active right away; `cardType` / `membershipPeriod` are optional). After " +
          "`isNewMember: true`, show the memberships and let the member choose one (`POST /profile/membership`) or skip." +
          "\n\n**Two-factor authentication on:** the first step is right but no tokens are issued; the answer is `200` with " +
          "`code: \"TWO_FACTOR_REQUIRED\"` and `data: { twoFactorRequired: true, challengeToken, expiresInSeconds: 300 }`. Open the " +
          "\"Enter your authenticator code\" screen and send the code with the challenge to `POST /auth/2fa/verify`.",
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["idToken"],
            properties: { idToken: { type: "string", description: "Google ID token (JWT)" }, ...SIGN_IN_DEVICE, ...CARD_CHOICE },
          },
          { idToken: "eyJhbGciOiJSUzI1NiIsImtpZCI6…", deviceName: "Mona's iPhone" },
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
            ...CARD_ERRORS,
            ...NOT_ACTIVE,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/apple": {
      post: {
        tags: ["Auth"],
        summary: "Sign in with Apple",
        description:
          "Send the **identity token** and the **authorization code** from Sign in with Apple on the iPhone. The server checks Apple's " +
          "signature, that the token was issued by Apple for the app's bundle ID (`APPLE_BUNDLE_ID`) and that it hasn't expired. It signs in " +
          "the member linked to that Apple ID; otherwise links it to the member with the same email; otherwise creates a new member " +
          "(`isNewMember: true`, no phone yet, no password: `hasPassword: false`).\n\n" +
          "**Apple specifics.** Apple sends the email on the first sign-in but not always after, so the Apple ID is matched first. A " +
          "\"Hide My Email\" address (`…@privaterelay.appleid.com`) is a normal, verified email. Apple sends the name **only on the first " +
          "sign-in**: pass it as `fullName` then (it's the new member's name; without it, the part of the email before \"@\"). An existing " +
          "member's name is never changed. The code is exchanged for Apple's refresh token, which is revoked if the member deletes their account.\n\n" +
          "**New members start on the Free card** (active right away; `cardType` / `membershipPeriod` are optional), as with Google.\n\n" +
          "**Two-factor authentication on:** the same as Google: `200` with `code: \"TWO_FACTOR_REQUIRED\"` and a `challengeToken` for " +
          "`POST /auth/2fa/verify`.",
        parameters: [{ $ref: "#/components/parameters/AcceptLanguage" }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["identityToken", "authorizationCode"],
            properties: {
              identityToken: { type: "string", description: "Apple identity token (JWT)" },
              authorizationCode: { type: "string", description: "Apple's one-time authorization code (valid 5 minutes)" },
              fullName: { type: "string", maxLength: 100, description: "Only on the member's first Apple sign-in" },
              ...SIGN_IN_DEVICE,
              ...CARD_CHOICE,
            },
          },
          { identityToken: "eyJraWQiOiJXNldjT0tCIiwiYWxnIjoiUlMyNTYifQ…", authorizationCode: "c1a2b3…", fullName: "Sara Al-Kuwari", deviceName: "Sara's iPhone" },
        ),
        responses: {
          200: ok(
            "Signed in",
            {
              allOf: [
                { $ref: "#/components/schemas/AuthResult" },
                { type: "object", properties: { isNewMember: { type: "boolean", description: "A member was just created for this Apple ID" } } },
              ],
            },
            { ...authResultExample, isNewMember: false, member: { ...profileExample, hasPassword: false, appleLinked: true } },
          ),
          400: errors(400, [
            ["APPLE_TOKEN_INVALID", "The identity token is invalid, expired, or for another app"],
            ["APPLE_EMAIL_REQUIRED", "A new Apple ID without an email in the token (the member must remove the app in Apple ID settings and try again)"],
            ["APPLE_ACCOUNT_MISMATCH", "This email is already linked to a different Apple ID"],
            ["APPLE_SIGN_IN_DISABLED", "Sign in with Apple isn't set up on the server (APPLE_BUNDLE_ID)"],
            ...CARD_ERRORS,
            ...NOT_ACTIVE,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/2fa/setup": {
      post: {
        tags: ["Two-factor"],
        summary: "Two-factor, step 1: a new secret for the authenticator app",
        description:
          "Creates a new secret (saved encrypted, **not live yet**) and returns it with an `otpauth://` URI: draw the QR from " +
          "`otpauthUri` and show `secret` as text. Calling it again before enabling replaces the secret. Next: `/auth/2fa/enable`. " +
          "Successes on /auth/2fa/* carry `code: \"OK\"` and a `message`; every 2FA error is a **400** (never 401).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object" }, {}),
        responses: {
          200: ok(
            "Scan it",
            { type: "object", properties: { secret: { type: "string" }, otpauthUri: { type: "string" } } },
            {
              secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
              otpauthUri: "otpauth://totp/TAM%20Elite%3Asara%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=TAM%20Elite&algorithm=SHA1&digits=6&period=30",
            },
          ),
          400: errors(400, [
            ["TWO_FACTOR_ALREADY_ENABLED", "It's already on: refresh the profile"],
            ["TWO_FACTOR_UNAVAILABLE", "2FA isn't set up on the server (TWO_FACTOR_ENCRYPTION_KEY)"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/2fa/enable": {
      post: {
        tags: ["Two-factor"],
        summary: "Two-factor, step 2: turn it on with the first code",
        description:
          "The first 6-digit code from the authenticator app. Turns 2FA on and returns **10 backup codes, shown once** (each works " +
          "once instead of a code, at sign-in or to turn 2FA off). New backup codes: turn 2FA off and on again.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["code"], properties: { code: OTP_CODE } }, { code: "492039" }),
        responses: {
          200: ok(
            "On",
            { type: "object", properties: { backupCodes: { type: "array", items: { type: "string" } } } },
            { backupCodes: ["7KQ2-9XMA", "P4TD-2WNE", "…8 more"] },
          ),
          400: errors(400, [
            ["INVALID_TWO_FACTOR_CODE", "Wrong code, or setup wasn't called first"],
            ["TWO_FACTOR_ALREADY_ENABLED", "It's already on"],
            ["TOO_MANY_ATTEMPTS", "5 wrong codes within 15 minutes: locked for 15 minutes"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/2fa/verify": {
      post: {
        tags: ["Two-factor"],
        summary: "Sign in with two-factor: the code",
        description:
          "After a sign-in answered `TWO_FACTOR_REQUIRED`: the `challengeToken` plus the 6-digit `code` **or** a `backupCode`. No " +
          "Bearer token. The answer is the same as a normal sign-in (tokens + profile). A challenge works **once** and for **5 " +
          "minutes**; a new sign-in replaces it. The challenge token is never accepted as an access token.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["challengeToken"],
            properties: { challengeToken: { type: "string" }, code: OTP_CODE, backupCode: { type: "string", example: "7KQ2-9XMA" } },
          },
          { challengeToken: "mB7d0Qe1…", code: "492039" },
        ),
        responses: {
          200: ok("Signed in", { $ref: "#/components/schemas/AuthResult" }, { ...authResultExample, member: { ...profileExample, twoFactorEnabled: true } }),
          400: errors(400, [
            ["INVALID_TWO_FACTOR_CODE", "Wrong or already used code, or unknown / used backup code: clear the boxes"],
            ["TWO_FACTOR_CHALLENGE_EXPIRED", "Challenge invalid, used, or older than 5 minutes: back to sign-in"],
            ["TOO_MANY_ATTEMPTS", "5 wrong codes within 15 minutes: back to sign-in"],
            ...NOT_ACTIVE,
            VALIDATION,
          ]),
        },
      },
    },
    "/api/v1/auth/2fa/disable": {
      post: {
        tags: ["Two-factor"],
        summary: "Turn two-factor off",
        description:
          "A current code **or** a backup code. Clears the secret; the backup codes stop working. Works for Google-only accounts " +
          "too (no password needed). A member who lost their phone and backup codes asks TAM Elite: a super admin can turn it off " +
          "in the dashboard.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", properties: { code: OTP_CODE, backupCode: { type: "string" } } }, { code: "492039" }),
        responses: {
          200: ok("Off (`data` is null)", { type: "object", nullable: true }),
          400: errors(400, [
            ["INVALID_TWO_FACTOR_CODE", "Wrong code or backup code"],
            ["TWO_FACTOR_NOT_ENABLED", "It's already off: refresh the profile"],
            ["TOO_MANY_ATTEMPTS", "5 wrong codes within 15 minutes: locked for 15 minutes"],
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Get new tokens with the refresh token",
        description:
          "Call when a request fails with 401 `TOKEN_EXPIRED` (once, then retry the request once), or just before the access token expires by the " +
          "server's clock. Returns a new access token **and a new refresh token** (another 7 days); the old refresh token stops working. " +
          "Only a 401 from here ends the session (sign in again); a time-out or lost connection doesn't: keep the tokens and retry later.",
        requestBody: jsonBody({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }, { refreshToken: "q8Zb0Q3tV1…" }),
        responses: {
          200: ok("New tokens", { $ref: "#/components/schemas/Tokens" }, tokensExample),
          400: errors(400, [VALIDATION, BAD_JSON]),
          401: errors(401, [
            ["REFRESH_TOKEN_INVALID", "Unknown or signed-out refresh token"],
            ["REFRESH_TOKEN_EXPIRED", "No sign-in or refresh for 7 days (REFRESH_TOKEN_DAYS)"],
            ["REFRESH_TOKEN_REUSED", "An old refresh token was used again; the whole sign-in was revoked for safety"],
            ...NOT_ACTIVE,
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
        summary: "Forgot password: send a code",
        description:
          "Sends a 6-digit code to the email or mobile number; asking again (after `resendAfterSeconds`) replaces it. The email / number " +
          "must belong to a member who can sign in; otherwise `INVALID_CREDENTIALS`, without the reason. " +
          "Next: `/auth/forgot-password/verify`.",
        requestBody: jsonBody({ type: "object", properties: { ...CONTACT, ...APP_SIGNATURE } }, { email: "mona@example.com" }),
        responses: {
          200: ok(
            "Code sent",
            { allOf: [CODE_SENT, { type: "object", properties: { sent: { type: "boolean" } } }] },
            { sent: true, ...codeSentExample, channel: "email", destination: "mo***@example.com" },
          ),
          400: errors(400, [...NOT_REGISTERED, ...CONTACT_ERRORS, ...CODE_SENT_ERRORS, VALIDATION, TOO_MANY]),
        },
      },
    },
    "/api/v1/auth/forgot-password/verify": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: check the code",
        description:
          "Step 2 of 3. Checks the code (wrong tries count: 5 end it) without using it up, so the app can open the new-password " +
          "screen. Keep the code: step 3 (`/auth/reset-password`) sends it again with the new password. The code expires 10 minutes " +
          "after it was sent (`expiresInSeconds` is what's left); after that both steps answer `OTP_EXPIRED`.",
        requestBody: jsonBody(
          { type: "object", required: ["code"], properties: { ...CONTACT, code: OTP_CODE } },
          { email: "mona@example.com", code: "482913" },
        ),
        responses: {
          200: ok(
            "The code is right",
            { type: "object", properties: { verified: { type: "boolean", example: true }, expiresInSeconds: { type: "integer", example: 540 } } },
            { verified: true, expiresInSeconds: 540 },
          ),
          400: errors(400, [
            ["OTP_INVALID", "Wrong, replaced or over-used code (5 wrong tries end it): request a new one"],
            ["OTP_EXPIRED", "The code's minute is up: \"The OTP has expired. Please try again.\" Request a new one"],
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
            VALIDATION,
            TOO_MANY,
          ]),
        },
      },
    },
    "/api/v1/auth/reset-password": {
      post: {
        tags: ["Auth"],
        summary: "Forgot password: set a new password with the code",
        description:
          "Step 3 of 3. Send the same email / number and code as step 2 with the new password. If the member waited too long and the " +
          "code has expired: `OTP_EXPIRED` (start again with `/auth/forgot-password`). All devices are signed out; the app then signs in " +
          "with the new password.",
        requestBody: jsonBody(
          {
            type: "object",
            required: ["code", "newPassword"],
            properties: {
              ...CONTACT,
              code: OTP_CODE,
              newPassword: { type: "string", minLength: 8, maxLength: 72, format: "password", description: "Upper + lower case letter, number and symbol" },
            },
          },
          { email: "mona@example.com", code: "482913", newPassword: "NewSecret456!" },
        ),
        responses: {
          200: ok("Password changed", { type: "object", properties: { passwordReset: { type: "boolean", example: true } } }, { passwordReset: true }),
          400: errors(400, [
            ["OTP_INVALID", "Wrong, used, replaced or over-used code (5 wrong tries end it): request a new one"],
            ["OTP_EXPIRED", "The code's minute is up: \"The OTP has expired. Please try again.\" Request a new one"],
            ["WEAK_PASSWORD", "The new password isn't strong enough"],
            ...NOT_REGISTERED,
            ...CONTACT_ERRORS,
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
          "`X-App-Version` and the `Accept-Language` language are saved too). The member comes from the access token, never from the body. One record " +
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
                message: { type: "string", nullable: true, description: "A note from the team with the update (what's new / why), in the app's language; show it in the update dialog when there is one" },
              },
            },
            { platform: "android", version: "1.0.0", apiVersion: "v1", minVersion: "1.0.0", latestVersion: "1.2.0", updateRequired: false, updateAvailable: true, storeUrl: "https://play.google.com/store/apps/details?id=…", message: "Faster offers and a new map view." },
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
              context: { type: "object", additionalProperties: true, description: "Up to 30 small string / number / boolean values" },
            },
          },
          { level: "error", code: "PROFILE_PARSE_FAILED", message: "type 'Null' is not a subtype of type 'String'", screen: "ProfileScreen" },
        ),
        responses: {
          201: ok("Stored", { type: "object", properties: { received: { type: "boolean" } } }, { received: true }),
          400: errors(400, [VALIDATION, BAD_JSON, TOO_MANY]),
        },
      },
    },
    "/api/v1/categories": {
      get: {
        tags: ["Categories"],
        summary: "Main categories (a page at a time)",
        description:
          "The active **main** categories, each with its active `subCategories` (most used first; [] when none), in the member's language (sub-categories alone: `GET /categories/{id}`). **Home screen:** ask for the first " +
          "few (`?pageSize=5`) and show \"View all\" when `hasMore`. **View all:** 10 a page by default; let the member choose " +
          "10 / 20 / 50 / 100 (`pageSize`) and page through with `page`. Each has its `iconSvg`, `image` and `offerCount`. When the member taps one with " +
          "`hasSubCategories: true`, call `GET /categories/{id}` for what's under it. Every category is included; the ones the " +
          "member's plan doesn't cover have `isLocked: true` and `availableOn` (the plans that include them) — show a lock and an " +
          "upgrade prompt. **Order:** the member's most-opened first (last 90 days; a parent counts what's opened under it), then " +
          "the order set in the dashboard. Report opens with `POST /app/activity` so the order follows what each member uses.",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS, CATEGORY_SORT_PARAM],
        responses: {
          200: ok(
            "A page of main categories",
            { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/AppCategory" } }, ...PAGE_PROPS } },
            {
              total: 5,
              page: 1,
              pageSize: 10,
              hasMore: false,
              items: [
                {
                  ...CATEGORY_EXAMPLE,
                  subCategories: [
                    { ...CATEGORY_EXAMPLE, id: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f", parentId: CATEGORY_EXAMPLE.id, name: "Restaurants", icon: "🍽️", iconKey: null, iconSvg: null, image: null, opens: 8, offerCount: 3, hasSubCategories: false, subCategoryCount: 0 },
                  ],
                },
                {
                  ...CATEGORY_EXAMPLE,
                  id: "5b1e2c3d-4f5a-4b6c-8d7e-9f0a1b2c3d4e",
                  name: "Beauty & Health",
                  iconKey: "beauty",
                  opens: 0,
                  offerCount: 1,
                  subCategoryCount: 0,
                  hasSubCategories: false,
                  image: null,
                  subCategories: [],
                },
              ],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/{id}": {
      get: {
        tags: ["Categories"],
        summary: "Sub-categories of a category",
        description:
          "Call when the member taps a category that has `hasSubCategories: true`. Returns that `category` (with its `path` from " +
          "the main category, for a title or breadcrumb) and the `subCategories` directly under it — one level. A sub-category " +
          "with `hasSubCategories: true` is opened the same way, to any depth. Same locks and order as the main list. If the " +
          "category was turned off in the meantime: `success: false` with `CATEGORY_NOT_FOUND`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, CATEGORY_SORT_PARAM],
        responses: {
          200: ok(
            "The category and its sub-categories",
            {
              type: "object",
              properties: {
                category: {
                  allOf: [{ $ref: "#/components/schemas/AppCategory" }, { type: "object", properties: { path: { type: "array", items: { type: "string" } } } }],
                },
                subCategories: { type: "array", items: { $ref: "#/components/schemas/AppCategory" } },
              },
            },
            {
              category: { ...CATEGORY_EXAMPLE, path: ["Dining"] },
              subCategories: [
                {
                  ...CATEGORY_EXAMPLE,
                  id: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
                  parentId: CATEGORY_EXAMPLE.id,
                  name: "Restaurants",
                  icon: "🍽️",
                  iconKey: null,
                  iconSvg: null,
                  opens: 8,
                  offerCount: 4,
                  subCategoryCount: 1,
                },
                {
                  ...CATEGORY_EXAMPLE,
                  id: "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b",
                  parentId: CATEGORY_EXAMPLE.id,
                  name: "Private chef",
                  icon: "👨‍🍳",
                  iconKey: null,
                  iconSvg: null,
                  image: null,
                  offerCount: 1,
                  isLocked: true,
                  availableOn: [{ key: "vip", name: "VIP" }],
                  opens: 0,
                  hasSubCategories: false,
                  subCategoryCount: 0,
                },
              ],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support": {
      get: {
        tags: ["Help & Support"],
        summary: "Help & Support and Contact Support",
        description:
          "Everything on the Help & Support screen, managed in the dashboard, in the app's language (`Accept-Language`). " +
          "`faqs`: the questions in order; tap one to show its `answer`. `contact`: the Contact Support screen: `title`, `text`, " +
          "the `email` for \"Write an Email\" (mailto:) and \"Copy address\", and the \"For a faster reply\" `tips`. No sign-in needed.",
        responses: {
          200: ok(
            "Help & Support",
            {
              type: "object",
              properties: {
                faqs: {
                  type: "array",
                  items: { type: "object", properties: { id: { type: "string", format: "uuid" }, question: { type: "string" }, answer: { type: "string" } } },
                },
                contact: {
                  type: "object",
                  nullable: true,
                  properties: { title: { type: "string" }, text: { type: "string" }, email: { type: "string" }, tips: { type: "array", items: { type: "string" } } },
                },
              },
            },
            {
              faqs: [{ id: "0b6f3c5e-1d2a-4f7b-9c8e-2a1b3c4d5e6f", question: "How do I use my membership card?", answer: "Open an offer in the app at the partner and show your digital card to the staff before you pay." }],
              contact: {
                title: "We're here to help",
                text: "Questions about your membership, an offer or your account? Write to our concierge team and we'll get back to you by email.",
                email: "hello@tamelite.com",
                tips: ["Write from the email on your Tam Elite account.", "Tell us what happened and which offer or partner it's about."],
              },
            },
          ),
        },
      },
    },
    "/api/v1/categories/trending": {
      get: {
        tags: ["Categories"],
        summary: "Trending Categories (home screen)",
        description:
          "The categories trending now: the most specific ones (sub-categories, or a main category without any) that have offers. " +
          "Categories the admin pinned come first (`isPinned`, in the admin's order), then the ones all members used most in the " +
          "last 30 days (opens of the category and of partners, branches and offers in it; a like counts 3). Categories the admin " +
          "hid never show. Redemptions will count too once redeeming is in the app. Locked ones have `isLocked`. Open one with " +
          "`GET /categories/{id}/partners` or `/offers`. Home section: `?limit=8` (the first 8, and `total` for \"View all\"). " +
          "\"View all\" screen: `?page=1&pageSize=10` (10 a page by default; `hasMore`: there's another page).",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 30, default: 8 }, description: "Home section (ignored with page / pageSize)" },
          ...PAGE_PARAMS,
        ],
        responses: {
          200: ok(
            "Trending categories",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      name: { type: "string", example: "Steak" },
                      parentName: { type: "string", nullable: true, example: "Food & Beverages" },
                      image: { type: "string", nullable: true, description: "Picture URL; null: show icon / iconSvg" },
                      icon: { type: "string", nullable: true },
                      iconSvg: { type: "string", nullable: true },
                      offerCount: { type: "integer" },
                      isLocked: { type: "boolean" },
                      isPinned: { type: "boolean", description: "Pinned by the admin" },
                    },
                  },
                },
                total: { type: "integer", description: "All trending categories (for \"View all\")" },
                page: { type: "integer", description: "With page / pageSize only" },
                pageSize: { type: "integer", description: "With page / pageSize only" },
                hasMore: { type: "boolean", description: "With page / pageSize only: there's another page" },
              },
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/your-interests": {
      get: {
        tags: ["Categories"],
        summary: "Your interests (picked by the member)",
        description:
          "The categories the member picked themselves (sub-categories, or main categories without sub-categories), in the order " +
          "they picked them. Only active ones that have something in them (an open branch or a live offer) are sent; one that becomes " +
          "empty or hidden later is kept but left out. Change the list with PUT; the choices are in GET /your-interests/options.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "The member's interests",
            {
              type: "object",
              properties: {
                total: { type: "integer" },
                items: { type: "array", items: { allOf: [{
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string", example: "Golf" },
    parentId: { type: "string", format: "uuid", description: "The main category it's under" },
    parentName: { type: "string", nullable: true, example: "Sports & Fitness" },
    image: { type: "string", nullable: true, description: "Picture URL; null: show icon / iconSvg" },
    icon: { type: "string", nullable: true },
    iconSvg: { type: "string", nullable: true },
    offerCount: { type: "integer" },
    isLocked: { type: "boolean", description: "Its offers aren't in the member's card (it can still be picked)" },
  },
}, { type: "object", properties: { selectedAt: { type: "string", format: "date-time" } } }] } },
              },
            },
            {
              total: 1,
              items: [{ id: "5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f", name: "Golf", parentId: "1a2b3c4d-0000-4000-8000-000000000001", parentName: "Sports & Fitness", image: null, icon: "⛳", iconSvg: null, offerCount: 4, isLocked: false, selectedAt: "2026-10-07T10:00:00.000Z" }],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      put: {
        tags: ["Categories"],
        summary: "Save your interests",
        description:
          "The member's new list (`categoryIds`, in the order picked), up to 50. It replaces the old list; `[]` clears it. Ones taken " +
          "out are kept in the database (marked removed) and come back if picked again. Only what /options offers can be picked: a " +
          "main category with sub-categories, an empty, hidden or unknown one is `INTEREST_NOT_AVAILABLE`. Answers the saved list, as GET.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["categoryIds"], properties: { categoryIds: { type: "array", maxItems: 50, items: { type: "string", format: "uuid" } } } },
          { categoryIds: ["5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f"] },
        ),
        responses: {
          200: ok("The saved list", { type: "object", properties: { total: { type: "integer" }, items: { type: "array", items: {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string", example: "Golf" },
    parentId: { type: "string", format: "uuid", description: "The main category it's under" },
    parentName: { type: "string", nullable: true, example: "Sports & Fitness" },
    image: { type: "string", nullable: true, description: "Picture URL; null: show icon / iconSvg" },
    icon: { type: "string", nullable: true },
    iconSvg: { type: "string", nullable: true },
    offerCount: { type: "integer" },
    isLocked: { type: "boolean", description: "Its offers aren't in the member's card (it can still be picked)" },
  },
} } } }),
          400: errors(400, [["INTEREST_NOT_AVAILABLE", "Not a sub-category the app shows"], ["VALIDATION_ERROR", "Not a list of ids, or more than 50"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/your-interests/options": {
      get: {
        tags: ["Categories"],
        summary: "Interests to pick from",
        description:
          "Everything to pick from, by main category (both by name), the member's picked ones marked `isSelected`. A main category with " +
          "sub-categories lists the ones that can be picked; one without sub-categories is picked itself (`isPickable: true`, " +
          "`subCategories: []`). Only active categories with something in them (an open branch or a live offer); main categories " +
          "with nothing to pick are left out.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Main categories with their sub-categories",
            {
              type: "object",
              properties: {
                selectedCount: { type: "integer" },
                max: { type: "integer", example: 50 },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      name: { type: "string", example: "Sports & Fitness" },
                      icon: { type: "string", nullable: true },
                      iconSvg: { type: "string", nullable: true },
                      isPickable: { type: "boolean", description: "No sub-categories: pick this main category itself" },
                      isSelected: { type: "boolean" },
                      subCategories: { type: "array", items: { allOf: [{
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    name: { type: "string", example: "Golf" },
    parentId: { type: "string", format: "uuid", description: "The main category it's under" },
    parentName: { type: "string", nullable: true, example: "Sports & Fitness" },
    image: { type: "string", nullable: true, description: "Picture URL; null: show icon / iconSvg" },
    icon: { type: "string", nullable: true },
    iconSvg: { type: "string", nullable: true },
    offerCount: { type: "integer" },
    isLocked: { type: "boolean", description: "Its offers aren't in the member's card (it can still be picked)" },
  },
}, { type: "object", properties: { isSelected: { type: "boolean" } } }] } },
                    },
                  },
                },
              },
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/promotions": {
      get: {
        tags: ["Partners"],
        summary: "Promotions",
        description:
          "Promotion pictures the super admin adds in the dashboard (Partner Promotions). Only live ones: active, today (server date) " +
          "between `startsOn` and `endsOn` (both included), its partner active, with a picture. Scheduled, ended and inactive ones are " +
          "never sent. Two types: `partner` (tapping opens the partner: `GET /partners/{partnerId}`) and `other`, not for a partner " +
          "(a TAM Elite announcement, an event): `partnerId` and `partnerLogo` are null; tapping opens `linkUrl` (in the browser), or " +
          "nothing when it's null. Show `title` as its name.",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS],
        responses: {
          200: ok(
            "Live promotions",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      type: { type: "string", enum: ["partner", "other"] },
                      title: { type: "string", description: "The partner's name, or an `other` promotion's title (in the app's language)" },
                      image: { type: "string", description: "Picture URL (WebP, up to about 1600 px wide)" },
                      imageMedium: { type: "string", description: "Smaller copy (about 900 px)" },
                      partnerId: { type: "string", format: "uuid", nullable: true, description: "null for `other`" },
                      partnerName: { type: "string", description: "Same as `title` (kept for older apps)" },
                      partnerLogo: { type: "string", nullable: true, description: "Logo URL (null for `other`)" },
                      linkUrl: { type: "string", nullable: true, description: "`other` only: open on tap; null: nothing opens" },
                      startsOn: { type: "string", format: "date" },
                      endsOn: { type: "string", format: "date" },
                    },
                  },
                },
                ...PAGE_PROPS,
              },
            },
            {
              total: 1,
              page: 1,
              pageSize: 10,
              hasMore: false,
              items: [
                {
                  id: "7d2c1b0a-0000-4000-8000-000000000001",
                  type: "partner",
                  title: "&deli",
                  image: "https://media.tamelite.com/promotions/2026/10/promo-large.webp",
                  imageMedium: "https://media.tamelite.com/promotions/2026/10/promo-medium.webp",
                  partnerId: "49890625-9be9-490d-a8e3-7e16137ee908",
                  partnerName: "&deli",
                  partnerLogo: "https://media.tamelite.com/partners/2026/09/logo-small.webp",
                  linkUrl: null,
                  startsOn: "2026-10-01",
                  endsOn: "2026-10-31",
                },
              ],
            },
          ),
        },
      },
    },
    "/api/v1/partners/new-brands": {
      get: {
        tags: ["Partners"],
        summary: "New brands",
        description:
          "The partners that joined TAM Elite most recently (the day they first became active), the newest first. Only active " +
          "partners in categories the app shows. `isNew`: joined in the last 30 days. Open one with `GET /partners/{id}`. 10 a page (`limit` is still accepted as `pageSize`).",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS],
        responses: {
          200: ok(
            "New brands",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      name: { type: "string" },
                      logo: { type: "string", nullable: true, description: "Logo URL" },
                      image: { type: "string", nullable: true, description: "Picture URL" },
                      category: { type: "string", nullable: true },
                      offerCount: { type: "integer" },
                      branchCount: { type: "integer" },
                      joinedAt: { type: "string", format: "date-time" },
                      isNew: { type: "boolean" },
                      isLocked: { type: "boolean" },
                      isLiked: { type: "boolean" },
                    },
                  },
                },
                ...PAGE_PROPS,
              },
            },
            {
              items: [
                {
                  id: "49890625-9be9-490d-a8e3-7e16137ee908",
                  name: "&deli",
                  logo: "https://media.tamelite.com/partners/2026/09/logo-small.webp",
                  image: null,
                  category: "Food & Beverages",
                  offerCount: 4,
                  branchCount: 2,
                  joinedAt: "2026-09-28T10:00:00.000Z",
                  isNew: true,
                  isLocked: false,
                  isLiked: false,
                },
              ],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/interests": {
      get: {
        tags: ["Categories"],
        summary: "Your Interests (home screen)",
        description:
          "The round pictures on the home screen: the most specific categories (sub-categories, or a main category without any) " +
          "that have offers now. Order: 1) `reason: \"yours\"`: what this member used most in the last 3 months (opened the category, " +
          "or partners, branches and offers in it), then most recently; 2) `\"popular\"`: when that's too few (new or quiet member), " +
          "what all members used most in the last 3 months; 3) `\"more\"`: the most offers now, then the dashboard order. In 2 and 3 " +
          "unlocked categories come first; locked ones have `isLocked` (show a lock). `personalized`: at least one is the member's own. " +
          "Show `image` (or `icon` / `iconSvg`) and `name`; open with `GET /categories/{id}/partners` or `/offers`. The member is the one " +
          "signed in (the Bearer token), never a parameter.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 20, default: 10 } }],
        responses: {
          200: ok(
            "Your Interests",
            {
              type: "object",
              properties: {
                personalized: { type: "boolean", description: "At least one is the member's own" },
                total: { type: "integer" },
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      name: { type: "string", example: "Steak" },
                      parentName: { type: "string", nullable: true, example: "Food & Beverages" },
                      image: { type: "string", nullable: true, description: "Picture URL (about 900 px wide); null: show icon / iconSvg" },
                      icon: { type: "string", example: "🥩" },
                      iconSvg: { type: "string", nullable: true },
                      offerCount: { type: "integer", example: 12 },
                      isLocked: { type: "boolean" },
                      reason: { type: "string", enum: ["yours", "popular", "more"] },
                    },
                  },
                },
              },
            },
            {
              personalized: true,
              total: 2,
              items: [
                { id: "5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f", name: "Steak", parentName: "Food & Beverages", image: "https://media.tamelite.com/categories/2026/10/steak-medium.webp", icon: "🥩", iconSvg: null, offerCount: 12, isLocked: false, reason: "yours" },
                { id: "6c4f1d2e-3e5b-4c7d-9f0a-1b2c3d4e5f60", name: "Sports", parentName: "Fun & Leisure", image: null, icon: "⚽", iconSvg: null, offerCount: 5, isLocked: true, reason: "popular" },
              ],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/for-you": {
      get: {
        tags: ["Categories"],
        summary: "For you: the member's most-used categories",
        description:
          "Up to 6 categories this member opens most (last 90 days), from any level, that their plan includes (never locked " +
          "ones), each with its `path` (e.g. Dining › Restaurants › Fine dining). Empty for a new member — hide the section then. " +
          "Show it on the home or categories screen, and call it again after the member comes back from a category.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "For you",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: { allOf: [{ $ref: "#/components/schemas/AppCategory" }, { type: "object", properties: { path: { type: "array", items: { type: "string" } } } }] },
                },
              },
            },
            {
              items: [
                {
                  ...CATEGORY_EXAMPLE,
                  id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
                  parentId: "7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f",
                  name: "Fine dining",
                  icon: "🍷",
                  iconKey: null,
                  iconSvg: null,
                  offerCount: 2,
                  opens: 12,
                  hasSubCategories: false,
                  subCategoryCount: 0,
                  path: ["Dining", "Restaurants", "Fine dining"],
                },
              ],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/{id}/offers": {
      get: {
        tags: ["Offers & My List"],
        summary: "A category's offers",
        description:
          "Call when the member opens a category (e.g. Food & Beverages): the offers available now in it **and every category under it**, " +
          "10 a page by default. `total` is the \"5 offers available\" count. In a category the member's plan doesn't include, " +
          "offers come with `isLocked: true`. The heart is `isLiked`; tap it to add (`POST /my-list`) or remove (`DELETE /my-list/{offerId}`).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...LIST_PARAMS],
        responses: {
          200: ok(
            "The offers",
            {
              type: "object",
              properties: {
                category: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, isLocked: { type: "boolean" } } },
                items: { type: "array", items: { $ref: "#/components/schemas/Offer" } },
                ...PAGE_PROPS,
              },
            },
            { category: { id: CATEGORY_EXAMPLE.id, name: "Food & Beverages", isLocked: false }, items: [OFFER_EXAMPLE], total: 5, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers/{id}/claim": {
      post: {
        tags: ["Redeem"],
        summary: "Redeem Offer: a one-time QR for this offer",
        description:
          "The member tapped **Redeem Offer**. Checks the offer is live, in the member's plan (`OFFER_LOCKED`) and not blocked after an " +
          "earlier redemption (`OFFER_ALREADY_REDEEMED`, with the date it's available again; the block per card type is set in the " +
          "dashboard, 1 month by default), then creates a claim. **Show `qr` as a QR code**: the partner's staff scan it in the " +
          "partner app and confirm. It works once, for 5 minutes (tap Redeem again for a new one; that replaces the old one). While " +
          "it's on screen, poll `GET /offers/claims/{idempotencyKey}` to show the \"Saved\" screen when it's redeemed. `branchId` / " +
          "**The branch**: the QR carries it, so the staff don't choose one. Send `branchId` (the branch the offer page shows); without " +
          "it, `latitude` / `longitude` pick the nearest; an offer at several branches with neither is `BRANCH_REQUIRED`. Send `X-Device-Id`, " +
          "`X-Platform`, `X-App-Version` as on every request: they're kept with the redemption.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody(
          {
            type: "object",
            properties: {
              branchId: { type: "string", format: "uuid", nullable: true },
              latitude: { type: "number", nullable: true },
              longitude: { type: "number", nullable: true },
            },
          },
          { branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f", latitude: 25.3705, longitude: 51.5512 },
        ),
        responses: {
          200: ok(
            "Claim started",
            {
              type: "object",
              properties: {
                qr: { type: "string", example: "TAMELITE-R:2b0f6c1e-8d4a-4b5e-9f3c-7a1d2e3f4a5b", description: "Show as a QR code" },
                idempotencyKey: { type: "string", format: "uuid", description: "For GET /offers/claims/{idempotencyKey}" },
                expiresAt: { type: "string", format: "date-time" },
                expiresInSeconds: { type: "integer", example: 300 },
                offerId: { type: "string", format: "uuid" },
                offerTitle: { type: "string" },
                savings: { type: "number", nullable: true },
                currency: { type: "string" },
                partnerId: { type: "string", format: "uuid" },
                partnerName: { type: "string" },
                branchId: { type: "string", format: "uuid", nullable: true, description: "Where it will be used (the QR carries it)" },
                branchName: { type: "string", nullable: true },
              },
            },
            {
              qr: "TAMELITE-R:2b0f6c1e-8d4a-4b5e-9f3c-7a1d2e3f4a5b",
              idempotencyKey: "2b0f6c1e-8d4a-4b5e-9f3c-7a1d2e3f4a5b",
              expiresAt: "2026-10-03T12:05:00.000Z",
              expiresInSeconds: 300,
              offerId: "4f1c2b3a-0000-4000-8000-000000000001",
              offerTitle: "Buy 1 get 1 latte",
              savings: 20,
              currency: "QAR",
              partnerId: "49890625-9be9-490d-a8e3-7e16137ee908",
              partnerName: "&deli",
              branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
              branchName: "Al Jazi Gardens",
            },
          ),
          400: errors(400, [
            ["OFFER_NOT_FOUND", "Not available"],
            ["OFFER_LOCKED", "Not in the member's plan"],
            ["OFFER_ALREADY_REDEEMED", "Redeemed in the last month (the message has the date)"],
            ["BRANCH_REQUIRED", "Several branches: send branchId or latitude / longitude"],
            ["BRANCH_NOT_FOUND", "The offer can't be used at this branch"],
            ["TOO_MANY_ATTEMPTS", "Too many claims"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers/claims/{idempotencyKey}": {
      get: {
        tags: ["Redeem"],
        summary: "What happened to the QR on screen",
        description:
          "Poll it (every 2-3 seconds) while the app shows the offer's QR. `pending`: not scanned and confirmed yet; `redeemed`: show " +
          "the \"Saved\" screen from `redemption`; `expired`: 5 minutes passed or a newer QR replaced it (tap Redeem again).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "idempotencyKey", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok(
            "Status",
            {
              type: "object",
              properties: {
                status: { type: "string", enum: ["pending", "scanned", "redeemed", "expired", "void"], description: "scanned: the staff are confirming it now" },
                expiresAt: { type: "string", format: "date-time" },
                redemption: { allOf: [REDEMPTION], nullable: true },
              },
            },
            { status: "pending", expiresAt: "2026-10-03T12:05:00.000Z", redemption: null },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/card-qr": {
      get: {
        tags: ["Redeem"],
        summary: "The member's own QR (as on their card)",
        description:
          "Every member has one QR, printed on their physical card; show the same one in the app (e.g. on the digital card). The " +
          "partner's staff scan it in the partner app and pick the offer the member is using. When a card is lost, TAM Elite " +
          "replaces it: the old QR stops working and this returns the new one.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Card QR",
            { type: "object", properties: { qr: { type: "string" }, cardNumber: { type: "string", nullable: true }, issuedAt: { type: "string", format: "date-time" } } },
            { qr: "https://tamelite.com/m/802cbca0632d478e8fe93938896c1a2b", cardNumber: "901000000017", cardNumberDisplay: "9010 0000 0017", issuedAt: "2026-10-04T08:00:00.000Z" },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-app/auth/login": {
      post: {
        tags: ["Partner app"],
        summary: "Staff sign-in",
        description: "Email and password (made by the TAM Elite super admin). The access token lasts 15 minutes; refresh with the refresh token (7 days, a new one each time).",
        requestBody: jsonBody(
          { type: "object", required: ["email", "password"], properties: { email: { type: "string" }, password: { type: "string" } } },
          { email: "cashier@deli.qa", password: "Cashier#2026" },
        ),
        responses: {
          200: ok("Signed in", {
            type: "object",
            properties: { accessToken: { type: "string" }, refreshToken: { type: "string" }, expiresIn: { type: "integer" }, tokenType: { type: "string" }, user: PARTNER_USER_ME },
          }),
          400: errors(400, [["INVALID_CREDENTIALS", "Wrong email or password"], ["PARTNER_USER_INACTIVE", "Account switched off"], ["TOO_MANY_ATTEMPTS", "Too many tries"], VALIDATION]),
        },
      },
    },
    "/api/v1/partner-app/auth/refresh": {
      post: {
        tags: ["Partner app"],
        summary: "New tokens",
        description: "Use the refresh token once: it's replaced by the new one. Using an old one again signs that sign-in out everywhere (`TOKEN_INVALID`).",
        requestBody: jsonBody({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }, { refreshToken: "kq3V...the refresh token" }),
        responses: { 200: ok("New tokens", { type: "object", properties: { accessToken: { type: "string" }, refreshToken: { type: "string" }, expiresIn: { type: "integer" } } }), 401: errors(401, TOKEN_ERRORS) },
      },
    },
    "/api/v1/partner-app/auth/logout": {
      post: {
        tags: ["Partner app"],
        summary: "Sign out",
        requestBody: jsonBody({ type: "object", required: ["refreshToken"], properties: { refreshToken: { type: "string" } } }, { refreshToken: "kq3V...the refresh token" }),
        responses: { 200: ok("Signed out", { type: "object", properties: { signedOut: { type: "boolean" } } }) },
      },
    },
    "/api/v1/partner-app/me": {
      get: { tags: ["Partner app"], summary: "The signed-in staff member", security: [{ partnerAppAuth: [] }], responses: { 200: ok("Staff member", PARTNER_USER_ME), 401: errors(401, TOKEN_ERRORS) } },
    },
    "/api/v1/partner-app/branches": {
      get: {
        tags: ["Partner app"],
        summary: "Branches to choose from",
        description: "An account tied to one branch gets just that one. Otherwise let the staff member pick where they are, and send it as `branchId` when scanning.",
        security: [{ partnerAppAuth: [] }],
        responses: { 200: ok("Branches", { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, address: { type: "string" } } } } } }) },
      },
    },
    "/api/v1/partner-app/scan": {
      post: {
        tags: ["Partner app"],
        summary: "Scan a QR",
        description:
          "The partner app asks first **Card or App** (`mode`). **App**: no branch to choose, the QR carries the branch the member " +
          "chose (an account tied to another branch gets `QR_OTHER_BRANCH`). **Card**: then **which branch** (dropdown from " +
          "`GET /partner-app/branches`; an account tied to a branch has only that one). Then the camera; send the whole text of the " +
          "QR. A QR of the other kind is refused (`WRONG_QR_TYPE`). **App QR** (`kind: \"app\"`): the member chose the offer in their app; `offer` is it - " +
          "show it and confirm. **Card QR** (`kind: \"card\"`): the member's card; `offers` are your offers at this branch for them - " +
          "pick the one the member wants (only `canRedeem` ones). Then `POST /partner-app/redeem` within 5 minutes. Show `member` " +
          "(name, card number, card type) to check it's them. Refused scans answer an error and are kept too.\n\n" +
          "**One scan at a time per QR:** while a scan waits for Confirm, the same QR scanned on another phone (or account / branch) " +
          "is refused with `QR_IN_USE` (the message says where and for how many seconds). The same phone scanning it again gets the " +
          "same scan back (`resumed: true`). Cancel frees it at once (`POST /partner-app/scans/{scanId}/cancel`); otherwise it's free " +
          "after 5 minutes. **Send `X-Device-Id` and `X-Platform`** on scan, redeem and cancel: only the phone that scanned can confirm.",
        security: [{ partnerAppAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["mode", "qr"],
            properties: {
              mode: { type: "string", enum: ["card", "app"], description: "Chosen first: the member's card, or an offer QR in the member's app" },
              branchId: { type: "string", format: "uuid", nullable: true, description: "Card: chosen from the dropdown (GET /partner-app/branches). App: leave out (the QR carries the branch)" },
              qr: { type: "string", description: "The whole text of the scanned QR" },
            },
          },
          { mode: "card", branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f", qr: "https://tamelite.com/m/802cbca0632d478e8fe93938896c1a2b" },
        ),
        responses: {
          200: ok("Scanned", {
            type: "object",
            properties: {
              scanId: { type: "string", format: "uuid", description: "Send it to POST /partner-app/redeem" },
              mode: { type: "string", enum: ["app", "card"] },
              resumed: { type: "boolean", description: "This phone was already scanning this QR: the same scan is given back" },
              expiresAt: { type: "string", format: "date-time" },
              branchId: { type: "string", format: "uuid" },
              branchName: { type: "string" },
              memberName: { type: "string" },
              cardNumber: { type: "string", nullable: true },
              cardType: { type: "string", nullable: true },
              cardTypeName: { type: "string", nullable: true },
              offer: { allOf: [PARTNER_APP_OFFER], nullable: true, description: "App QR: the offer" },
              offers: { type: "array", items: PARTNER_APP_OFFER, description: "Card QR: your offers for this member" },
            },
          }),
          400: errors(400, [
            ["INVALID_QR", "Not a TAM Elite QR"],
            ["QR_REPLACED", "An old card (replaced)"],
            ["MEMBER_INACTIVE", "Membership not active"],
            ["CLAIM_EXPIRED", "App QR timed out"],
            ["CLAIM_ALREADY_USED", "App QR already used"],
            ["QR_OTHER_PARTNER", "Another partner's offer"],
            ["OFFER_NOT_FOUND", "Not available at this branch"],
            ["OFFER_LOCKED", "Not in the member's card"],
            ["OFFER_ALREADY_REDEEMED", "Used already (blocked for now)"],
            ["BRANCH_REQUIRED", "Send branchId"],
            ["PARTNER_INACTIVE", "Partner not active"],
            ["QR_IN_USE", "Being scanned on another phone right now"],
            ["WRONG_QR_TYPE", "A card QR scanned as App, or an app QR as Card"],
            ["QR_OTHER_BRANCH", "App QR for another branch"],
            ["BRANCH_NOT_FOUND", "Not one of this account's branches"],
            ["INVALID_DEVICE_HEADERS", "Send X-Device-Id and X-Platform"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-app/redeem": {
      post: {
        tags: ["Partner app"],
        summary: "Confirm the redemption",
        description: "Once per scan (a second tap is `SCAN_ALREADY_USED`, even at the same moment). Card QR: send the `offerId` picked. App QR: the offer is known. The member is then emailed a receipt in English and Arabic (saved amount, offer, partner · branch, time, reference, available-again date); members without an email are skipped, and a failed email never fails the redemption.",
        security: [{ partnerAppAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["scanId"], properties: { scanId: { type: "string", format: "uuid" }, offerId: { type: "string", format: "uuid", nullable: true } } },
          { scanId: "5c1d2e3f-0000-4000-8000-000000000009", offerId: "4f1c2b3a-0000-4000-8000-000000000001" },
        ),
        responses: {
          200: ok("Redeemed", PARTNER_APP_REDEMPTION),
          400: errors(400, [
            ["SCAN_ALREADY_USED", "Already confirmed"],
            ["SCAN_EXPIRED", "5 minutes passed: scan again"],
            ["SCAN_NOT_FOUND", "Scan again (or another phone's scan)"],
            ["SCAN_CANCELLED", "This scan was cancelled"],
            ["OFFER_REQUIRED", "Card QR: choose the offer"],
            ["OFFER_MISMATCH", "App QR is for another offer"],
            ["OFFER_ALREADY_REDEEMED", "Used already"],
            ["OFFER_LOCKED", "Not in the member's card"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-app/scans/{scanId}/cancel": {
      post: {
        tags: ["Partner app"],
        summary: "Cancel a scan",
        description: "The staff member tapped Cancel (wrong member, member changed their mind...): the QR can be scanned again at once. Only the phone that scanned it.",
        security: [{ partnerAppAuth: [] }],
        parameters: [{ name: "scanId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Cancelled", { type: "object", properties: { scanId: { type: "string" }, cancelled: { type: "boolean" } } }),
          400: errors(400, [["SCAN_ALREADY_USED", "Already confirmed"], ["SCAN_NOT_FOUND", "Not this phone's scan"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-app/redemptions": {
      get: {
        tags: ["Partner app"],
        summary: "Redemptions at this partner",
        description: "The latest first, with today's totals in `summary` (for the same branch filter). `branchId`: one branch only; an account tied to a branch always sees that branch.",
        security: [{ partnerAppAuth: [] }],
        parameters: [
          { name: "branchId", in: "query", required: false, schema: { type: "string", format: "uuid" }, description: "One branch (GET /partner-app/branches); empty: all" },
          ...PAGE_PARAMS,
          { name: "dateFrom", in: "query", required: false, schema: { type: "string", format: "date" } },
          { name: "dateTo", in: "query", required: false, schema: { type: "string", format: "date" } },
        ],
        responses: {
          200: ok("Redemptions", {
            type: "object",
            properties: {
              items: { type: "array", items: PARTNER_APP_REDEMPTION },
              ...PAGE_PROPS,
              summary: {
                type: "object",
                properties: {
                  redemptions: { type: "integer" },
                  membersSaved: { type: "number" },
                  today: { type: "integer" },
                  savedToday: { type: "number" },
                  scansToday: { type: "integer" },
                  currency: { type: "string" },
                },
              },
            },
          }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/redemptions": {
      get: {
        tags: ["Redeem"],
        summary: "The member's redeemed offers",
        description: "The latest first, 10 a page, with `totalSaved` (redeemed ones, not voided).",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS],
        responses: {
          200: ok("Redemptions", {
            type: "object",
            properties: { items: { type: "array", items: REDEMPTION }, ...PAGE_PROPS, totalSaved: { type: "number", example: 70 }, currency: { type: "string", example: "QAR" } },
          }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers/{id}": {
      get: {
        tags: ["Offers & My List"],
        summary: "One offer",
        description:
          "The offer page. **`branches[0]` is the branch the page shows** (the one in `branchId`, else the nearest with `lat` / `lng`, " +
          "else the first); the other branches follow. (Lists have a single `branch` instead.) " +
          "Header: `image`, `partner.name` — `branches[0].name`, `branches[0].address`, heart = `isLiked`. " +
          "**Call:** `branches[0].phone` / `branches[0].email` (the branch's, else the partner's). " +
          "**Menu:** `GET /offers/{id}/menu`. **Info:** every pin in `branches` on a map (google_maps_flutter), `directionsUrl`. " +
          "**Card:** \"Save approx. QR `savings`\", \"at `partner.name` — `branches[0].name`\", \"Valid until `validTo`\", Saved = `isLiked`. " +
          "**Details & Exclusions:** `terms` (a list of points). The partner's menu file: `partner.menu`. **Unlock Offer:** when `isLocked` (the member's card doesn't include it). " +
          "Send `branchId` to keep the branch the member tapped. An offer that ended or was paused: `success: false` with `OFFER_NOT_FOUND`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, BRANCH_PARAM, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The offer",
            {
              allOf: [
                { $ref: "#/components/schemas/Offer" },
                {
                  type: "object",
                  properties: {
                    description: { type: "string" },
                    terms: { type: "array", items: { type: "string" }, description: "Details & Exclusions: one point each (a bulleted list); [] when none" },
                    partner: {
                      type: "object",
                      description: "The card's partner plus `phone`, `email` and `menu` (its menu file, or null)",
                      properties: { menu: { allOf: [{ $ref: "#/components/schemas/MenuFile" }], nullable: true } },
                    },
                    validFrom: { type: "string", format: "date", nullable: true },
                    categoryPath: { type: "array", items: { type: "string" } },
                    branches: { type: "array", items: { $ref: "#/components/schemas/Branch" }, description: "Every branch; the first is the one shown" },
                    gallery: { type: "array", items: { $ref: "#/components/schemas/Picture" } },
                  },
                },
              ],
            },
            {
              ...OFFER_EXAMPLE,
              branch: undefined,
              partner: {
                ...OFFER_EXAMPLE.partner,
                phone: "+974 4444 0000",
                email: "hello@sushiminto.qa",
                menu: { type: "pdf", url: "https://media.tamelite.com/partners/2026/10/0b1c2d3e.pdf" },
              },
              description: "Unlimited sushi for two: buy one and the second is free.",
              terms: ["Dine-in only.", "Not valid on public holidays."],
              validFrom: "2026-10-01",
              categoryPath: ["Food & Beverages", "Restaurants"],
              branches: [
                OFFER_EXAMPLE.branch,
                {
                  id: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
                  name: "Place Vendôme",
                  address: "Lusail",
                  latitude: 25.4251,
                  longitude: 51.4903,
                  phone: "+974 4444 0000",
                  email: "hello@sushiminto.qa",
                  distanceKm: 9.8,
                  directionsUrl: "https://www.google.com/maps/search/?api=1&query=25.4251,51.4903",
                },
              ],
              gallery: [PICTURE_EXAMPLE],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers/{id}/menu": {
      get: {
        tags: ["Offers & My List"],
        summary: "The offer page's Menu: this offer first, then the place's others",
        description:
          "The opened offer first (`isOpened: true`), then the same partner's other offers that can be used at the same branch " +
          "(`branchId`, else the nearest with `lat` / `lng`, else the first). 10 a page by default; the opened offer counts as the first item. " +
          "`branch` is the branch the list is for.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, BRANCH_PARAM, ...PAGE_PARAMS, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The place's offers",
            {
              type: "object",
              properties: {
                branch: { allOf: [{ $ref: "#/components/schemas/Branch" }], nullable: true },
                items: {
                  type: "array",
                  items: { allOf: [{ $ref: "#/components/schemas/Offer" }, { type: "object", properties: { isOpened: { type: "boolean" } } }] },
                },
                ...PAGE_PROPS,
              },
            },
            {
              branch: OFFER_EXAMPLE.branch,
              items: [
                { ...OFFER_EXAMPLE, isOpened: true },
                { ...OFFER_EXAMPLE, id: "5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f", title: "20% off the bill", originalPrice: null, offerPrice: null, savings: null, isLiked: false, isOpened: false },
              ],
              total: 2,
              page: 1,
              pageSize: 10,
              hasMore: false,
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partners": {
      get: {
        tags: ["Partners"],
        summary: "Partners (places)",
        description:
          "Active partners, 10 a page. `categoryId`: the ones in that category or one of its sub-categories (the partner's " +
          "category, or one of its branches'). `search`: by name. With `lat` / `lng` the nearest come first (by their nearest " +
          "branch, with `distanceKm`), else by name. Each has only its nearest (or first) `branch`; open one for everything.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "categoryId", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          { name: "search", in: "query", required: false, schema: { type: "string" } },
          ...PAGE_PARAMS,
          ...NEAR_PARAMS, ...LIST_PARAMS, ],
        responses: {
          200: ok(
            "A page of partners",
            { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Partner" } }, ...OPTION_LISTS_SCHEMA, ...PAGE_PROPS } },
            { items: [PARTNER_EXAMPLE], sortOptions: SORT_OPTIONS_EXAMPLE, filterOptions: [{ key: "new", label: "New", selected: false }, { key: "openNow", label: "Open now", selected: false }], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partners/{id}": {
      get: {
        tags: ["Partners"],
        summary: "One partner: branches and offers",
        description:
          "Everything about a place: the Partner fields, every open `branches` (pins, contact, category; nearest first with " +
          "`lat` / `lng`) and its `offers` available now (Offer cards). An inactive partner: `success: false` with `PARTNER_NOT_FOUND`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The partner",
            {
              allOf: [
                { $ref: "#/components/schemas/Partner" },
                {
                  type: "object",
                  properties: {
                    description: { type: "string", description: "About the place; \"\" when not written" },
                    branches: { type: "array", items: { $ref: "#/components/schemas/Branch" } },
                    offers: { type: "array", items: { $ref: "#/components/schemas/Offer" } },
                  },
                },
              ],
            },
            { ...PARTNER_EXAMPLE, branch: undefined, branches: [OFFER_EXAMPLE.branch], offers: [OFFER_EXAMPLE] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/{id}/sub-categories": {
      get: {
        tags: ["Categories"],
        summary: "The sub-categories of a category",
        description: "Flow 2, step 2: the sub-categories directly under a category (the same list as `subCategories` in `GET /categories`).",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, CATEGORY_SORT_PARAM, ...PAGE_PARAMS],
        responses: {
          200: ok(
            "The category and its sub-categories",
            { type: "object", properties: { category: { $ref: "#/components/schemas/AppCategory" }, items: { type: "array", items: { $ref: "#/components/schemas/AppCategory" } }, ...PAGE_PROPS } },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/categories/{id}/partners": {
      get: {
        tags: ["Categories", "Partners"],
        summary: "The partners in a category (or sub-category)",
        description:
          "Flow step: category → partners. The partners whose category, or one of whose branches, is in this category or under it " +
          "(as `GET /partners?categoryId=`). Nearest first with `lat` / `lng`, else by name. `CATEGORY_NOT_FOUND` for an inactive category.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "search", in: "query", required: false, schema: { type: "string" } }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...LIST_PARAMS],
        responses: {
          200: ok(
            "The category and a page of its partners",
            { type: "object", properties: { category: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, path: { type: "array", items: { type: "string" } }, isLocked: { type: "boolean" } } }, items: { type: "array", items: { $ref: "#/components/schemas/Partner" } }, ...OPTION_LISTS_SCHEMA, ...PAGE_PROPS } },
            { category: { id: "5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f", name: "Cafés", path: ["Food & Beverages", "Cafés"], isLocked: false }, items: [PARTNER_EXAMPLE], sortOptions: SORT_OPTIONS_EXAMPLE, filterOptions: [{ key: "new", label: "New", selected: false }, { key: "openNow", label: "Open now", selected: false }], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partners/{id}/branches": {
      get: {
        tags: ["Partners", "Branches"],
        summary: "A partner's branches",
        description:
          "Flow step: partner → branches. Its open branches (nearest first with `lat` / `lng`), each with how many offers are there now. " +
          "Send the category the member came from as `categoryId` to list only the branches in it.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "categoryId", in: "query", required: false, schema: { type: "string", format: "uuid" }, description: "Only in this category (or sub-category) and under it: the one the member came from" }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...BRANCH_LIST_PARAMS],
        responses: {
          200: ok(
            "The partner and its branches",
            { type: "object", properties: { partner: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true } } }, items: { type: "array", items: { $ref: "#/components/schemas/BranchCard" } }, ...PAGE_PROPS, ...OPTION_LISTS_SCHEMA } },
            { partner: { id: PARTNER_EXAMPLE.id, name: PARTNER_EXAMPLE.name, logo: null }, items: [{ ...OFFER_EXAMPLE.branch, partner: { id: PARTNER_EXAMPLE.id, name: PARTNER_EXAMPLE.name, logo: null }, offerCount: 2, isLocked: false, availableOn: [], sortOptions: SORT_OPTIONS_EXAMPLE, filterOptions: [{ key: "openNow", label: "Open now", selected: false }] }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partners/{id}/offers": {
      get: {
        tags: ["Partners", "Offers & My List"],
        summary: "A partner's offers",
        description:
          "The partner's offers available now, 10 a page. `branchId`: only those valid at that branch (each card then shows it; " +
          "`BRANCH_NOT_FOUND` if it isn't one of its open branches). `categoryId`: only those in that category or under it.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, BRANCH_PARAM, { name: "categoryId", in: "query", required: false, schema: { type: "string", format: "uuid" }, description: "Only in this category (or sub-category) and under it: the one the member came from" }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...LIST_PARAMS],
        responses: {
          200: ok(
            "The partner and a page of its offers",
            { type: "object", properties: { partner: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" }, logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true } } }, items: { type: "array", items: { $ref: "#/components/schemas/Offer" } }, ...PAGE_PROPS } },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/branches": {
      get: {
        tags: ["Branches"],
        summary: "Every branch",
        description:
          "Every open branch, 10 a page (e.g. for a map). `categoryId`: in that category or under it; `search`: branch, partner or address. " +
          "Nearest first with `lat` / `lng`, else by partner.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "categoryId", in: "query", required: false, schema: { type: "string", format: "uuid" }, description: "Only in this category (or sub-category) and under it: the one the member came from" }, { name: "search", in: "query", required: false, schema: { type: "string" } }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...BRANCH_LIST_PARAMS],
        responses: {
          200: ok(
            "A page of branches",
            { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/BranchCard" } }, ...OPTION_LISTS_SCHEMA, ...PAGE_PROPS } },
            { items: [{ ...OFFER_EXAMPLE.branch, partner: { id: PARTNER_EXAMPLE.id, name: PARTNER_EXAMPLE.name, logo: null }, offerCount: 2, isLocked: false, availableOn: [], sortOptions: SORT_OPTIONS_EXAMPLE, filterOptions: [{ key: "openNow", label: "Open now", selected: false }] }], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/branches/{id}": {
      get: {
        tags: ["Branches"],
        summary: "One branch: the place page",
        description:
          "Everything the place page needs in one call (e.g. \"&deli - Al Jazi Gardens\"). Header: `image` (the partner's cover), `logo`, " +
          "`title` (partner - branch), `address`. **Call:** `call.phone` to dial, `call.phones` (every number, main first), `call.email`. " +
          "**Menu:** `menu` (`{ type: \"pdf\" | \"image\", url }`, the partner's menu; null = no menu). **Info:** `info` (address, pin, " +
          "`directionsUrl`, phones, email, `openingHours` Monday to Sunday with `isToday`, `isOpenNow`). **Available Offers:** `offers` " +
          "(offer cards, each showing this branch; open one with `GET /offers/{id}?branchId=`). **Description:** `description` (\"\" when not " +
          "written). The Branch fields are there too. A closed branch or inactive partner: `success: false` with `BRANCH_NOT_FOUND`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The branch",
            {
              allOf: [
                { $ref: "#/components/schemas/BranchCard" },
                {
                  type: "object",
                  properties: {
                    title: { type: "string", example: "&deli - Al Jazi Gardens", description: "Partner - branch" },
                    image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true, description: "The header picture (the partner's cover)" },
                    logo: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true },
                    call: {
                      type: "object",
                      description: "The Call button",
                      properties: {
                        phone: { type: "string", nullable: true, example: "+974 4400 1201", description: "The number to dial (main)" },
                        phones: { type: "array", items: { type: "string" }, example: ["+974 4400 1201", "+974 5500 1202"] },
                        email: { type: "string", nullable: true },
                      },
                    },
                    menu: { allOf: [{ $ref: "#/components/schemas/MenuFile" }], nullable: true, description: "The Menu button: the partner's menu file; null = no menu" },
                    info: {
                      type: "object",
                      description: "The Info button",
                      properties: {
                        address: { type: "string", example: "Al Anood Club House, Al Jazi Gardens, Doha, Qatar" },
                        latitude: { type: "number", nullable: true },
                        longitude: { type: "number", nullable: true },
                        directionsUrl: { type: "string", nullable: true },
                        distanceKm: { type: "number", nullable: true },
                        phone: { type: "string", nullable: true },
                        phones: { type: "array", items: { type: "string" } },
                        email: { type: "string", nullable: true },
                        openingHours: { type: "array", nullable: true, items: { type: "object" }, description: "Monday to Sunday, as in Branch" },
                        isOpenNow: { type: "boolean", nullable: true },
                      },
                    },
                    offers: { type: "array", items: { $ref: "#/components/schemas/Offer" }, description: "Available Offers at this branch" },
                    description: { type: "string", example: "Fresh, seasonal dishes and bakery favourites in a relaxed setting.", description: "About the place; \"\" when not written" },
                    partner: {
                      type: "object",
                      properties: {
                        image: { allOf: [{ $ref: "#/components/schemas/Picture" }], nullable: true },
                        menu: { allOf: [{ $ref: "#/components/schemas/MenuFile" }], nullable: true },
                        category: { allOf: [{ $ref: "#/components/schemas/CategoryRef" }], nullable: true },
                        phone: { type: "string", nullable: true },
                        email: { type: "string", nullable: true },
                      },
                    },
                  },
                },
              ],
            },
            {
              ...OFFER_EXAMPLE.branch,
              partner: { id: PARTNER_EXAMPLE.id, name: PARTNER_EXAMPLE.name, logo: PICTURE_EXAMPLE, image: PICTURE_EXAMPLE, menu: PLACE_PARTS_EXAMPLE.menu },
              offerCount: 3,
              isLocked: false,
              availableOn: [],
              ...PLACE_PARTS_EXAMPLE,
              offers: [OFFER_EXAMPLE],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/branches/{id}/offers": {
      get: {
        tags: ["Branches", "Offers & My List"],
        summary: "The offers at a branch, with the place page",
        description:
          "Flow step: branch → offers. The place page's parts at the top: `title`, `image`, `logo`, `address`, **`call`** (Call button), " +
          "**`menu`** (Menu button), **`info`** (Info button: address, pin, directions, numbers, Monday–Sunday hours, open now) and " +
          "**`description`**; `branch` is the branch itself (every Branch field, its partner, offer count); `items` are the offers available " +
          "there now, 10 a page, each showing this branch. Sort and filter with `sort`, `new`, `openNow`. Open one with `GET /offers/{id}?branchId=`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...LIST_PARAMS],
        responses: {
          200: ok(
            "The place page and a page of its offers",
            {
              type: "object",
              properties: {
                ...PLACE_PARTS_SCHEMA,
                branch: { $ref: "#/components/schemas/BranchCard" },
                items: { type: "array", items: { $ref: "#/components/schemas/Offer" } },
                ...PAGE_PROPS,
              },
            },
            {
              ...PLACE_PARTS_EXAMPLE,
              branch: { ...OFFER_EXAMPLE.branch, partner: { id: PARTNER_EXAMPLE.id, name: PARTNER_EXAMPLE.name, logo: null }, offerCount: 2, isLocked: false, availableOn: [] },
              items: [OFFER_EXAMPLE],
              total: 1,
              page: 1,
              pageSize: 10,
              hasMore: false,
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers": {
      get: {
        tags: ["Offers & My List"],
        summary: "Every offer",
        description: "Every offer available now, 10 a page, in the dashboard's order. `search`: offer title or partner name.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "search", in: "query", required: false, schema: { type: "string" } }, ...PAGE_PARAMS, ...NEAR_PARAMS, ...LIST_PARAMS],
        responses: {
          200: ok(
            "A page of offers",
            { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Offer" } }, ...PAGE_PROPS } },
            { items: [OFFER_EXAMPLE], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/search": {
      get: {
        tags: ["Search"],
        summary: "Search everything, get branches",
        description:
          "One search over everything, answered as **the branches it leads to**, 10 a page:\n\n" +
          "- a **branch**'s name or address (\"ezdan\" finds a branch at \"Ezdan Mall\")\n" +
          "- a **popular location** (mall, area, hotel): the branches in it\n" +
          "- a **partner**'s name: its branches\n" +
          "- a **category** or **sub-category**: the branches in it (a main category: everything under it)\n" +
          "- an **offer**'s title or description: the branches where it can be used\n\n" +
          "Each branch comes once, with `matchedBy` (branch | location | partner | category | offer) and `matchedText` (what matched). " +
          "Best first: the name starts with the words, then a word starts with them, then contains them; then a branch's own name before " +
          "its location, partner, category or offer; then the nearest (with `lat` / `lng`) or by name. Send `save=true` only when the member " +
          "pressed search or tapped a suggestion / trending chip (recent searches and trending); not while typing.\n\n" +
          "**Without `q`, with `type`:** the branches of one kind, nearest first with `lat` / `lng` (else by name): " +
          "`branches` every open branch; `categories` every branch with its main category; `subcategories` the branches in a " +
          "sub-category; `partners` every branch with its partner; `offers` the branches with a live offer (with the best one). " +
          "`matchedBy` / `matchedText` say which. **With `q`, `type` is ignored. Neither:** an empty page.",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "q", in: "query", required: false, schema: { type: "string", maxLength: 80 }, example: "place vendome", description: "The words searched; empty: `type` decides" },
          {
            name: "type",
            in: "query",
            required: false,
            schema: { type: "string", enum: ["categories", "subcategories", "partners", "branches", "offers"] },
            description: "Without q: the branches of this kind",
          },
          { name: "save", in: "query", required: false, schema: { type: "boolean" }, description: "true: save in recent searches" },
          { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1, default: 1 } },
          { name: "pageSize", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } },
          ...NEAR_PARAMS,
        ],
        responses: {
          200: ok(
            "Branches, one page",
            {
              type: "object",
              properties: {
                query: { type: "string" },
                type: { type: "string", nullable: true, description: "The type used (null when q was searched)" },
                items: {
                  type: "array",
                  items: {
                    allOf: [
                      FLAT_BRANCH,
                      {
                        type: "object",
                        properties: {
                          matchedBy: { type: "string", enum: ["branch", "location", "partner", "category", "offer"] },
                          matchedText: { type: "string", example: "Place Vendome" },
                        },
                      },
                    ],
                  },
                },
                ...PAGE_PROPS,
              },
            },
            {
              query: "place vendome",
              type: null,
              items: [{ ...FLAT_BRANCH_EXAMPLE, locationId: "0d7a8b9c-1e2f-4a3b-8c4d-5e6f7a8b9c0d", locationName: "Place Vendome", matchedBy: "location", matchedText: "Place Vendome" }],
              total: 1,
              page: 1,
              pageSize: 10,
              hasMore: false,
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/popular-locations": {
      get: {
        tags: ["Search"],
        summary: "Popular locations",
        description:
          "Places the super admin adds (malls, areas, hotels: Popular Locations in the dashboard). Only active ones with a branch that has " +
          "a live offer, the ones with the most branches first. Its branches: `GET /popular-locations/{id}/branches`.",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS],
        responses: {
          200: ok(
            "Popular locations, one page",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string", format: "uuid" },
                      name: { type: "string", example: "Place Vendome" },
                      image: { type: "string", nullable: true, description: "Picture URL (optional)" },
                      branchCount: { type: "integer", example: 12 },
                    },
                  },
                },
                ...PAGE_PROPS,
              },
            },
            { items: [{ id: "0d7a8b9c-1e2f-4a3b-8c4d-5e6f7a8b9c0d", name: "Place Vendome", image: null, branchCount: 12 }], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/popular-locations/{id}/branches": {
      get: {
        tags: ["Search"],
        summary: "Branches in a popular location",
        description: "The open branches (with a live offer) in one active popular location, the nearest first (with `lat` / `lng`), else by name. An inactive, empty or unknown one is `LOCATION_NOT_FOUND`.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...PAGE_PARAMS, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The location and its branches, one page",
            {
              type: "object",
              properties: {
                location: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } } },
                items: { type: "array", items: FLAT_BRANCH },
                ...PAGE_PROPS,
              },
            },
            { location: { id: "0d7a8b9c-1e2f-4a3b-8c4d-5e6f7a8b9c0d", name: "Place Vendome" }, items: [FLAT_BRANCH_EXAMPLE], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/search/home": {
      get: {
        tags: ["Search"],
        summary: "The Search screen in one call",
        description: "Recent searches, recently viewed branches and trending searches together (the same as the three calls below).",
        security: [{ bearerAuth: [] }],
        parameters: [...NEAR_PARAMS],
        responses: {
          200: ok(
            "The Search screen",
            {
              type: "object",
              properties: {
                recentSearches: { type: "array", items: { type: "object", properties: { id: { type: "string" }, query: { type: "string" }, searchedAt: { type: "string", format: "date-time" } } } },
                recentlyViewed: { type: "array", items: FLAT_BRANCH },
                trending: { type: "array", items: { type: "object", properties: { text: { type: "string" }, source: { type: "string", enum: ["searches", "categories"] } } } },
              },
            },
            {
              recentSearches: [{ id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", query: "westbay beach", searchedAt: "2026-10-01T12:20:00.000Z" }],
              recentlyViewed: [{ ...FLAT_BRANCH_EXAMPLE, viewedAt: "2026-10-01T12:25:00.000Z" }],
              trending: [{ text: "Buffet", source: "searches" }, { text: "The Pearl", source: "searches" }, { text: "Pizza", source: "categories" }],
            },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/search/recent": {
      get: {
        tags: ["Search"],
        summary: "Recent searches",
        description: "The member's last 10 saved searches (save=true), the latest first; the same search twice is one entry.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Recent searches",
            { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string" }, query: { type: "string" }, searchedAt: { type: "string", format: "date-time" } } } } } },
            { items: [{ id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", query: "westbay beach", searchedAt: "2026-10-01T12:20:00.000Z" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Search"],
        summary: "Clear All recent searches",
        description: "Hides every recent search (kept in the database, marked removed). Searching one again brings it back.",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("Cleared", { type: "object", properties: { removed: { type: "integer" } } }, { removed: 5 }), 401: errors(401, TOKEN_ERRORS) },
      },
    },
    "/api/v1/search/recent/{id}": {
      delete: {
        tags: ["Search"],
        summary: "Remove one recent search (the ×)",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Removed", { type: "object", properties: { removed: { type: "integer" } } }, { removed: 1 }),
          400: errors(400, [["SEARCH_NOT_FOUND", "Not in the member's recent searches"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/search/recently-viewed": {
      get: {
        tags: ["Search"],
        summary: "Recently viewed branches",
        description: "Branches the member opened in the last 3 months (the branch page, or an offer at it), the latest first (up to 10).",
        security: [{ bearerAuth: [] }],
        parameters: [...NEAR_PARAMS],
        responses: {
          200: ok(
            "Recently viewed",
            { type: "object", properties: { items: { type: "array", items: { allOf: [FLAT_BRANCH, { type: "object", properties: { viewedAt: { type: "string", format: "date-time" } } }] } } } },
            { items: [{ ...FLAT_BRANCH_EXAMPLE, viewedAt: "2026-10-01T12:25:00.000Z" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/search/trending": {
      get: {
        tags: ["Search"],
        summary: "Trending searches",
        description:
          "What members searched most in the last 14 days (by how many members; only searches that found something), topped up " +
          "with popular category names while there are few searches (`source`). Tapping one = `GET /search?q=<text>&save=true`.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Trending",
            { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { text: { type: "string" }, source: { type: "string", enum: ["searches", "categories"] } } } } } },
            { items: [{ text: "Buffet", source: "searches" }, { text: "The Pearl", source: "searches" }, { text: "Coffee", source: "categories" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/branches/nearby": {
      get: {
        tags: ["Search", "Branches"],
        summary: "Branches near you",
        description: "Open branches within `radiusKm` (default 15 km) of the member, the nearest first. `lat` / `lng` are required. `openNow=true`: only open now.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "lat", in: "query", required: true, schema: { type: "number", example: 25.2867 } }, { name: "lng", in: "query", required: true, schema: { type: "number", example: 51.5333 } }, RADIUS_PARAM, { name: "openNow", in: "query", required: false, schema: { type: "boolean" } }, ...PAGE_PARAMS],
        responses: {
          200: ok(
            "Branches near the member",
            { type: "object", properties: { items: { type: "array", items: FLAT_BRANCH }, ...NEAR_PAGE_PROPS } },
            { items: [FLAT_BRANCH_EXAMPLE], total: 1, page: 1, pageSize: 10, hasMore: false, radiusKm: 15 },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/offers/nearby": {
      get: {
        tags: ["Search", "Offers & My List"],
        summary: "Offers near you",
        description: "Offers available now at a branch within `radiusKm` (default 15 km) of the member, the nearest first (each with its nearest branch). `lat` / `lng` are required.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "lat", in: "query", required: true, schema: { type: "number", example: 25.2867 } }, { name: "lng", in: "query", required: true, schema: { type: "number", example: 51.5333 } }, RADIUS_PARAM, ...PAGE_PARAMS],
        responses: {
          200: ok(
            "Offers near the member",
            { type: "object", properties: { items: { type: "array", items: FLAT_OFFER }, ...NEAR_PAGE_PROPS } },
            { items: [FLAT_OFFER_EXAMPLE], total: 1, page: 1, pageSize: 10, hasMore: false, radiusKm: 15 },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/notifications/settings": {
      get: {
        tags: ["Notifications"],
        summary: "Notification settings (the switches)",
        description:
          "The switches of the app's Notifications settings: the types the super admin has on that members may turn off (New Deals & " +
          "Offers, Expiring Savings, Partner News...), in the member's language. Types members can't turn off (account, announcements) " +
          "and types the super admin switched off aren't listed. `enabled` is the member's choice, else the type's default.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The switches", { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { key: { type: "string", example: "new_offers" }, title: { type: "string", example: "New Deals & Offers" }, description: { type: "string" }, enabled: { type: "boolean" } } } } } }, {
              items: [
                { key: "new_offers", title: "New Deals & Offers", description: "Get notified when new offers match your interests.", enabled: true },
                { key: "expiring_savings", title: "Expiring Savings", description: "A reminder before your saved offers expire.", enabled: true },
                { key: "partner_news", title: "Partner News", description: "Updates from Tam Elite partners near you.", enabled: false },
              ],
            }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      patch: {
        tags: ["Notifications"],
        summary: "Turn one notification type on or off",
        description: "Saves the member's switch for one type; answers the whole list.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["key", "enabled"], properties: { key: { type: "string" }, enabled: { type: "boolean" } } },
          { key: "partner_news", enabled: true },
        ),
        responses: {
          200: ok("The switches", { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { key: { type: "string", example: "new_offers" }, title: { type: "string", example: "New Deals & Offers" }, description: { type: "string" }, enabled: { type: "boolean" } } } } } }, {
              items: [
                { key: "new_offers", title: "New Deals & Offers", description: "Get notified when new offers match your interests.", enabled: true },
                { key: "expiring_savings", title: "Expiring Savings", description: "A reminder before your saved offers expire.", enabled: true },
                { key: "partner_news", title: "Partner News", description: "Updates from Tam Elite partners near you.", enabled: false },
              ],
            }),
          400: errors(400, [["NOTIFICATION_TYPE_NOT_FOUND", "Not a switch members have (unknown, always sent, or switched off)"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/feedback": {
      post: {
        tags: ["Feedback"],
        summary: "Send feedback (no reply)",
        description:
          "One-way: report an issue, suggest an improvement or general feedback. Nothing comes back but `received`: show a thank-you. " +
          "The platform, app version, device and language come from the usual headers (X-Platform, X-App-Version, X-Device-Id, " +
          "Accept-Language). Up to 5 an hour.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["type", "message"],
            properties: {
              type: { type: "string", enum: ["issue", "improvement", "general"], description: "Report an issue / Suggest an improvement / General feedback" },
              message: { type: "string", minLength: 10, maxLength: 1000 },
            },
          },
          { type: "improvement", message: "It would be great to filter offers by distance." },
        ),
        responses: {
          200: ok("Received", { type: "object", properties: { id: { type: "string", format: "uuid" }, received: { type: "boolean", example: true } } }, { id: "3f0c1a9e-6b8d-4f57-9a43-1d2e5c7b8a90", received: true }),
          400: errors(400, [["VALIDATION_ERROR", "Missing type, or the message is under 10 or over 1000 characters"], TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support/categories": {
      get: {
        tags: ["Support tickets"],
        summary: "What a message can be about",
        description: "The topics for the \"What is it about?\" choice, in the member's language. Send `key` as `category`.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Topics",
            { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { key: { type: "string" }, name: { type: "string" } } } } } },
            { items: [{ key: "bug", name: "Something isn't working" }, { key: "payment", name: "Payment" }, { key: "suggestion", name: "Suggestion" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support/attachments": {
      post: {
        tags: ["Support tickets"],
        summary: "Upload a screenshot (before sending)",
        description:
          "`multipart/form-data` with `file` (JPG, PNG, HEIC or WebP, under 10 MB). Kept private. Send the returned `attachmentId` in " +
          "`attachmentIds` with the message (up to 3 per message). Links are signed and last 1 hour. Up to 30 uploads an hour.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { "multipart/form-data": { schema: { type: "object", required: ["file"], properties: { file: { type: "string", format: "binary" } } } } },
        },
        responses: {
          201: ok("Uploaded", FEEDBACK_ATTACHMENT, {
            attachmentId: "8cb095ec-f9b5-472c-98eb-ee550db3df87",
            url: "https://api.example.com/api/v1/support-files/8cb095ec-f9b5-472c-98eb-ee550db3df87/original?expires=1792000000&sig=…",
            previewUrl: "https://api.example.com/api/v1/support-files/8cb095ec-f9b5-472c-98eb-ee550db3df87/preview?expires=1792000000&sig=…",
            width: 900,
            height: 1600,
          }),
          400: errors(400, [["FILE_NOT_IMAGE", "Not a picture we can use"], ["FILE_TOO_LARGE", "Over 10 MB"], VALIDATION, TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support/tickets": {
      post: {
        tags: ["Support tickets"],
        summary: "Write to support (a new ticket)",
        description:
          "Each new issue is a new ticket (e.g. `FB-1048`); follow-ups on the same issue go to `POST /support/tickets/{id}/messages`. " +
          "The member gets an acknowledgement email (when they have an email). The support team answers in the dashboard: the reply " +
          "appears here, in the notifications inbox (kind `support_reply`, `data: { screen: \"support\", ticketId }`), by push " +
          "and by email. The member is the one signed in, never a field. Up to 10 new tickets a day.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["category", "subject", "message"],
            properties: {
              category: { type: "string", enum: ["bug", "payment", "account", "card", "offer", "partner", "suggestion", "complaint", "other"] },
              subject: { type: "string", minLength: 3, maxLength: 150 },
              message: { type: "string", maxLength: 5000 },
              attachmentIds: { type: "array", maxItems: 3, items: { type: "string", format: "uuid" }, description: "From POST /support/attachments" },
            },
          },
          { category: "payment", subject: "Unable to complete payment", message: "Payment fails every time I try to renew my card.", attachmentIds: [] },
        ),
        responses: {
          201: ok("The new ticket with its messages", FEEDBACK_TICKET_DETAIL, FEEDBACK_EXAMPLE),
          400: errors(400, [["ATTACHMENT_NOT_FOUND", "A picture id isn't the member's, or was already sent"], VALIDATION, TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      get: {
        tags: ["Support tickets"],
        summary: "My messages (tickets)",
        description: "The member's tickets, latest activity first. `unread`: tickets with a reply the member hasn't opened (a badge on \"My messages\").",
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: "page", in: "query", schema: { type: "integer", default: 1 } },
          { name: "pageSize", in: "query", schema: { type: "integer", default: 10, maximum: 100 } },
        ],
        responses: {
          200: ok("Tickets", {
            type: "object",
            properties: {
              items: { type: "array", items: FEEDBACK_TICKET },
              total: { type: "integer" },
              page: { type: "integer" },
              pageSize: { type: "integer" },
              hasMore: { type: "boolean" },
              unread: { type: "integer" },
            },
          }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support/tickets/{id}": {
      get: {
        tags: ["Support tickets"],
        summary: "One ticket and its conversation",
        description:
          "Opening it marks the team's replies read. `messages[].sender`: `member`, `team` or `system`, oldest first. " +
          "Picture links last 1 hour: load the ticket again for fresh ones.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("The ticket", FEEDBACK_TICKET_DETAIL, FEEDBACK_EXAMPLE),
          400: errors(400, [["FEEDBACK_NOT_FOUND", "Not one of the member's tickets"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/support/tickets/{id}/messages": {
      post: {
        tags: ["Support tickets"],
        summary: "Write again on a ticket",
        description:
          "A follow-up on the same issue (more details, an answer to the team, more pictures). Writing on a `resolved` ticket opens " +
          "it again; a `closed` one takes no more messages (`canReply: false`): send a new ticket instead.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["message"],
            properties: { message: { type: "string", maxLength: 5000 }, attachmentIds: { type: "array", maxItems: 3, items: { type: "string", format: "uuid" } } },
          },
          { message: "It shows error 402 at the last step.", attachmentIds: [] },
        ),
        responses: {
          201: ok("The ticket with its messages", FEEDBACK_TICKET_DETAIL),
          400: errors(400, [
            ["FEEDBACK_NOT_FOUND", "Not one of the member's tickets"],
            ["FEEDBACK_CLOSED", "Closed: send a new ticket"],
            ["ATTACHMENT_NOT_FOUND", "A picture id isn't valid"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-applications/categories": {
      get: {
        tags: ["Partners"],
        summary: "Apply to become a partner: the Category dropdown",
        description: "The main categories (active), for the form.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok(
            "Categories",
            { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } } } } } },
            { items: [{ id: "5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f", name: "Tours & Activities" }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/partner-applications": {
      post: {
        tags: ["Partners"],
        summary: "Apply to become a partner",
        description:
          "Sends the form; it waits for the super admin in the dashboard (Partner Applications), who approves or rejects it. The " +
          "member gets a notification with the decision. Up to 5 a day per member.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({
            type: "object",
            required: ["businessName", "categoryId", "locationsCount", "contactName", "phone", "email"],
            properties: {
              businessName: { type: "string", maxLength: 120 },
              categoryId: { type: "string", format: "uuid", description: "From GET /partner-applications/categories" },
              locationsCount: { type: "integer", minimum: 1, maximum: 1000 },
              contactName: { type: "string", maxLength: 100 },
              phone: { type: "string", example: "+974 5512 3344" },
              email: { type: "string", format: "email" },
              website: { type: "string", nullable: true, description: "Optional" },
              about: { type: "string", maxLength: 2000, description: "Optional: \"Tell us about your business\"" },
            },
          }, {
          businessName: "Vela Doha Marine",
          categoryId: "5b3f0c1e-2d4a-4b6c-8e9f-0a1b2c3d4e5f",
          locationsCount: 3,
          contactName: "Sara Ali",
          phone: "+974 5512 3344",
          email: "sara@vela.qa",
          website: "www.vela.qa",
          about: "Boat trips and marine experiences around Doha.",
        }),
        responses: {
          201: ok(
            "Sent",
            { type: "object", properties: { id: { type: "string", format: "uuid" }, status: { type: "string", enum: ["pending"] }, submittedAt: { type: "string", format: "date-time" } } },
            { id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", status: "pending", submittedAt: "2026-10-01T13:00:00.000Z" },
          ),
          400: errors(400, [["CATEGORY_NOT_FOUND", "Not one of the categories"], VALIDATION, TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      get: {
        tags: ["Partners"],
        summary: "My partner applications",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS],
        responses: {
          200: ok(
            "The member's applications, the latest first",
            {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      id: { type: "string" },
                      businessName: { type: "string" },
                      status: { type: "string", enum: ["pending", "approved", "rejected"] },
                      submittedAt: { type: "string", format: "date-time" },
                      decidedAt: { type: "string", format: "date-time", nullable: true },
                    },
                  },
                },
                ...PAGE_PROPS,
              },
            },
            { total: 1, page: 1, pageSize: 10, hasMore: false, items: [{ id: "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", businessName: "Vela Doha Marine", status: "pending", submittedAt: "2026-10-01T13:00:00.000Z", decidedAt: null }] },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list/partners": {
      get: {
        tags: ["Offers & My List"],
        summary: "My List: liked partners",
        description:
          "The partners the member liked that are active now, the last liked first, 10 a page. Inactive ones are left out " +
          "(the like is kept, so they come back if they're active again).",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS, ...NEAR_PARAMS],
        responses: {
          200: ok("Liked partners", { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Partner" } }, ...PAGE_PROPS } }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      post: {
        tags: ["Offers & My List"],
        summary: "Like a partner (the heart)",
        description: "Adds it to My List (only one the member can see now). Liking twice changes nothing.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["partnerId"], properties: { partnerId: { type: "string", format: "uuid" } } }, { partnerId: "49890625-9be9-490d-a8e3-7e16137ee908" }),
        responses: {
          200: ok("Liked", { type: "object", properties: { partnerId: { type: "string" }, isLiked: { type: "boolean" } } }, { partnerId: "49890625-9be9-490d-a8e3-7e16137ee908", isLiked: true }),
          400: errors(400, [["PARTNER_NOT_FOUND", "Not available"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list/partners/{partnerId}": {
      delete: {
        tags: ["Offers & My List"],
        summary: "Remove a partner from My List",
        description: "Marked removed (kept in the database). Works on any partner, so a heart tapped on an old screen still works.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "partnerId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Removed", { type: "object", properties: { partnerId: { type: "string" }, isLiked: { type: "boolean" } } }, { partnerId: "49890625-9be9-490d-a8e3-7e16137ee908", isLiked: false }),
          400: errors(400, [["PARTNER_NOT_FOUND", "Unknown"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list/branches": {
      get: {
        tags: ["Offers & My List"],
        summary: "My List: liked branches",
        description:
          "The branches the member liked that are open now, the last liked first, 10 a page. Inactive ones are left out " +
          "(the like is kept, so they come back if they're active again).",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS, ...NEAR_PARAMS],
        responses: {
          200: ok("Liked branches", { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/BranchCard" } }, ...PAGE_PROPS } }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      post: {
        tags: ["Offers & My List"],
        summary: "Like a branch (the heart)",
        description: "Adds it to My List (only one the member can see now). Liking twice changes nothing.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["branchId"], properties: { branchId: { type: "string", format: "uuid" } } }, { branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f" }),
        responses: {
          200: ok("Liked", { type: "object", properties: { branchId: { type: "string" }, isLiked: { type: "boolean" } } }, { branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f", isLiked: true }),
          400: errors(400, [["BRANCH_NOT_FOUND", "Not available"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list/branches/{branchId}": {
      delete: {
        tags: ["Offers & My List"],
        summary: "Remove a branch from My List",
        description: "Marked removed (kept in the database). Works on any branch, so a heart tapped on an old screen still works.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "branchId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Removed", { type: "object", properties: { branchId: { type: "string" }, isLiked: { type: "boolean" } } }, { branchId: "c2d3e4f5-6a7b-4c8d-9e0f-1a2b3c4d5e6f", isLiked: false }),
          400: errors(400, [["BRANCH_NOT_FOUND", "Unknown"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list": {
      get: {
        tags: ["Offers & My List"],
        summary: "My List (liked offers)",
        description:
          "The offers the member liked that are active now, the last liked first, 10 a page by default. " +
          "Offers that were turned off, ended, or whose partner or category is inactive are left out (the like is kept, so they come back if the offer does).",
        security: [{ bearerAuth: [] }],
        parameters: [...PAGE_PARAMS, ...NEAR_PARAMS],
        responses: {
          200: ok(
            "The liked offers",
            { type: "object", properties: { items: { type: "array", items: { $ref: "#/components/schemas/Offer" } }, ...PAGE_PROPS } },
            { items: [OFFER_EXAMPLE], total: 1, page: 1, pageSize: 10, hasMore: false },
          ),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      post: {
        tags: ["Offers & My List"],
        summary: "Like an offer (add to My List)",
        description: "The heart. Liking an offer that's already in the list changes nothing. Only offers available now can be added.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["offerId"], properties: { offerId: { type: "string", format: "uuid" } } }, { offerId: OFFER_EXAMPLE.id }),
        responses: {
          200: ok("In My List", { type: "object", properties: { offerId: { type: "string" }, isLiked: { type: "boolean" } } }, { offerId: OFFER_EXAMPLE.id, isLiked: true }),
          400: errors(400, [["OFFER_NOT_FOUND", "The offer ended, was paused, or doesn't exist"], VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/my-list/{offerId}": {
      delete: {
        tags: ["Offers & My List"],
        summary: "Remove an offer from My List",
        description: "Un-like (also works for offers that are no longer available). Removing one that isn't in the list changes nothing.",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "offerId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Removed", { type: "object", properties: { offerId: { type: "string" }, isLiked: { type: "boolean" } } }, { offerId: OFFER_EXAMPLE.id, isLiked: false }),
          400: errors(400, [["OFFER_NOT_FOUND", "No such offer"]]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/app/activity": {
      post: {
        tags: ["Categories"],
        summary: "Report what the member opened",
        description:
          "Call when the member opens a category (`{ type: \"category\", categoryId }`) or a screen of the app " +
          "(`{ type: \"screen\", screen: \"offers\" }` — short names: letters, numbers, `_ . -`). Server time is used. The same one " +
          "again within 10 seconds isn't counted twice (`recorded: false`). Up to 120 reports a minute per member.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["type"],
            properties: {
              type: { type: "string", enum: ["category", "screen"] },
              categoryId: { type: "string", format: "uuid", description: "When type is category" },
              screen: { type: "string", example: "offers", description: "When type is screen" },
            },
          },
          { type: "category", categoryId: "3f2c1a9e-7b1d-4c2e-9a4b-1c2d3e4f5a6b" },
        ),
        responses: {
          200: ok("Saved", { type: "object", properties: { recorded: { type: "boolean" } } }, { recorded: true }),
          400: errors(400, [["CATEGORY_NOT_FOUND", "No active category with this id"], VALIDATION, TOO_MANY]),
          401: errors(401, TOKEN_ERRORS),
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
            required: ["sessionId", "durationSeconds"],
            properties: {
              sessionId: { type: "string", minLength: 8, maxLength: 100 },
              startedAt: { type: "string", format: "date-time", description: "Optional and ignored: the server records when the session started (the phone's clock is never used)" },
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
    "/api/v1/subscription-plans": {
      get: {
        tags: ["Profile"],
        summary: "Subscription plans (every card type, with its details)",
        description:
          "**Every active card type**, the Free card too (`isFree: true`, no prices), in the request's language and display order. " +
          "Each has its prices per period (actual price, discount %, price to pay), its **benefits** (icon, title, detail), the main " +
          "**categories** it opens, and how long an offer stays blocked after use (`offerBlockText`). To choose: send `key` and a " +
          "`prices[].periodKey` to `POST /profile/membership` (or `/profile/membership/upgrade`). No sign-in needed.",
        responses: {
          200: ok(
            "Plans",
            {
              type: "array",
              items: {
                type: "object",
                properties: {
                  key: { type: "string", example: "premium" },
                  name: { type: "string", example: "Premium" },
                  tagline: { type: "string", example: "Full access, smarter savings" },
                  description: { type: "string" },
                  icon: { type: "string", example: "⭐", description: "An emoji" },
                  cardColor: { type: "string", example: "#11718C" },
                  isPopular: { type: "boolean" },
                  priority: { type: "integer", example: 2, description: "Which card is higher (1 = the highest, set by the super admin). Offer upgrades only to cards with a smaller number than the member's." },
                  fromPrice: { type: "number", example: 99, description: "Lowest price to pay across its periods, QAR" },
                  prices: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        periodKey: { type: "string", example: "1_year" },
                        periodName: { type: "string", example: "1 year" },
                        months: { type: "integer", nullable: true, example: 12 },
                        price: { type: "number", example: 1188, description: "Actual price, QAR" },
                        discountPercent: { type: "number", example: 10 },
                        finalPrice: { type: "number", example: 1069.2, description: "Price to pay, QAR" },
                      },
                    },
                  },
                  benefits: {
                    type: "array",
                    items: { type: "object", properties: { icon: { type: "string" }, title: { type: "string" }, detail: { type: "string" } } },
                  },
                  isFree: { type: "boolean" },
                  frontImageUrl: { type: "string", nullable: true, description: "The card's default front artwork" },
                  backImageUrl: { type: "string", nullable: true, description: "The card's default back artwork" },
                  frontOverlayUrl: { type: "string", nullable: true, description: "The card's fixed details (front), transparent: draw over the artwork" },
                  backOverlayUrl: { type: "string", nullable: true, description: "The card's fixed details (back), transparent: draw over the artwork" },
                  benefitCount: { type: "integer" },
                  categories: {
                    type: "array",
                    description: "The main categories this card opens",
                    items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, iconSvg: { type: "string", nullable: true } } },
                  },
                  offerBlockAmount: { type: "integer", example: 1, description: "0 = an offer can be used again straight away" },
                  offerBlockUnit: { type: "string", enum: ["day", "week", "month", "year"] },
                  offerBlockText: { type: "string", example: "Each offer once every 1 month" },
                },
              },
            },
            [
              {
                key: "premium",
                name: "Premium",
                tagline: "Full access, smarter savings",
                description: "",
                icon: "⭐",
                cardColor: "#11718C",
                isPopular: true,
                fromPrice: 99,
                prices: [
                  { periodKey: "1_month", periodName: "1 month", months: 1, price: 99, discountPercent: 0, finalPrice: 99 },
                  { periodKey: "1_year", periodName: "1 year", months: 12, price: 1188, discountPercent: 10, finalPrice: 1069.2 },
                ],
                benefits: [{ icon: "🍽️", title: "Dining discounts", detail: "Up to 25% at partner restaurants" }],
              },
            ],
          ),
        },
      },
    },
    // GET /api/v1/card-types: switched off for now (see src/app/api/v1/card-types/route.ts).
    // "/api/v1/card-types": {
    //   get: {
    //     tags: ["Auth"],
    //     summary: "Card types a member can choose when signing up",
    //     description:
    //       "Active card types in the request's language, in display order. Free cards (`isFree`) have no period (empty `periods`, never " +
    //       "expire); paid cards offer every " +
    //       "period. Send the chosen `key` (and a `periods[].key` for paid cards) to /auth/register or /auth/google.",
    //     responses: {
    //       200: ok(
    //         "Card types",
    //         {
    //           type: "array",
    //           items: {
    //             type: "object",
    //             properties: {
    //               key: { type: "string", example: "premium" },
    //               name: { type: "string", example: "Premium" },
    //               tagline: { type: "string", example: "Full access, smarter savings" },
    //               description: { type: "string" },
    //               icon: { type: "string", example: "⭐", description: "An emoji" },
    //               color: { type: "string", example: "#11718C", description: "The card's colour" },
    //               isPopular: { type: "boolean" },
    //               fromPrice: { type: "number", example: 99, description: "Lowest price to pay across its periods, QAR; 0 = free" },
    //               benefits: {
    //                 type: "array",
    //                 items: { type: "object", properties: { icon: { type: "string" }, title: { type: "string" }, detail: { type: "string" } } },
    //               },
    //               isFree: { type: "boolean" },
    //               periods: {
    //                 type: "array",
    //                 description: "The periods it's offered for (empty for free cards)",
    //                 items: {
    //                   type: "object",
    //                   properties: {
    //                     key: { type: "string", example: "1_year" },
    //                     label: { type: "string", example: "1 year" },
    //                     months: { type: "integer", nullable: true, example: 12, description: "null = never ends" },
    //                     price: { type: "number", example: 1188, description: "Actual price, QAR" },
    //                     discountPercent: { type: "number", example: 10 },
    //                     finalPrice: { type: "number", example: 1069.2, description: "Price to pay, QAR (price less the discount)" },
    //                   },
    //                 },
    //               },
    //             },
    //           },
    //         },
    //         [
    //           { key: "free", name: "Free", description: "", isFree: true, fromPrice: 0, periods: [] },
    //           {
    //             key: "premium",
    //             name: "Premium",
    //             description: "",
    //             isFree: false,
    //             fromPrice: 99,
    //             periods: [
    //               { key: "1_month", label: "1 month", months: 1, price: 99, discountPercent: 0, finalPrice: 99 },
    //               { key: "3_months", label: "3 months", months: 3, price: 297, discountPercent: 0, finalPrice: 297 },
    //               { key: "6_months", label: "6 months", months: 6, price: 594, discountPercent: 5, finalPrice: 564.3 },
    //               { key: "1_year", label: "1 year", months: 12, price: 1188, discountPercent: 10, finalPrice: 1069.2 },
    //             ],
    //           },
    //         ],
    //       ),
    //     },
    //   },
    // },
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
  body: "Your TAM Elite membership is active (card 9010 0000 0976), valid until 23 December 2026.",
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
  body: "Your TAM Elite membership is active (card 9010 0000 0976), valid until 23 December 2026.",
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
    "/api/v1/profile/card-design": {
      get: {
        tags: ["Card"],
        summary: "The member's card (both sides) and everything to draw it",
        description:
          "Call after sign-in, on a new phone, and when Membership opens. Each side is the member's photo framed by them (`crop`), " +
          "or null: show the card type's default artwork (`defaultFrontUrl` / `defaultBackUrl`). Draw the details on top: name, " +
          "number, valid thru, card type, and on the back the card QR (`qr`). Photo links are private and valid for 1 hour: " +
          "download them into the app's cache.",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("The card", {
        type: "object",
        properties: {
          front: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          back: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          defaultFrontUrl: { type: "string", nullable: true, description: "The card type's default front artwork (set in the dashboard)" },
          defaultBackUrl: { type: "string", nullable: true },
          holderName: { type: "string" },
          cardNumber: { type: "string", nullable: true, example: "901000000017" },
          cardNumberDisplay: { type: "string", nullable: true, example: "9010 0000 0017" },
          validThru: { type: "string", nullable: true, example: "12/26", description: "MM/YY; null without an end date" },
          cardType: { type: "string", nullable: true, example: "vip" },
          cardTypeName: { type: "string", nullable: true, example: "VIP" },
          qr: { type: "string", nullable: true, description: "The card QR for the back (the member's QR, never the card number)" },
          template: CARD_TEMPLATE,
          updatedAt: { type: "string", format: "date-time", nullable: true },
        },
      }), 401: errors(401, TOKEN_ERRORS) },
      },
      put: {
        tags: ["Card"],
        summary: "Save the card (both sides at once)",
        description:
          "\"Save Changes\": both sides together. A side with `{ photoId, crop }` shows that photo (uploaded first with " +
          "`POST /profile/card-design/photos`); null shows the default artwork. Only reframed (same photo)? Send the same `photoId` " +
          "with the new crop, no upload. A photo no longer used is kept, marked removed.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["front", "back"], properties: { front: {
                type: "object",
                nullable: true,
                required: ["photoId", "crop"],
                properties: {
                  photoId: { type: "string", format: "uuid" },
                  crop: {
                    type: "object",
                    description: "The visible part, as fractions (0-1) of the uploaded photo; the card's shape (816 : 514), ±2%",
                    properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } },
                  },
                },
              }, back: {
                type: "object",
                nullable: true,
                required: ["photoId", "crop"],
                properties: {
                  photoId: { type: "string", format: "uuid" },
                  crop: {
                    type: "object",
                    description: "The visible part, as fractions (0-1) of the uploaded photo; the card's shape (816 : 514), ±2%",
                    properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } },
                  },
                },
              } } },
          { front: { photoId: "8f2c1e3a-0000-4000-8000-000000000001", crop: { x: 0.12, y: 0.3, w: 0.55, h: 0.2311 } }, back: null },
        ),
        responses: {
          200: ok("Saved", {
        type: "object",
        properties: {
          front: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          back: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          defaultFrontUrl: { type: "string", nullable: true, description: "The card type's default front artwork (set in the dashboard)" },
          defaultBackUrl: { type: "string", nullable: true },
          holderName: { type: "string" },
          cardNumber: { type: "string", nullable: true, example: "901000000017" },
          cardNumberDisplay: { type: "string", nullable: true, example: "9010 0000 0017" },
          validThru: { type: "string", nullable: true, example: "12/26", description: "MM/YY; null without an end date" },
          cardType: { type: "string", nullable: true, example: "vip" },
          cardTypeName: { type: "string", nullable: true, example: "VIP" },
          qr: { type: "string", nullable: true, description: "The card QR for the back (the member's QR, never the card number)" },
          template: CARD_TEMPLATE,
          updatedAt: { type: "string", format: "date-time", nullable: true },
        },
      }),
          400: errors(400, [["CROP_INVALID", "Outside the photo, or not the card's shape"], ["PHOTO_NOT_FOUND", "Not this member's uploaded photo"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Card"],
        summary: "Reset the card (both sides back to the default)",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("Reset", {
        type: "object",
        properties: {
          front: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          back: {
            type: "object",
            nullable: true,
            description: "The member's photo on this side, or null: show the default artwork",
            properties: {
              photoId: { type: "string", format: "uuid" },
              url: { type: "string", description: "The photo (up to 3000 px), signed link valid 1 hour" },
              previewUrl: { type: "string", description: "Smaller copy (up to 1200 px), signed link valid 1 hour" },
              width: { type: "integer" },
              height: { type: "integer" },
              crop: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } },
              lowResolution: { type: "boolean", description: "Under ~1000 px across the visible part: may print blurry" },
            },
          },
          defaultFrontUrl: { type: "string", nullable: true, description: "The card type's default front artwork (set in the dashboard)" },
          defaultBackUrl: { type: "string", nullable: true },
          holderName: { type: "string" },
          cardNumber: { type: "string", nullable: true, example: "901000000017" },
          cardNumberDisplay: { type: "string", nullable: true, example: "9010 0000 0017" },
          validThru: { type: "string", nullable: true, example: "12/26", description: "MM/YY; null without an end date" },
          cardType: { type: "string", nullable: true, example: "vip" },
          cardTypeName: { type: "string", nullable: true, example: "VIP" },
          qr: { type: "string", nullable: true, description: "The card QR for the back (the member's QR, never the card number)" },
          template: CARD_TEMPLATE,
          updatedAt: { type: "string", format: "date-time", nullable: true },
        },
      }), 401: errors(401, TOKEN_ERRORS) },
      },
    },
    "/api/v1/profile/card-design/photos": {
      post: {
        tags: ["Card"],
        summary: "Upload a photo for the card",
        description:
          "`multipart/form-data`: `side` (front or back) and `file` (JPG, PNG, HEIC or WebP, under 10 MB; send the original, up to " +
          "about 3000 px). It's turned the right way up, its location data removed, and kept private. Uploading doesn't change the " +
          "card: save it with PUT /profile/card-design. Crops are fractions of the returned `width` / `height`.",
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: { type: "object", required: ["side", "file"], properties: { side: { type: "string", enum: ["front", "back"] }, file: { type: "string", format: "binary" } } },
            },
          },
        },
        responses: {
          201: ok("Uploaded", {
            type: "object",
            properties: {
              photoId: { type: "string", format: "uuid" },
              side: { type: "string", enum: ["front", "back"] },
              url: { type: "string" },
              previewUrl: { type: "string" },
              width: { type: "integer" },
              height: { type: "integer" },
            },
          }),
          400: errors(400, [["FILE_NOT_IMAGE", "Not a photo we can use"], ["FILE_TOO_LARGE", "Over 10 MB"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/membership/renew": {
      post: {
        tags: ["Profile"],
        summary: "Renew the membership",
        description:
          "The Renew button (show it when `membershipState.canRenew`). Renews the member's paid card (`membershipState.renewCardType`). " +
          "**While it runs:** only in its last 15 days (`membershipState.renewOpensOn`), and once: the new period starts the day after " +
          "it ends. **After it ended:** any time, from today. `membershipPeriod`: one of the card's `prices[].periodKey`; without it, " +
          "the same period as last time. Like choose and upgrade it's a **membership request** (`request` in the answer): until " +
          "a payment gateway is connected a paid card is refused (PAYMENT_UNAVAILABLE); then it waits for the payment, and no other request can be sent meanwhile.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", properties: { membershipPeriod: { type: "string" } } }, { membershipPeriod: "1_month" }),
        responses: {
          200: ok("The profile, with the renewed membership", { $ref: "#/components/schemas/Profile" }),
          400: errors(400, [
            ["NOTHING_TO_RENEW", "No paid membership yet: choose one (POST /profile/membership)"],
            ["PAYMENT_UNAVAILABLE", "A paid card, and no payment gateway is connected yet (the Free card still works)"],
            ["RENEWAL_NOT_OPEN", "More than 15 days left (the message has the date it opens)"],
            ["ALREADY_RENEWED", "The next period is already booked"],
            ["REQUEST_PENDING", "Another membership request is waiting for payment"],
            ["MEMBERSHIP_IS_LIFETIME", "Never ends"],
            ["CARD_TYPE_NOT_FOUND", "That card isn't offered any more"],
            ["MEMBERSHIP_PERIOD_NOT_OFFERED", "Not offered for that period"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/membership/request": {
      get: {
        tags: ["Profile"],
        summary: "The membership request waiting for payment",
        description:
          "Choose, upgrade and renew are membership requests with their price. Once payments are connected, a request waits for the " +
          "payment (30 minutes) and **no other can be sent** until it's paid, cancelled or expired (`REQUEST_PENDING`). " +
          "`request` is null when nothing is waiting.",
        security: [{ bearerAuth: [] }],
        responses: {
          200: ok("The request", {
            type: "object",
            properties: {
              request: {
                type: "object",
                nullable: true,
                properties: {
                  id: { type: "string", format: "uuid" },
                  kind: { type: "string", enum: ["choose", "upgrade", "renew"] },
                  cardType: { type: "string" },
                  period: { type: "string" },
                  amount: { type: "number", example: 199 },
                  currency: { type: "string", example: "QAR" },
                  status: { type: "string", enum: ["pending_payment", "completed", "cancelled", "expired", "failed"] },
                  startsOn: { type: "string", format: "date", nullable: true },
                  expiresAt: { type: "string", format: "date-time", nullable: true },
                  createdAt: { type: "string", format: "date-time" },
                },
              },
            },
          }),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Profile"],
        summary: "Cancel the request waiting for payment",
        security: [{ bearerAuth: [] }],
        responses: { 200: ok("Cancelled", { type: "object", properties: { request: { type: "object" } } }), 400: errors(400, [["NO_PENDING_REQUEST", "Nothing waiting"]]), 401: errors(401, TOKEN_ERRORS) },
      },
    },
    "/api/v1/profile/membership/cancel": {
      post: {
        tags: ["Profile"],
        summary: "Cancel the membership",
        description:
          "Back to the **Free** card at once: the paid membership ends today (no refund handling yet). Nothing is deleted: the history " +
          "keeps it with the note \"Membership cancelled by the member (was VIP, 1 month): <reason>\", shown in the dashboard. The " +
          "Free card can't be cancelled (`NO_MEMBERSHIP_TO_CANCEL`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["confirm"], properties: { confirm: { type: "boolean", enum: [true] }, reason: { type: "string", maxLength: 300 } } },
          { confirm: true, reason: "Too expensive" },
        ),
        responses: {
          200: ok("The profile, now on the Free card", { $ref: "#/components/schemas/Profile" }),
          400: errors(400, [["NO_MEMBERSHIP_TO_CANCEL", "Already on the Free card"], VALIDATION]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/membership/upgrade": {
      post: {
        tags: ["Profile"],
        summary: "Upgrade the membership",
        description:
          "A higher card type (e.g. Premium -> VIP; higher = a smaller `priority` number in GET /subscription-plans, 1 = the top card), starting **today** for the chosen period " +
          "(`membershipPeriod`, one of the card's `periods[].key`; without it, the same period as now when the new card offers it). " +
          "The current membership ends today, kept with the note \"Upgraded by the member from Premium to VIP\". A lower card is " +
          "`NOT_AN_UPGRADE` (to go back to Free, cancel). The member pays the **full price** of the new card; the days left on the " +
          "old card aren't carried over. It's a membership request (`request` in the answer): until a payment gateway is connected " +
          "a paid card is refused (PAYMENT_UNAVAILABLE).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["cardType"], properties: { cardType: { type: "string" }, membershipPeriod: { type: "string" } } },
          { cardType: "vip", membershipPeriod: "1_month" },
        ),
        responses: {
          200: ok("The profile with the new card", { $ref: "#/components/schemas/Profile" }),
          400: errors(400, [
            ["NOT_AN_UPGRADE", "Not higher than the current card"],
            ["PAYMENT_UNAVAILABLE", "A paid card, and no payment gateway is connected yet (the Free card still works)"],
            ["ALREADY_ON_THIS_CARD", "Already this card"],
            ["CARD_TYPE_NOT_FOUND", "Not available"],
            ["MEMBERSHIP_PERIOD_NOT_OFFERED", "This card isn't offered for that period"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/membership": {
      post: {
        tags: ["Profile"],
        summary: "Choose a membership (after sign-up)",
        description:
          "Members start on the **Free** card. Right after sign-up the app shows the memberships (GET /subscription-plans); the member picks " +
          "one — or skips, and nothing is called (they stay on Free). A paid card needs one of its `periods[].key`; the membership " +
          "starts today and is active right away (payment comes later), with a card number. Choosing is possible while the member is " +
          "on a free card; once they have a paid membership, changing it goes through TAM Elite (`MEMBERSHIP_ALREADY_CHOSEN`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["cardType"], properties: { ...CARD_CHOICE } }, { cardType: "premium", membershipPeriod: "1_year" }),
        responses: {
          200: ok("The updated profile (see `card` and `membership`)", { $ref: "#/components/schemas/Profile" }, profileExample),
          400: errors(400, [...CARD_ERRORS, ["MEMBERSHIP_ALREADY_CHOSEN", "Already has a paid membership: contact TAM Elite to change it"], ["PAYMENT_UNAVAILABLE", "A paid card, and no payment gateway is connected yet (the Free card still works)"], VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/phone": {
      post: {
        tags: ["Profile"],
        summary: "Add or change my mobile number: send a code",
        description:
          "Sends a 6-digit code (valid 1 minute) to the NEW number by SMS. Nothing changes until it's confirmed " +
          "with `POST /profile/phone/verify`. It must not belong to another member, nor be the current one (`CONTACT_UNCHANGED`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["phone"], properties: { phone: { type: "string" } } }, { phone: "+974 5512 3344" }),
        responses: {
          200: ok("Code sent", CODE_SENT, { ...codeSentExample, channel: "sms" }),
          400: errors(400, [
            ["PHONE_ALREADY_EXISTS", "Another member has it"],
            ["CONTACT_UNCHANGED", "It's already on the account"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/phone/verify": {
      post: {
        tags: ["Profile"],
        summary: "Confirm the new mobile number with its code",
        description: "The code sent to it; when right, it's saved on the account (verified) and the profile is returned.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["phone", "code"], properties: { phone: { type: "string" }, code: { type: "string", pattern: "^\\d{6}$" } } },
          { phone: "+974 5512 3344", code: "482913" },
        ),
        responses: {
          200: ok("The updated profile", { $ref: "#/components/schemas/Profile" }, profileExample),
          400: errors(400, [
            ["OTP_INVALID", "Wrong code (5 wrong tries erase it)"],
            ["OTP_EXPIRED", "The code's minute is up: request a new one"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/email": {
      post: {
        tags: ["Profile"],
        summary: "Add or change my email: send a code",
        description:
          "Sends a 6-digit code (valid 1 minute) to the NEW email. Nothing changes until it's confirmed " +
          "with `POST /profile/email/verify`. It must not belong to another member, nor be the current one (`CONTACT_UNCHANGED`).",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({ type: "object", required: ["email"], properties: { email: { type: "string" } } }, { email: "mona.new@example.com" }),
        responses: {
          200: ok("Code sent", CODE_SENT, { ...codeSentExample, channel: "email" }),
          400: errors(400, [
            ["EMAIL_ALREADY_EXISTS", "Another member has it"],
            ["CONTACT_UNCHANGED", "It's already on the account"],
            VALIDATION,
            TOO_MANY,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile/email/verify": {
      post: {
        tags: ["Profile"],
        summary: "Confirm the new email with its code",
        description: "The code sent to it; when right, it's saved on the account (verified) and the profile is returned.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          { type: "object", required: ["email", "code"], properties: { email: { type: "string" }, code: { type: "string", pattern: "^\\d{6}$" } } },
          { email: "mona.new@example.com", code: "482913" },
        ),
        responses: {
          200: ok("The updated profile", { $ref: "#/components/schemas/Profile" }, profileExample),
          400: errors(400, [
            ["OTP_INVALID", "Wrong code (5 wrong tries erase it)"],
            ["OTP_EXPIRED", "The code's minute is up: request a new one"],
            VALIDATION,
          ]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
    },
    "/api/v1/profile": {
      patch: {
        tags: ["Profile"],
        summary: "Update the name",
        description:
          "Changes the name right away. A new or changed **mobile number** (e.g. Google sign-ups adding theirs) or **email** is " +
          "confirmed with a code first: `POST /profile/phone` → `POST /profile/phone/verify` (or `/profile/email` → `/profile/email/verify`). " +
          "Sending a different `phone` here answers `PHONE_CHANGE_NEEDS_CODE`.",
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
          400: errors(400, [["PHONE_CHANGE_NEEDS_CODE", "A new number is confirmed with a code: POST /profile/phone"], VALIDATION, BAD_JSON]),
          401: errors(401, TOKEN_ERRORS),
        },
      },
      delete: {
        tags: ["Profile"],
        summary: "Delete my account",
        description:
          "Deletes the member's account (for the app's \"Delete account\" option). The status becomes `deleted`; nothing is erased: the " +
          "member can no longer sign in, every device is signed out and stops getting notifications, and the email / mobile " +
          "number can be used for a new account. Send `confirm: true`; accounts with a password must also send it (Google-only " +
          "accounts don't have one). Afterwards the app should delete its stored tokens and go to the sign-in screen.",
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(
          {
            type: "object",
            required: ["confirm"],
            properties: {
              confirm: { type: "boolean", enum: [true] },
              password: { type: "string", format: "password", description: "Required when the profile has `hasPassword: true`" },
              reason: { type: "string", maxLength: 500, description: "Optional: why they're leaving" },
            },
          },
          { confirm: true, password: "Secret123!", reason: "I don't use it any more" },
        ),
        responses: {
          200: ok("Account deleted", { type: "object", properties: { deleted: { type: "boolean", example: true } } }, { deleted: true }),
          400: errors(400, [
            ["PASSWORD_REQUIRED", "The account has a password: send it"],
            ["CURRENT_PASSWORD_INCORRECT", "Wrong password"],
            VALIDATION,
            BAD_JSON,
            TOO_MANY,
          ]),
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
const DEVICE_HEADERS = ["XAppVersion", "XPlatform", "XDeviceId"].map((name) => ({ $ref: `#/components/parameters/${name}` }));
const ACCEPT_LANGUAGE = { $ref: "#/components/parameters/AcceptLanguage" };
const UPDATE_REQUIRED: [string, string] = ["APP_UPDATE_REQUIRED", "This app version is below the minimum: show the update screen"];

type Response = { description: string; content?: { "application/json": { examples?: Record<string, { value: { code: string; message: string } }> } } };
type Operation = { parameters?: object[]; responses: Record<string, Response> };

/** The [code, message] pairs an errors() response lists. */
const codesOf = (response?: Response): [string, string][] =>
  Object.values(response?.content?.["application/json"].examples ?? {}).map(({ value }) => [value.code, value.message]);

for (const [path, operations] of Object.entries(openApiSpec.paths)) {
  for (const [method, operation] of Object.entries(operations) as [string, Operation][]) {
    const own = (operation.parameters ?? []).filter((p) => (p as { $ref?: string }).$ref !== ACCEPT_LANGUAGE.$ref);
    operation.parameters = [...own, ...DEVICE_HEADERS, ACCEPT_LANGUAGE];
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
