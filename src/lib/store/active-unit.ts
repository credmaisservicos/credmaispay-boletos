import "server-only";
import { cookies, headers } from "next/headers";
import { ACTIVE_UNIT_COOKIE, ACTIVE_UNIT_HEADER, STORE_DOWNLOAD_HEADER, requestedUnit } from "@/lib/store/active-unit.mjs";

/** Distinguish a unit explicitly named by the tab from a browser default on a fresh load. */
export async function requestUnitSelection() {
  try {
    const [requestHeaders, jar] = await Promise.all([headers(), cookies()]);
    const header = requestHeaders.get(ACTIVE_UNIT_HEADER);
    return { requested: requestedUnit({ header, cookie: jar.get(ACTIVE_UNIT_COOKIE)?.value }), explicit: header !== null, download: requestHeaders.get(STORE_DOWNLOAD_HEADER) === "1" };
  } catch {
    return { requested: null, explicit: false, download: false };
  }
}

export async function requestedUnitFromRequest() {
  return (await requestUnitSelection()).requested;
}
