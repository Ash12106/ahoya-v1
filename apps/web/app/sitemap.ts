import type { MetadataRoute } from "next";

// Read AUTH_URL per request so entries match the deployed origin
// instead of whatever was set at build time.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  if (!process.env.AUTH_URL) return [];
  const origin = new URL(process.env.AUTH_URL).origin;
  return ["/", "/privacy", "/terms", "/cookies", "/id-processing"].map(
    (path) => ({ url: `${origin}${path}` }),
  );
}
