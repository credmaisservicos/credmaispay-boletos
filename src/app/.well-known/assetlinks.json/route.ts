/**
 * Digital Asset Links for the Android apps (Trusted Web Activities: customer, store and admin): lets the Play Store app open the site
 * full screen, without the browser bar. Fingerprints are public (SHA-256 of the signing certificates, upload key and
 * Play App Signing key), set in ANDROID_APP_SHA256 as a comma-separated list.
 */
const PACKAGES = ["com.sejacredmais.cliente", "com.sejacredmais.loja", "com.sejacredmais.admin"];

export function GET() {
  const fingerprints = (process.env.ANDROID_APP_SHA256 ?? "").split(",").map((value) => value.trim().toUpperCase())
    .filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));
  // One list for every app: an extra fingerprint on a package is harmless, the app only needs its own to be present.
  const body = fingerprints.length ? PACKAGES.map((package_name) => ({
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name, sha256_cert_fingerprints: fingerprints },
  })) : [];
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
