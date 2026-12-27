import { NextRequest, NextResponse } from "next/server";
import { forwardJson, invalidJsonResponse, originIsAllowed, readLimitedJsonBody } from "@/lib/bff";
export const runtime = "nodejs";
function forbidden(): NextResponse {
  return NextResponse.json({ code: "FORBIDDEN", message: "Request forbidden" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
}
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  if (!originIsAllowed(request)) return forbidden();
  const { id } = await context.params;
  if (!/^[a-f0-9]{32}$/.test(id)) return NextResponse.json({ code: "NOT_FOUND", message: "Group not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  const body = await readLimitedJsonBody(request);
  if (body === null) return invalidJsonResponse(413);
  try { JSON.parse(body); } catch { return invalidJsonResponse(); }
  return forwardJson(request, `/v1/groups/${id}`, "PATCH", body);
}
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  if (!originIsAllowed(request)) return forbidden();
  const { id } = await context.params;
  if (!/^[a-f0-9]{32}$/.test(id)) return NextResponse.json({ code: "NOT_FOUND", message: "Group not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return forwardJson(request, `/v1/groups/${id}`, "DELETE");
}
