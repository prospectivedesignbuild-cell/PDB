const $ = (selector) => document.querySelector(selector);
const sessionKey = "pdb.crm.session";
const configKey = "pdb.crm.config";
const sourceNames = { facebook_ads: "Facebook Ads", instagram_ads: "Instagram Ads", instagram_organic: "Instagram Organic", facebook_organic: "Facebook Organic", linkedin: "LinkedIn", youtube: "YouTube", google_business_profile: "Google Business Profile", google_organic: "Google Organic" };
let config = JSON.parse(sessionStorage.getItem(configKey) || "null");
let session = JSON.parse(sessionStorage.getItem(sessionKey) || "null");
let leads = [];

function setVisible(selector, visible) { $(selector).classList.toggle("hidden", !visible); }
function cleanUrl(value) { const url = new URL(value); if (url.protocol !== "https:" && url.hostname !== "localhost") throw new Error("Use an HTTPS Supabase project URL."); return url.origin; }
function message(text, isError = false) { $("#status").textContent = text; $("#status").classList.toggle("error", isError); }
function escapeText(value) { return value == null ? "" : String(value); }

async function api(path, options = {}) {
  const headers = { apikey: config.key, "content-type": "application/json", ...(session?.access_token ? { authorization: `Bearer ${session.access_token}` } : {}), ...options.headers };
  const response = await fetch(`${config.url}/rest/v1/${path}`, { ...options, headers });
  if (response.status === 401 && session?.refresh_token) { await refreshSession(); return api(path, options); }
  if (!response.ok) throw new Error(`Supabase request failed (${response.status}). Check the project and admin role.`);
  return response.status === 204 ? null : response.json();
}

