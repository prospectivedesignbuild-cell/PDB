import { createClient } from "npm:@supabase/supabase-js@2";
import { json, readJson, requirePdbAdmin } from "../_shared/admin-auth.ts";
import { sendLeadNotificationEmail } from "../_shared/notifications/email.ts";

Deno.serve(async (request) => {
  try {
    if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
    const user = await requirePdbAdmin(request);
    if (!user) return json({ error: "unauthorized" }, 401);
    const body = await readJson(request);
    if (typeof body?.lead_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.lead_id)) return json({ error: "invalid_request" }, 400);
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "not_configured" }, 503);
    const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: lead, error } = await db.from("leads").select("id").eq("id", body.lead_id).maybeSingle();
    if (error || !lead) return json({ error: "lead_not_found" }, 404);
    await sendLeadNotificationEmail(lead.id);
    return json({ ok: true });
  } catch (error) {
    console.error("email_notification_failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "notification_unavailable" }, 503);
  }
});
