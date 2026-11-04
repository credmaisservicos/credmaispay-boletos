import { NextResponse } from "next/server";
import { CUSTOMER_COOKIE, customerRpc, customerToken } from "@/lib/customer/session";
import { CUSTOMER_DEMO_COOKIE } from "@/lib/customer/demo";
import { publicOrigin } from "@/lib/public-origin";

/** Ends the customer session on the server and clears the cookie. */
export async function POST(request: Request) {
  const token = await customerToken();
  if (token) await customerRpc("customer_logout", { p_token: token });
  const response = NextResponse.redirect(new URL("/cliente", publicOrigin(request)), 303);
  response.cookies.set(CUSTOMER_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  response.cookies.set(CUSTOMER_DEMO_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
