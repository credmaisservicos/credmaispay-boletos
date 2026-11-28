import { NextResponse } from "next/server";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_OPTIONS, LEGACY_CUSTOMER_COOKIE, customerRpc, customerToken, sha256 } from "@/lib/customer/session";
import { CUSTOMER_DEMO_COOKIE } from "@/lib/customer/demo";
import { CUSTOMER_OFFLINE_COOKIE, CUSTOMER_OFFLINE_COOKIE_OPTIONS } from "@/lib/customer/offline-code";
import { REGISTRATION_COOKIE, REGISTRATION_COOKIE_OPTIONS, registrationSessionRpc, registrationToken } from "@/lib/customer/registration";
import { publicOrigin } from "@/lib/public-origin";

/** Ends the customer session on the server and clears the cookie. */
export async function POST(request: Request) {
  const token = await customerToken();
  if (token) await customerRpc("customer_logout", { p_token: token });
  const signup = await registrationToken();
  if (signup) await registrationSessionRpc("end_customer_registration", sha256(signup));
  const response = NextResponse.redirect(new URL("/cliente", publicOrigin(request)), 303);
  response.cookies.set(CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
  response.cookies.set(LEGACY_CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
  response.cookies.set(CUSTOMER_OFFLINE_COOKIE, "", { ...CUSTOMER_OFFLINE_COOKIE_OPTIONS, maxAge: 0 });
  response.cookies.set(CUSTOMER_DEMO_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set(REGISTRATION_COOKIE, "", { ...REGISTRATION_COOKIE_OPTIONS, maxAge: 0 });
  return response;
}
