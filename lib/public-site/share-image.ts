/* A constant only: no environment, network or household data, so the Learn library may import it. */

/** The shared-link picture (app/opengraph-image.png, served at this path). A page that sets its own openGraph or
 * twitter object replaces the root one, file image included, so every such page names this image itself. */
export const SHARE_IMAGE = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  alt: "DearPolicy: know what your insurance actually covers. Your family's policies in one place, with answers that show the page they came from.",
};
