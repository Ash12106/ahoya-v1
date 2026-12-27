import { NextRequest, NextResponse } from "next/server";

import { callPasswordApi, isPasswordAuthConfigured } from "@/auth";
import { invalidJsonResponse, originIsAllowed, readLimitedJsonBody } from "@/lib/bff";

export async function POST(request: NextRequest) {
  if (!originIsAllowed(request)) return invalidJsonResponse(403);
  if (!isPasswordAuthConfigured) {
    return NextResponse.json(
      { code: "SERVICE_UNAVAILABLE", message: "Sign-up is not configured yet" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const raw = await readLimitedJsonBody(request);
  if (!raw) return invalidJsonResponse();
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return invalidJsonResponse();
    body = parsed as Record<string, unknown>;
  } catch {
    return invalidJsonResponse();
  }
  const action = body.action;
  const email = typeof body.email === "string" ? body.email : "";
  if (!email || (action !== "register" && action !== "reset-request")) {
    return invalidJsonResponse(422);
  }
  const { action: _action, ...payload } = body;
  void _action;
  try {
    const { status, data } = await callPasswordApi(action, email, payload);
    // A 404 here means the deployed API predates password auth (stale
    // deploy), not a bad request. Surface it as unavailable so the form
    // tells the user to retry instead of blaming their details.
    if (status === 404) {
      console.error("password_api_route_missing", { action, status });
      return NextResponse.json(
        { code: "SERVICE_UNAVAILABLE", message: "Service temporarily unavailable" },
        { status: 503, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.json(data ?? { code: "SERVICE_UNAVAILABLE" }, {
      status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json(
      { code: "SERVICE_UNAVAILABLE", message: "Service temporarily unavailable" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
