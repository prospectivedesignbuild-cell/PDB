// Sends only a configured, pre-approved WhatsApp template to a lead that has
// recorded contact consent. Never send free-form messages from this module.
export async function sendLeadWhatsAppTemplate(phone: string): Promise<void> {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const graphVersion = Deno.env.get("WHATSAPP_GRAPH_VERSION");
  const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME");
  const languageCode = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "en";
  if (!token || !phoneNumberId || !graphVersion || !templateName) throw new Error("whatsapp_not_configured");
  if (!/^v\d+\.\d+$/.test(graphVersion)) throw new Error("whatsapp_graph_version_invalid");
  const response = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: phone,
      type: "template",
      template: { name: templateName, language: { code: languageCode } },
    }),
  });
  if (!response.ok) throw new Error(`whatsapp_provider_error_${response.status}`);
}
