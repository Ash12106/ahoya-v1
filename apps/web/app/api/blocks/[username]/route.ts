import { NextRequest, NextResponse } from "next/server";
import { forwardJson, originIsAllowed } from "@/lib/bff";
export const runtime = "nodejs";
export async function DELETE(request: NextRequest, context: { params: Promise<{ username: string }> }): Promise<NextResponse> {
  if (!originIsAllowed(request)) return NextResponse.json({ code: "FORBIDDEN", message: "Request forbidden" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const { username } = await context.params;
  if (!/^[a-z0-9_]{3,24}$/.test(username)) return NextResponse.json({ code: "NOT_FOUND", message: "Profile not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return forwardJson(request, `/v1/blocks/${username}`, "DELETE");
}
