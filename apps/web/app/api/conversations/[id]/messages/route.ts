import { NextRequest, NextResponse } from "next/server";

import { forwardJson, invalidJsonResponse, originIsAllowed, readLimitedJsonBody } from "@/lib/bff";

export const runtime = "nodejs";

async function conversationId(
  context: { params: Promise<{ id: string }> },
): Promise<string | null> {
  const { id } = await context.params;
  return /^[a-f0-9]{32}$/.test(id) ? id : null;
}

function notFound(): NextResponse {
  return NextResponse.json(
    { code: "NOT_FOUND", message: "Conversation not found" },
    { status: 404, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const id = await conversationId(context);
  if (!id) return notFound();
  const limit = request.nextUrl.searchParams.get("limit");
  const offset = request.nextUrl.searchParams.get("offset");
  const query = new URLSearchParams();
  if (limit && /^\d{1,2}$/.test(limit)) query.set("limit", limit);
  if (offset && /^\d{1,4}$/.test(offset)) query.set("offset", offset);
  const suffix = query.size ? `?${query.toString()}` : "";
  return forwardJson(request, `/v1/conversations/${id}/messages${suffix}`, "GET");
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!originIsAllowed(request)) {
    return NextResponse.json(
      { code: "FORBIDDEN", message: "Request forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const id = await conversationId(context);
  if (!id) return notFound();
  const body = await readLimitedJsonBody(request);
  if (body === null) return invalidJsonResponse(413);
  try {
    JSON.parse(body);
  } catch {
    return invalidJsonResponse();
  }
  return forwardJson(request, `/v1/conversations/${id}/messages`, "POST", body);
}
