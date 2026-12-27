import { NextRequest, NextResponse } from "next/server";
import { forwardJson } from "@/lib/bff";
export const runtime = "nodejs";
export async function GET(request: NextRequest): Promise<NextResponse> {
  return forwardJson(request, "/v1/moderation/reports", "GET");
}
