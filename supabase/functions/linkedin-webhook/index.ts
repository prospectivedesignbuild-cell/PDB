// Deliberately dormant scaffold. LinkedIn Lead Sync requires approved app
// access, member/admin authorization, a verified callback, and signature/state
// validation before this endpoint may process any customer data.
Deno.serve((_request) => new Response(JSON.stringify({ error: "integration_not_configured" }), {
  status: 501,
  headers: { "content-type": "application/json; charset=utf-8" },
}));
