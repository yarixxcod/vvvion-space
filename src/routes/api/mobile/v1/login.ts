import { createFileRoute } from "@tanstack/react-router";
import { mobileGet } from "@/lib/mobile/http.server";
import { loginAct, loginRead } from "@/lib/mobile/login.server";

const read = ({ request }: { request: Request }) => mobileGet(request, "public", () => loginRead());

export const Route = createFileRoute("/api/mobile/v1/login")({ server: { handlers: { GET: read, HEAD: read, POST: ({ request }) => loginAct(request) } } });
