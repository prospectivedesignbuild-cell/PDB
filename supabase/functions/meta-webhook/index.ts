// Deliberately dormant scaffold. Do not accept or persist platform data until
// official webhook verification, permissions, consent, and provider approval
// are implemented and tested for the actual app/account.
Deno.serve((_request) => new Response(JSON.stringify({ error: "integration_not_configured" }), {
  status: 501,
  headers: { "content-type": "application/json; charset=utf-8" },
}));
