export async function sendLeadNotificationEmail(leadId: string): Promise<void> {
  const apiKey = Deno.env.get("EMAIL_PROVIDER_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  const to = Deno.env.get("EMAIL_TO");
  if (!apiKey || !from || !to) throw new Error("email_not_configured");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "New PDB lead captured",
      text: `A new lead is available in the secure PDB Lead Management Dashboard. Lead reference: ${leadId}`,
    }),
  });
  if (!response.ok) throw new Error(`email_provider_error_${response.status}`);
}
