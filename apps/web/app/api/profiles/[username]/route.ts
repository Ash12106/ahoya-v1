import { NextRequest, NextResponse } from "next/server";

import { forwardJson } from "@/lib/bff";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ username: string }> },
): Promise<NextResponse> {
  const { username } = await context.params;
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    return NextResponse.json(
      { code: "NOT_FOUND", message: "Profile not found" },
      { status: 404, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return forwardJson(request, `/v1/profiles/${username}`, "GET");
}
