import type { Locale } from "@/config/constants";

// Everything the Mobile API says to the app, in English and Arabic (Accept-Language).

type Text = { en: string; ar: string };

/** Error messages by code. The app still branches on `code`; `message` is for display. */
const ERRORS: Record<string, Text> = {
  VALIDATION_ERROR: { en: "Some information is missing or invalid.", ar: "بعض المعلومات ناقصة أو غير صالحة." },
  INVALID_REQUEST: { en: "The request couldn't be read.", ar: "تعذّرت قراءة الطلب." },
  INVALID_EMAIL: { en: "Enter a valid email address.", ar: "أدخل بريدًا إلكترونيًا صحيحًا." },
  WEAK_PASSWORD: {
    en: "Use at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol.",
    ar: "استخدم 8 أحرف على الأقل تتضمن حرفًا كبيرًا وحرفًا صغيرًا ورقمًا ورمزًا.",
  },
  TOO_MANY_ATTEMPTS: { en: "Too many attempts. Please wait a few minutes and try again.", ar: "محاولات كثيرة. يرجى الانتظار بضع دقائق ثم المحاولة مجددًا." },
  AUTH_REQUIRED: { en: "Please sign in.", ar: "يرجى تسجيل الدخول." },
  TOKEN_INVALID: { en: "Your session is no longer valid. Please sign in again.", ar: "جلستك لم تعد صالحة. يرجى تسجيل الدخول مجددًا." },
  TOKEN_EXPIRED: { en: "Your session has expired.", ar: "انتهت صلاحية جلستك." },
  ACCOUNT_SUSPENDED: { en: "This account is suspended. Please contact support.", ar: "هذا الحساب موقوف. يرجى التواصل مع الدعم." },
  ACCOUNT_DEACTIVATED: { en: "This account has been deactivated. Please contact us.", ar: "تم إلغاء تفعيل هذا الحساب. يرجى التواصل معنا." },
  ACCOUNT_EXPIRED: { en: "Your membership has ended. Please contact us to renew it.", ar: "انتهت عضويتك. يرجى التواصل معنا لتجديدها." },
  ACCOUNT_DELETED: { en: "This account was deleted.", ar: "تم حذف هذا الحساب." },
  ACCOUNT_NOT_ACTIVE: { en: "This account isn't active yet. Please contact us.", ar: "هذا الحساب غير نشط بعد. يرجى التواصل معنا." },
  CATEGORY_NOT_FOUND: { en: "This category isn't available.", ar: "هذه الفئة غير متاحة." },
  OFFER_NOT_FOUND: { en: "This offer isn't available anymore.", ar: "هذا العرض لم يعد متاحًا." },
  PARTNER_NOT_FOUND: { en: "This place isn't available anymore.", ar: "هذا المكان لم يعد متاحًا." },
  NOTIFICATION_TYPE_NOT_FOUND: { en: "This notification setting isn't available.", ar: "إعداد الإشعارات هذا غير متاح." },
  SEARCH_NOT_FOUND: { en: "This search isn't in your recent searches.", ar: "هذا البحث غير موجود في عمليات البحث الأخيرة." },
  BRANCH_NOT_FOUND: { en: "This branch isn't available anymore.", ar: "هذا الفرع لم يعد متاحًا." },
  CARD_TYPE_REQUIRED: { en: "Choose a card type to finish signing up.", ar: "اختر نوع البطاقة لإكمال التسجيل." },
  MEMBERSHIP_ALREADY_CHOSEN: {
    en: "You already have a membership. To change it, upgrade it.",
    ar: "لديك عضوية بالفعل. لتغييرها قم بترقيتها.",
  },
  REQUEST_PENDING: {
    en: "You already have a membership request waiting for payment. Finish or cancel it first.",
    ar: "لديك طلب عضوية بانتظار الدفع. أكمله أو ألغه أولًا.",
  },
  NO_PENDING_REQUEST: { en: "There's no membership request waiting for payment.", ar: "لا يوجد طلب عضوية بانتظار الدفع." },
  ALREADY_RENEWED: { en: "Your next membership period is already booked.", ar: "فترة عضويتك التالية محجوزة بالفعل." },
  NOTHING_TO_RENEW: { en: "You don't have a membership to renew yet. Choose one.", ar: "ليس لديك عضوية لتجديدها بعد. اختر واحدة." },
  MEMBERSHIP_IS_LIFETIME: { en: "Your membership never ends: there's nothing to renew.", ar: "عضويتك لا تنتهي: لا يوجد ما يمكن تجديده." },
  NOT_AN_UPGRADE: {
    en: "Choose a higher card than your current one. To go back to the Free card, cancel your membership.",
    ar: "اختر بطاقة أعلى من بطاقتك الحالية. للعودة إلى البطاقة المجانية ألغِ عضويتك.",
  },
  ALREADY_ON_THIS_CARD: { en: "You already have this card.", ar: "لديك هذه البطاقة بالفعل." },
  NO_MEMBERSHIP_TO_CANCEL: { en: "You're on the Free card: there's no membership to cancel.", ar: "أنت على البطاقة المجانية: لا توجد عضوية لإلغائها." },
  CARD_TYPE_NOT_FOUND: { en: "This card type isn't available.", ar: "نوع البطاقة هذا غير متاح." },
  MEMBERSHIP_PERIOD_REQUIRED: { en: "Choose a membership period for this card.", ar: "اختر مدة العضوية لهذه البطاقة." },
  EMAIL_ALREADY_EXISTS: { en: "An account with this email already exists.", ar: "يوجد حساب بهذا البريد الإلكتروني." },
  PHONE_ALREADY_EXISTS: { en: "An account with this mobile number already exists.", ar: "يوجد حساب برقم الجوال هذا." },
  PAYMENT_UNAVAILABLE: {
    en: "Payments aren't available right now, so paid memberships can't be started yet. Please try again later.",
    ar: "الدفع غير متاح حاليًا، لذا لا يمكن بدء العضويات المدفوعة بعد. يرجى المحاولة لاحقًا.",
  },
  CONTACT_UNCHANGED: { en: "This is already on your account.", ar: "هذا موجود في حسابك بالفعل." },
  PHONE_CHANGE_NEEDS_CODE: { en: "Confirm the new mobile number with the code sent to it.", ar: "أكّد رقم الجوال الجديد بالرمز المرسل إليه." },
  INVALID_CREDENTIALS: {
    en: "Invalid credentials. Please check your details and try again.",
    ar: "بيانات غير صحيحة. يرجى التحقق من بياناتك والمحاولة مرة أخرى.",
  },
  EMAIL_OR_PHONE_REQUIRED: { en: "Enter either an email or a mobile number.", ar: "أدخل البريد الإلكتروني أو رقم الجوال." },
  OTP_INVALID: { en: "The code is wrong. Check it, or request a new one.", ar: "الرمز غير صحيح. تحقّق منه أو اطلب رمزًا جديدًا." },
  INVALID_TWO_FACTOR_CODE: {
    en: "The code is wrong. Check your authenticator app and try again.",
    ar: "الرمز غير صحيح. تحقّق من تطبيق المصادقة وحاول مرة أخرى.",
  },
  TWO_FACTOR_CHALLENGE_EXPIRED: { en: "This sign-in has expired. Please sign in again.", ar: "انتهت صلاحية تسجيل الدخول هذا. يرجى تسجيل الدخول مرة أخرى." },
  TWO_FACTOR_ALREADY_ENABLED: { en: "Two-factor authentication is already on.", ar: "المصادقة الثنائية مفعّلة بالفعل." },
  TWO_FACTOR_NOT_ENABLED: { en: "Two-factor authentication is off.", ar: "المصادقة الثنائية غير مفعّلة." },
  TWO_FACTOR_UNAVAILABLE: { en: "Two-factor authentication isn't available right now.", ar: "المصادقة الثنائية غير متاحة حاليًا." },
  OTP_EXPIRED: { en: "The OTP has expired. Please try again.", ar: "انتهت صلاحية رمز التحقق. يرجى المحاولة مرة أخرى." },
  OTP_RESEND_TOO_SOON: { en: "Please wait a moment before asking for a new code.", ar: "يرجى الانتظار قليلًا قبل طلب رمز جديد." },
  OTP_DELIVERY_UNAVAILABLE: {
    en: "We can't send codes this way right now. Try your email instead.",
    ar: "لا يمكننا إرسال الرموز بهذه الطريقة حاليًا. جرّب بريدك الإلكتروني.",
  },
  OTP_DELIVERY_FAILED: { en: "The code couldn't be sent. Please try again.", ar: "تعذّر إرسال الرمز. يرجى المحاولة مجددًا." },
  REFRESH_TOKEN_INVALID: { en: "Please sign in again.", ar: "يرجى تسجيل الدخول مجددًا." },
  REFRESH_TOKEN_EXPIRED: { en: "Your session has expired. Please sign in again.", ar: "انتهت جلستك. يرجى تسجيل الدخول مجددًا." },
  REFRESH_TOKEN_REUSED: { en: "For your security, please sign in again.", ar: "لحمايتك، يرجى تسجيل الدخول مجددًا." },
  GOOGLE_SIGN_IN_DISABLED: { en: "Google sign-in isn't available right now.", ar: "تسجيل الدخول عبر Google غير متاح حاليًا." },
  GOOGLE_TOKEN_INVALID: { en: "Google sign-in failed. Please try again.", ar: "فشل تسجيل الدخول عبر Google. يرجى المحاولة مجددًا." },
  GOOGLE_EMAIL_NOT_VERIFIED: { en: "This Google account's email isn't verified.", ar: "البريد الإلكتروني لحساب Google هذا غير مُوثّق." },
  GOOGLE_ACCOUNT_MISMATCH: { en: "This email is linked to a different Google account.", ar: "هذا البريد الإلكتروني مرتبط بحساب Google آخر." },
  APPLE_SIGN_IN_DISABLED: { en: "Sign in with Apple isn't available right now.", ar: "تسجيل الدخول عبر Apple غير متاح حاليًا." },
  APPLE_TOKEN_INVALID: { en: "Sign in with Apple failed. Please try again.", ar: "فشل تسجيل الدخول عبر Apple. يرجى المحاولة مجددًا." },
  APPLE_ACCOUNT_MISMATCH: { en: "This email is linked to a different Apple ID.", ar: "هذا البريد الإلكتروني مرتبط بحساب Apple آخر." },
  APPLE_EMAIL_REQUIRED: {
    en: "Apple didn't share an email. In your iPhone's Settings, remove TAM Elite from Sign in with Apple, then try again.",
    ar: "لم تشارك Apple بريدًا إلكترونيًا. من إعدادات iPhone أزل TAM Elite من تسجيل الدخول عبر Apple ثم حاول مجددًا.",
  },
  RESET_CODE_INVALID: { en: "The code is wrong or has expired. Request a new one.", ar: "الرمز غير صحيح أو منتهي الصلاحية. اطلب رمزًا جديدًا." },
  NO_PASSWORD_SET: {
    en: "This account has no password yet. Use \"Forgot password\" to set one.",
    ar: "لا توجد كلمة مرور لهذا الحساب بعد. استخدم «نسيت كلمة المرور» لتعيينها.",
  },
  PASSWORD_REQUIRED: { en: "Enter your password to continue.", ar: "أدخل كلمة المرور للمتابعة." },
  CURRENT_PASSWORD_INCORRECT: { en: "Current password is incorrect.", ar: "كلمة المرور الحالية غير صحيحة." },
  PASSWORD_UNCHANGED: { en: "The new password must be different from the current one.", ar: "يجب أن تختلف كلمة المرور الجديدة عن الحالية." },
  MEMBER_NOT_FOUND: { en: "Account not found.", ar: "الحساب غير موجود." },
  INVALID_DEVICE_HEADERS: { en: "Device information is missing.", ar: "معلومات الجهاز ناقصة." },
  NOTIFICATION_NOT_FOUND: { en: "Notification not found.", ar: "الإشعار غير موجود." },
  APP_UPDATE_REQUIRED: {
    en: "A new version of the app is required. Please update to continue.",
    ar: "يلزم إصدار جديد من التطبيق. يرجى التحديث للمتابعة.",
  },
  ROUTE_NOT_FOUND: { en: "This feature isn't available.", ar: "هذه الميزة غير متاحة." },
  NOT_FOUND: { en: "Not found.", ar: "غير موجود." },
  INTERNAL_SERVER_ERROR: { en: "Something went wrong. Please try again.", ar: "حدث خطأ ما. يرجى المحاولة مجددًا." },
};

