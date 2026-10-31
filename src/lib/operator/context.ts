import "server-only";
import { cache } from "react";
import { requireRole } from "@/lib/auth/access";

/**
 * Operator access context, deduplicated per request between the layout and the page.
 * Every operator page still calls it so each route validates the role on its own.
 */
export const requireOperator = cache(() => requireRole(["operator"]));
