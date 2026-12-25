import { route } from "@/lib/api";

export const GET = route(async () => ({ ok: true, time: new Date().toISOString() }), { public: true });
