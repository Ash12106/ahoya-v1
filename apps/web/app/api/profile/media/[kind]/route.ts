import { NextRequest } from "next/server";

import { forwardProfileMedia, originIsAllowed } from "@/lib/bff";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ kind: string }> };

export async function GET(request: NextRequest, context: RouteContext) {
  const { kind } = await context.params;
  return forwardProfileMedia(request, kind, "GET");
}

export async function PUT(request: NextRequest, context: RouteContext) {
  if (!originIsAllowed(request)) {
    return Response.json(
      { code: "FORBIDDEN", message: "Request forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const { kind } = await context.params;
  const limit = kind === "avatar" ? 5 * 1024 * 1024 : 10 * 1024 * 1024;
  const declaredLength = request.headers.get("content-length");
  if (declaredLength && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > limit)) {
    return Response.json(
      { code: "PAYLOAD_TOO_LARGE", message: "Image is too large" },
      { status: 413, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return forwardProfileMedia(request, kind, "PUT", request.body ?? undefined, limit);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  if (!originIsAllowed(request)) {
    return Response.json(
      { code: "FORBIDDEN", message: "Request forbidden" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const { kind } = await context.params;
  return forwardProfileMedia(request, kind, "DELETE");
}
