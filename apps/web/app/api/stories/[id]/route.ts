import { NextRequest, NextResponse } from "next/server";
import { forwardJson, originIsAllowed } from "@/lib/bff";
export const runtime = "nodejs";
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  if (!originIsAllowed(request)) return NextResponse.json({ code: "FORBIDDEN", message: "Request forbidden" }, { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const { id } = await context.params;
  if (!/^[a-f0-9]{32}$/.test(id)) return NextResponse.json({ code: "NOT_FOUND", message: "Story not found" }, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return forwardJson(request, `/v1/stories/${id}`, "DELETE");
}
