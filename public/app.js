// DxIntel MVP client.
//
// The client renders a ranked worklist, the county dashboard and the audit
// log. All text is set with textContent, so no record content is ever
// interpreted as markup.

const state = { user: null, view: "worklist", items: [], dashboard: null, audit: [] };

const el = (id) => document.getElementById(id);

function show(id, visible) {
  const node = el(id);
  if (node) node.classList.toggle("hidden", !visible);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    ...options
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload?.error?.message ?? "The request failed.");
    error.code = payload?.error?.code;
    throw error;
  }
  return payload;
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = String(text);
  return element;
}

function formatDate(iso) {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function formatPercent(value) {
  if (value === null || value === undefined) return "not recorded";
  return (value * 100).toFixed(1) + "%";
}

function renderSession() {
  const host = el("session");
  host.replaceChildren();
  if (!state.user) return;
  host.append(node("span", null, state.user.email + " - " + state.user.role.replace(/_/g, " ")));
  const out = node("button", "ghost", "Sign out");
  out.type = "button";
  out.addEventListener("click", signOut);
  host.append(out);
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  state.user = null;
  show("app", false);
  show("signin", true);
  renderSession();
}

function reasonBadges(item) {
  const host = node("div", "reasons");
  const codes = item.reason_codes ?? [];
  if (!codes.length) {
    host.append(node("span", "muted", "No reason codes"));
    return host;
  }
  for (const detail of item.reason_details ?? []) {
    const badge = node("span", "badge", detail.label);
    badge.title = detail.source;
    host.append(badge);
  }
  if (item.degraded) {
    const badge = node("span", "badge mode-fallback", "Degraded to the national algorithm order");
    badge.title = "Stale or missing inputs: " + JSON.stringify(item.degraded);
    host.append(badge);
  }
  return host;
}

function worklistRow(item) {
  const row = node("tr");

  const position = node("td", null, item.position);
  row.append(position);

  const who = node("td");
  who.append(node("div", null, item.case_id));
  who.append(node("div", "source", item.facility_name + " - " + item.county + " - zone " + item.zone_id));
  row.append(who);

  const clinical = node("td");
  clinical.append(node("div", null, "age " + item.age_band + " - " + item.sex));
  clinical.append(node("div", "source", "HIV " + item.hiv_status + (item.previous_tb ? " - previous TB" : "")));
  row.append(clinical);

  const imaging = node("td");
  if (item.cad_score === null || item.cad_score === undefined) {
    imaging.append(node("div", "muted", "no CAD score"));
  } else {
    imaging.append(node("div", null, "CAD " + item.cad_score + " (threshold " + item.cad_threshold + ")"));
    imaging.append(node("div", "source", "calibrated " + formatDate(item.cad_calibrated_at)));
  }
  row.append(imaging);

  const score = node("td");
  score.append(node("div", null, item.priority_score === null ? "fallback" : item.priority_score));
  score.append(node("div", "source", "ordering, not a probability"));
  row.append(score);

  const reasons = node("td");
  reasons.append(reasonBadges(item));
  row.append(reasons);

  const mode = node("td");
  mode.append(node("span", "badge mode-" + item.engine_mode, item.engine_mode));
  row.append(mode);

  const status = node("td", null, item.status);
  row.append(status);

  const actions = node("td");
  if (item.status === "queued") {
    const accept = node("button", "ghost", "Accept");
    accept.type = "button";
    accept.addEventListener("click", () => decide(item.case_id, "accept"));
    const override = node("button", "ghost", "Override");
    override.type = "button";
    override.addEventListener("click", () => {
      const reason = window.prompt("Reason for the override");
      if (reason && reason.trim().length >= 3) decide(item.case_id, "override", reason.trim());
    });
    actions.append(accept, override);
  } else {
    actions.append(node("span", "source", item.override_reason ?? ""));
  }
  row.append(actions);

  return row;
}

async function decide(caseId, decision, reason) {
  try {
    await api("/api/cases/" + encodeURIComponent(caseId) + "/decide", {
      method: "POST",
      body: JSON.stringify({ decision, reason: reason ?? "" })
    });
    await loadWorklist();
  } catch (error) {
    window.alert(error.message);
  }
}

function renderWorklist() {
  const host = el("view");
  host.replaceChildren();

  const banner = node("div", "banner");
  banner.append(
    node(
      "span",
      null,
      "A ranked worklist for investigation only. DxIntel does not diagnose, and it does not replace the national algorithm. " +
        "Every item carries the engine mode that produced it."
    )
  );
  host.append(banner);

  if (!state.items.length) {
    host.append(node("p", "muted", "No presumptive cases in your scope."));
    return;
  }

  const table = node("table");
  const head = node("thead");
  const headRow = node("tr");
  for (const label of ["#", "Case", "Clinical", "Imaging", "Priority", "Reason", "Mode", "Status", "Decision"]) {
    headRow.append(node("th", null, label));
  }
  head.append(headRow);
  table.append(head);

  const body = node("tbody");
  for (const item of state.items) body.append(worklistRow(item));
  table.append(body);
  host.append(table);
}

function statCard(title, value, sub) {
  const card = node("div", "panel card");
  card.append(node("h3", null, title));
  card.append(node("div", "value", value));
  if (sub) card.append(node("div", "sub", sub));
  return card;
}

async function renderDashboard() {
  const host = el("view");
  host.replaceChildren();
  const data = state.dashboard ?? (await api("/api/dashboard"));
  state.dashboard = data;

  const grid = node("div", "grid");
  const cascade = data.national_baseline?.figures ?? {};
  grid.append(statCard("Presumptive cases investigated", formatPercent(cascade.investigation_rate), "national 2025, all counties"));
  grid.append(statCard("Presumptive cases never investigated", (cascade.never_investigated ?? 0).toLocaleString(), "national 2025"));
  grid.append(statCard("Confirmed cases not started on treatment", (cascade.confirmed_not_started ?? 0).toLocaleString(), "national 2025, linkage gap"));
  grid.append(statCard("Local invalid rate", formatPercent(data.laboratory?.invalid_rate), data.laboratory?.runs + " instrument runs in scope"));
  grid.append(statCard("Open queue", data.queue?.open ?? 0, "cases awaiting a decision"));
  grid.append(statCard("Median turnaround", data.turnaround_hours_median === null ? "not recorded" : data.turnaround_hours_median + " h", "specimen to result"));
  host.append(grid);

  const source = node("p", "muted");
  source.textContent =
    "Baselines: " + (data.national_baseline?.source ?? "national annual report") + ". CAD envelope: " +
    (data.cad_operating_envelope?.source ?? "published study") + ".";
  host.append(source);

  const table = node("table");
  const head = node("thead");
  const headRow = node("tr");
  for (const label of ["Facility", "County", "Tier", "Platforms", "Cartridges", "Instrument", "CAD threshold", "Calibrated", "Transport"]) {
    headRow.append(node("th", null, label));
  }
  head.append(headRow);
  table.append(head);

  const body = node("tbody");
  for (const facility of data.facilities ?? []) {
    const row = node("tr");
    row.append(node("td", null, facility.name));
    row.append(node("td", null, facility.county));
    row.append(node("td", null, facility.tier));
    row.append(node("td", null, (facility.platforms ?? []).join(", ") || "none"));
    row.append(node("td", null, facility.stock_cartridges));
    row.append(node("td", null, facility.has_functioning_instrument ? "working" : "not working"));
    row.append(node("td", null, facility.cad_threshold));
    row.append(node("td", null, formatDate(facility.cad_calibrated_at)));
    row.append(node("td", null, facility.transport_available ? "available" : "unavailable"));
    body.append(row);
  }
  table.append(body);
  host.append(table);
}

function renderAudit() {
  const host = el("view");
  host.replaceChildren();
  if (!state.audit.length) {
    host.append(node("p", "muted", "No audit entries in scope."));
    return;
  }
  const table = node("table");
  const head = node("thead");
  const headRow = node("tr");
  for (const label of ["When", "Actor", "Action", "Entity", "Detail"]) headRow.append(node("th", null, label));
  head.append(headRow);
  table.append(head);
  const body = node("tbody");
  for (const entry of state.audit) {
    const row = node("tr");
    row.append(node("td", null, formatDate(entry.at)));
    row.append(node("td", null, entry.actor));
    row.append(node("td", null, entry.action));
    row.append(node("td", null, entry.entity + " " + entry.entity_id));
    row.append(node("td", null, entry.detail));
    body.append(row);
  }
  table.append(body);
  host.append(table);
}

async function loadWorklist() {
  const data = await api("/api/worklist");
  state.items = data.items ?? [];
  renderWorklist();
}

async function loadAudit() {
  const data = await api("/api/audit");
  state.audit = data.entries ?? [];
  renderAudit();
}

async function selectView(view) {
  state.view = view;
  for (const button of document.querySelectorAll(".tabs button")) {
    button.classList.toggle("active", button.dataset.view === view);
  }
  if (view === "worklist") await loadWorklist();
  else if (view === "dashboard") await renderDashboard();
  else if (view === "audit") await loadAudit();
}

async function afterSignIn() {
  show("signin", false);
  show("app", true);
  renderSession();
  await selectView("worklist");
}

document.addEventListener("DOMContentLoaded", async () => {
  el("signin-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = el("signin-error");
    error.textContent = "";
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          identifier: el("identifier").value,
          password: el("password").value
        })
      });
      state.user = data.user;
      el("password").value = "";
      await afterSignIn();
    } catch (err) {
      error.textContent = err.message;
    }
  });

  for (const button of document.querySelectorAll(".tabs button")) {
    button.addEventListener("click", () => selectView(button.dataset.view));
  }

  try {
    const data = await api("/api/me");
    if (data.user) {
      state.user = data.user;
      await afterSignIn();
    }
  } catch {
    show("signin", true);
  }
});