/** Field names for validation messages. */
const FIELDS: Record<string, Text> = {
  name: { en: "Name", ar: "الاسم" },
  email: { en: "Email", ar: "البريد الإلكتروني" },
  phone: { en: "Mobile number", ar: "رقم الجوال" },
  password: { en: "Password", ar: "كلمة المرور" },
  newPassword: { en: "New password", ar: "كلمة المرور الجديدة" },
  currentPassword: { en: "Current password", ar: "كلمة المرور الحالية" },
  code: { en: "Code", ar: "الرمز" },
  idToken: { en: "Google token", ar: "رمز Google" },
  refreshToken: { en: "Refresh token", ar: "رمز التحديث" },
  fcmToken: { en: "FCM token", ar: "رمز FCM" },
  deviceName: { en: "Device name", ar: "اسم الجهاز" },
  appSignature: { en: "App signature", ar: "توقيع التطبيق" },
  cardType: { en: "Card type", ar: "نوع البطاقة" },
  membershipPeriod: { en: "Membership period", ar: "مدة العضوية" },
  page: { en: "Page", ar: "الصفحة" },
  pageSize: { en: "Page size", ar: "حجم الصفحة" },
  message: { en: "Message", ar: "الرسالة" },
};

/** Messages for successful answers that carry one (two-factor authentication). */
const SUCCESS: Record<string, Text> = {
  TWO_FACTOR_REQUIRED: { en: "Enter the code from your authenticator app.", ar: "أدخل الرمز من تطبيق المصادقة." },
  TWO_FACTOR_SETUP: { en: "Scan the QR code with your authenticator app.", ar: "امسح رمز QR باستخدام تطبيق المصادقة." },
  TWO_FACTOR_ENABLED: { en: "Two-factor authentication is on.", ar: "تم تفعيل المصادقة الثنائية." },
  TWO_FACTOR_DISABLED: { en: "Two-factor authentication is off.", ar: "تم إيقاف المصادقة الثنائية." },
  SIGNED_IN: { en: "Signed in.", ar: "تم تسجيل الدخول." },
};

