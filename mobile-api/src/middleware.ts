import { NextResponse, type NextRequest } from "next/server";

// Runs before every /api request: secure headers (root README §16). The Flutter app isn't a
// browser, so no CORS is needed. The Swagger UI page gets a CSP that lets it load its assets.

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-site",
  "Cache-Control": "no-store",
};
const API_CSP = "default-src 'none'; frame-ancestors 'none'";
const DOCS_CSP = [
  "default-src 'none'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: https://cdn.jsdelivr.net",
  "font-src https://cdn.jsdelivr.net",
  "connect-src 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.headers.set(key, value);
  res.headers.set("Content-Security-Policy", req.nextUrl.pathname.startsWith("/api/docs") ? DOCS_CSP : API_CSP);
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  return res;
}

export const config = { matcher: "/api/:path*" };
