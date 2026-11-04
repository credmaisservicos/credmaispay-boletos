import { NextResponse } from "next/server";
import { CUSTOMER_DEMO_COOKIE, CUSTOMER_DEMO_SECONDS, customerDemoEnabled } from "@/lib/customer/demo";
import { publicOrigin } from "@/lib/public-origin";

/** Opens the read-only customer demo in this browser (only while the production demo flag is on). */
export function GET(request: Request) {
  const origin = publicOrigin(request);
  if (!customerDemoEnabled()) return NextResponse.redirect(new URL("/cliente", origin), 303);
  const response = NextResponse.redirect(new URL("/cliente/inicio", origin), 303);
  response.cookies.set(CUSTOMER_DEMO_COOKIE, "1", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: CUSTOMER_DEMO_SECONDS });
  return response;
}