export const successMessage = (key: keyof typeof SUCCESS, locale: Locale) => SUCCESS[key][locale];

/**
 * The message for an error code in the member's language. Validation errors name the field:
 * "Mobile number: Invalid phone number" / "رقم الجوال: قيمة غير صالحة".
 */
export function errorMessage(code: string, locale: Locale, fallback: string, validation?: { field?: string; missing?: boolean }) {
  if (code === "VALIDATION_ERROR" && validation?.field) {
    const field = FIELDS[validation.field]?.[locale] ?? validation.field;
    if (locale === "ar") return `${field}: ${validation.missing ? "مطلوب" : "قيمة غير صالحة"}`;
    return `${field}: ${validation.missing ? "Required" : fallback.replace(/^[^:]+:\s*/, "")}`;
  }
  return ERRORS[code]?.[locale] ?? fallback;
}

// ---------------------------------------------------------------- labels for values in the data

const LABELS: Record<string, Record<string, Text>> = {
  status: {
    waiting: { en: "Waiting for a card", ar: "بانتظار البطاقة" },
    active: { en: "Active", ar: "نشط" },
    suspended: { en: "Suspended", ar: "موقوف" },
    expired: { en: "Expired", ar: "منتهية" },
    deactivated: { en: "Deactivated", ar: "غير مفعّل" },
    deleted: { en: "Deleted", ar: "محذوف" },
  },
  source: {
    mobile_app: { en: "Signed up in the app", ar: "التسجيل عبر التطبيق" },
    admin_request: { en: "Added by TAM Elite", ar: "أُضيف من قبل TAM Elite" },
  },
  period: {
    "1_month": { en: "1 month", ar: "شهر واحد" },
    "3_months": { en: "3 months", ar: "3 أشهر" },
    "1_year": { en: "1 year", ar: "سنة واحدة" },
    lifetime: { en: "Lifetime", ar: "مدى الحياة" },
    none: { en: "No period", ar: "بدون مدة" },
  },
};

/** "active" -> "Active" / "نشط". Unknown values come back as they are. */
export function label(kind: keyof typeof LABELS, value: string, locale: Locale) {
  return LABELS[kind]?.[value]?.[locale] ?? value;
}
