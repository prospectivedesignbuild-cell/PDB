// Deliberately dormant scaffold for future providers (Google/YouTube/etc.).
// Add provider-specific verification before enabling any data ingestion.
Deno.serve((_request) => new Response(JSON.stringify({ error: "integration_not_configured" }), {
  status: 501,
  headers: { "content-type": "application/json; charset=utf-8" },
}));
