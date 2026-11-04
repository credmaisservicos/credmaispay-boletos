/**
 * Digital Asset Links for the Android app (Trusted Web Activity of /cliente): lets the Play Store app open the site
 * full screen, without the browser bar. Fingerprints are public (SHA-256 of the signing certificates, upload key and
 * Play App Signing key), set in ANDROID_APP_SHA256 as a comma-separated list.
 */
export function GET() {
  const fingerprints = (process.env.ANDROID_APP_SHA256 ?? "").split(",").map((value) => value.trim().toUpperCase())
    .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));
  const body = fingerprints.length ? [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: process.env.ANDROID_APP_PACKAGE || "com.sejacredmais.cliente", sha256_cert_fingerprints: fingerprints },
  }] : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
