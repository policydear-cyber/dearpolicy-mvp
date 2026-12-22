import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/public-site/site";
import { PRIVACY_NOTICE_FINAL } from "@/lib/privacy/published";

/** Crawlers may read the landing page and the Learn library only (and the privacy notice and terms once published); everything else is a household's own space (it
 * answers a signed-out visitor with the sign-in page, or 401 for an API) and is kept out of search results. */
export default function robots(): MetadataRoute.Robots {
  const base = siteUrl();
  return {
    rules: [{ userAgent: "*", allow: ["/$", "/learn", ...(PRIVACY_NOTICE_FINAL ? ["/privacy", "/terms"] : []), "/_next/static/", "/dearpolicy-logo.png", "/icon.png"], disallow: ["/"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
