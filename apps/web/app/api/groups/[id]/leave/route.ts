import { NextRequest, NextResponse } from "next/server";

import { forwardJson, originIsAllowed } from "@/lib/bff";

export const runtime = "nodejs";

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
  const { id } = await context.params;
  if (!/^[a-f0-9]{32}$/.test(id)) {
    return NextResponse.json(
      { code: "NOT_FOUND", message: "Group not found" },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return forwardJson(request, `/v1/groups/${id}/leave`, "POST");
}
