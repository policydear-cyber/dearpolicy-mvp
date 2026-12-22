/** Whether the privacy notice and terms of use are published (see notice-status.ts for what must be true first). Its own
 * file with no settings read, so the public pages (footer, robots, sitemap) can use it and stay free of server settings
 * (scripts/public-site/auth-boundary-test.ts). DC flips it once every "To confirm" passage is settled. */
export const PRIVACY_NOTICE_FINAL = false;
