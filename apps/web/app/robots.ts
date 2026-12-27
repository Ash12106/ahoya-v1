import type { MetadataRoute } from "next";

// Read AUTH_URL per request so the sitemap URL matches the deployed
// origin instead of whatever was set at build time.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const origin = process.env.AUTH_URL
    ? new URL(process.env.AUTH_URL).origin
    : null;
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/privacy", "/terms", "/cookies", "/id-processing"],
      disallow: ["/api/", "/profile", "/feed", "/groups", "/messages", "/stories", "/safety", "/u/"],
    },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  };
}
