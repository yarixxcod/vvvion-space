import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import type { VubliRate } from "./vubli-float.server";

export const getVubliRate = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async (): Promise<VubliRate> => (await import("./vubli-float.server")).readVubliRate());