async function refreshSession() {
  const response = await fetch(`${config.url}/auth/v1/token?grant_type=refresh_token`, { method: "POST", headers: { apikey: config.key, "content-type": "application/json" }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
  if (!response.ok) { sessionStorage.removeItem(sessionKey); session = null; throw new Error("Session expired. Please sign in again."); }
  session = await response.json(); sessionStorage.setItem(sessionKey, JSON.stringify(session));
}

function showState() {
  setVisible("#setup", !config);
  setVisible("#login", Boolean(config && !session));
  setVisible("#app", Boolean(config && session));
  setVisible("#logout", Boolean(session));
}

function esc(value) { return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }
function dateText(value) { return value ? new Date(value).toLocaleDateString() : "—"; }

async function loadLeads() {
  if (!session) return;
  message("Loading leads…");
  const filters = [];
  const from = $("#date-from").value;
  const to = $("#date-to").value;
  const source = $("#source-filter").value;
  if (from) filters.push(`created_at=gte.${encodeURIComponent(`${from}T00:00:00.000Z`)}`);
  if (to) filters.push(`created_at=lte.${encodeURIComponent(`${to}T23:59:59.999Z`)}`);
  if (source) filters.push(`source=eq.${encodeURIComponent(source)}`);
  try {
    const results = [];
    for (let offset = 0; offset < 50_000; offset += 1000) {
      const page = await api(`leads?select=id,created_at,full_name,email,phone,project_requirements,source,campaign_name,campaign_id,utm_source,utm_medium,utm_campaign,utm_content,utm_term,status,temperature,qualified,conversion_value,consent_to_contact,do_not_contact_at&${filters.join("&")}&order=created_at.desc&limit=1000&offset=${offset}`);
      results.push(...page);
      if (page.length < 1000) break;
    }
    leads = results;
    render(); message(`${leads.length} lead${leads.length === 1 ? "" : "s"} loaded.`);
  } catch (error) { message(error.message, true); }
}

function currentLeads() {
  const term = $("#search").value.trim().toLowerCase();
  return leads.filter((lead) => !term || [lead.full_name, lead.phone, lead.email].some((value) => String(value || "").toLowerCase().includes(term)));
}
function render() {
  const filtered = currentLeads();
  const counts = { Total: filtered.length, New: 0, Contacted: 0, Qualified: 0, Won: 0, Lost: 0, Hot: 0, Warm: 0, Cold: 0 };
  for (const lead of filtered) { const status = lead.status[0].toUpperCase() + lead.status.slice(1); if (counts[status] !== undefined) counts[status]++; const temperature = lead.temperature[0].toUpperCase() + lead.temperature.slice(1); if (counts[temperature] !== undefined) counts[temperature]++; }
  $("#metrics").innerHTML = Object.entries(counts).map(([label, count]) => `<article class="metric"><span>${esc(label)}</span><strong>${count}</strong></article>`).join("");
  $("#lead-rows").innerHTML = filtered.map((lead) => `<tr><td>${esc(lead.full_name)}</td><td>${esc(lead.email || lead.phone || "—")}</td><td>${esc(sourceNames[lead.source] || lead.source)}<small>${esc(lead.campaign_name || lead.utm_campaign || "")}</small></td><td><select data-status="${esc(lead.id)}" aria-label="Status for ${esc(lead.full_name)}">${["new", "contacted", "qualified", "won", "lost", "do_not_contact"].map((s) => `<option value="${s}" ${lead.status === s ? "selected" : ""}>${s.replaceAll("_", " ")}</option>`).join("")}</select></td><td><select data-temperature="${esc(lead.id)}" aria-label="Temperature for ${esc(lead.full_name)}">${["hot", "warm", "cold"].map((s) => `<option value="${s}" ${lead.temperature === s ? "selected" : ""}>${s}</option>`).join("")}</select></td><td>${dateText(lead.created_at)}</td><td><button class="link-button" data-details="${esc(lead.id)}">Details</button></td></tr>`).join("") || '<tr><td colspan="7">No leads match these filters.</td></tr>';
  const groups = new Map();
  for (const lead of filtered) { const name = lead.campaign_name || lead.utm_campaign || "Unattributed"; const key = `${name}\u0000${lead.source}`; const group = groups.get(key) || { name, source: lead.source, leads: 0, won: 0 }; group.leads++; if (lead.status === "won") group.won++; groups.set(key, group); }
  $("#campaign-rows").innerHTML = [...groups.values()].sort((a, b) => b.leads - a.leads).map((g) => `<tr><td>${esc(g.name)}</td><td>${esc(sourceNames[g.source] || g.source)}</td><td>${g.leads}</td><td>${g.won}</td></tr>`).join("") || '<tr><td colspan="4">No campaign data.</td></tr>';
}

async function showDetails(id) {
  const lead = leads.find((item) => item.id === id); if (!lead) return;
  try {
    const notes = await api(`lead_notes?select=id,note,created_at,created_by&lead_id=eq.${encodeURIComponent(id)}&order=created_at.desc`);
    $("#lead-detail").innerHTML = `<p class="eyebrow">${esc(sourceNames[lead.source] || lead.source)}</p><h2>${esc(lead.full_name)}</h2><dl><dt>Email</dt><dd>${esc(lead.email || "—")}</dd><dt>Phone</dt><dd>${esc(lead.phone || "—")}</dd><dt>Project requirements</dt><dd>${esc(lead.project_requirements || "—")}</dd><dt>Campaign</dt><dd>${esc(lead.campaign_name || lead.utm_campaign || "—")}</dd><dt>UTM</dt><dd>${esc([lead.utm_source, lead.utm_medium, lead.utm_campaign, lead.utm_content, lead.utm_term].filter(Boolean).join(" / ") || "—")}</dd><dt>Created</dt><dd>${dateText(lead.created_at)}</dd></dl><h3>Notes</h3><div>${notes.map((n) => `<article class="note"><p>${esc(n.note)}</p><small>${dateText(n.created_at)}</small></article>`).join("") || '<p class="hint">No notes yet.</p>'}</div><form id="note-form"><label>Add a note<textarea name="note" maxlength="5000" required></textarea></label><button class="button" type="submit">Save note</button></form>`;
    $("#lead-dialog").showModal();
    $("#note-form").addEventListener("submit", async (event) => { event.preventDefault(); const note = new FormData(event.currentTarget).get("note").trim(); if (!note) return; try { const response = await fetch(`${config.url}/rest/v1/lead_notes`, { method: "POST", headers: { apikey: config.key, authorization: `Bearer ${session.access_token}`, "content-type": "application/json", prefer: "return=minimal" }, body: JSON.stringify({ lead_id: id, note, created_by: session.user.id }) }); if (!response.ok) throw new Error("Note could not be saved."); await showDetails(id); } catch (error) { message(error.message, true); } });
  } catch (error) { message(error.message, true); }
}

$("#setup-form").addEventListener("submit", (event) => { event.preventDefault(); try { config = { url: cleanUrl($("#project-url").value.trim()), key: $("#anon-key").value.trim() }; if (!config.key) throw new Error("Enter the public anon/publishable key."); sessionStorage.setItem(configKey, JSON.stringify(config)); showState(); } catch (error) { $("#login-error").textContent = error.message; } });
$("#login-form").addEventListener("submit", async (event) => { event.preventDefault(); $("#login-error").textContent = ""; const response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: config.key, "content-type": "application/json" }, body: JSON.stringify({ email: $("#email").value, password: $("#password").value }) }); const result = await response.json().catch(() => ({})); if (!response.ok) { $("#login-error").textContent = "Sign-in failed. Check the email and password."; return; } if (result.user?.app_metadata?.role !== "pdb_admin") { await fetch(`${config.url}/auth/v1/logout`, { method: "POST", headers: { apikey: config.key, authorization: `Bearer ${result.access_token}` } }); $("#login-error").textContent = "This account is not authorized for the PDB CRM."; return; } session = result; sessionStorage.setItem(sessionKey, JSON.stringify(session)); $("#identity").textContent = result.user.email || "Administrator"; showState(); await loadLeads(); });
$("#logout").addEventListener("click", async () => { try { await fetch(`${config.url}/auth/v1/logout`, { method: "POST", headers: { apikey: config.key, authorization: `Bearer ${session.access_token}` } }); } finally { sessionStorage.removeItem(sessionKey); session = null; leads = []; showState(); } });
$("#refresh").addEventListener("click", loadLeads);
["#search", "#source-filter", "#date-from", "#date-to"].forEach((selector) => $(selector).addEventListener(selector === "#search" ? "input" : "change", selector === "#search" ? render : loadLeads));
$("#lead-rows").addEventListener("change", async (event) => { const id = event.target.dataset.status || event.target.dataset.temperature; if (!id) return; const column = event.target.dataset.status ? "status" : "temperature"; try { const response = await fetch(`${config.url}/rest/v1/leads?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", headers: { apikey: config.key, authorization: `Bearer ${session.access_token}`, "content-type": "application/json", prefer: "return=minimal" }, body: JSON.stringify({ [column]: event.target.value }) }); if (!response.ok) throw new Error("Update failed. Confirm admin permissions."); await loadLeads(); } catch (error) { message(error.message, true); } });
$("#lead-rows").addEventListener("click", (event) => { const id = event.target.dataset.details; if (id) showDetails(id); });
if (config && session) {
  try { const response = await fetch(`${config.url}/auth/v1/user`, { headers: { apikey: config.key, authorization: `Bearer ${session.access_token}` } }); const user = await response.json(); if (!response.ok || user.app_metadata?.role !== "pdb_admin") throw new Error("session_invalid"); session.user = user; sessionStorage.setItem(sessionKey, JSON.stringify(session)); $("#identity").textContent = user.email || "Administrator"; showState(); await loadLeads(); }
  catch { sessionStorage.removeItem(sessionKey); session = null; showState(); }
} else showState();
