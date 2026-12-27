import { NextRequest, NextResponse } from "next/server";

import { forwardJson, invalidJsonResponse, originIsAllowed, readLimitedJsonBody } from "@/lib/bff";

export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const limit = request.nextUrl.searchParams.get("limit");
  const offset = request.nextUrl.searchParams.get("offset");
  const query = new URLSearchParams();
  if (limit && /^\d{1,2}$/.test(limit)) query.set("limit", limit);
  if (offset && /^\d{1,4}$/.test(offset)) query.set("offset", offset);
  const suffix = query.size ? `?${query.toString()}` : "";
  return forwardJson(request, `/v1/conversations${suffix}`, "GET");
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!originIsAllowed(request)) {
    return NextResponse.json(
      { code: "FORBIDDEN", message: "Request forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const body = await readLimitedJsonBody(request);
  if (body === null) return invalidJsonResponse(413);
  try {
    JSON.parse(body);
  } catch {
    return invalidJsonResponse();
  }
  return forwardJson(request, "/v1/conversations", "POST", body);
}
