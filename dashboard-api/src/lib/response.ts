import { NextResponse } from "next/server";

// The one response envelope for every endpoint (docs/api-standard.md).

export function ok<T>(data: T, status: 200 | 201 = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

export function created<T>(data: T) {
  return ok(data, 201);
}

export function fail(code: string, message: string, status: 400 | 401 | 500 = 400) {
  return NextResponse.json({ success: false, message, code }, { status });
}
