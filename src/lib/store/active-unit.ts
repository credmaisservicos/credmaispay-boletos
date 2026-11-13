import "server-only";
import { cookies, headers } from "next/headers";
import { ACTIVE_UNIT_COOKIE, ACTIVE_UNIT_HEADER, requestedUnit } from "@/lib/store/active-unit.mjs";

/** Unit named by the current request (tab header first, then the browser cookie); null outside a request. */
export async function requestedUnitFromRequest() {
  try {
    const [requestHeaders, jar] = await Promise.all([headers(), cookies()]);
    return requestedUnit({ header: requestHeaders.get(ACTIVE_UNIT_HEADER), cookie: jar.get(ACTIVE_UNIT_COOKIE)?.value });
  } catch {
    return null;
  }
}
