const PACKAGES = [
  { name: "com.sejacredmais.cliente", key: "ANDROID_CLIENTE_APP_SHA256" },
  { name: "com.sejacredmais.loja", key: "ANDROID_LOJA_APP_SHA256" },
  { name: "com.sejacredmais.admin", key: "ANDROID_ADMIN_APP_SHA256" },
];

export function GET() {
  // Older installations configured a shared certificate list. Per-app configuration supersedes it.
  const useLegacy = PACKAGES.every(({ key }) => process.env[key] === undefined);
  const body = PACKAGES.flatMap(({ name, key }) => {
    const value = useLegacy ? process.env.ANDROID_APP_SHA256 : process.env[key];
    const fingerprints = [...new Set((value ?? "").split(",").map((item) => item.trim().toUpperCase())
      .filter((item) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(item)))];
    return fingerprints.length ? [{
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: name, sha256_cert_fingerprints: fingerprints },
    }] : [];
  });
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
