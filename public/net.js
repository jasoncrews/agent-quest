// net.js — talk to the local server.

// Per-launch token injected into index.html by the server; sent on mutating
// requests so a cross-site page can't drive the CLI.
const TOKEN = (typeof window !== "undefined" && window.__AQ_TOKEN__) || "";

export async function getJSON(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

async function postJSON(url, body) {
  const r = await fetch(url, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-AQ-Token": TOKEN },
    body: JSON.stringify(body || {}),
  });
  let data = {};
  try {
    data = await r.json();
  } catch {}
  if (!r.ok) throw new Error(data.error || `${url} -> ${r.status}`);
  return data;
}

export const api = {
  projects: () => getJSON("/api/projects"),
  sessions: (project) => getJSON(`/api/sessions?project=${encodeURIComponent(project)}`),
  timeline: (project, session) =>
    getJSON(
      `/api/timeline?project=${encodeURIComponent(project)}&session=${encodeURIComponent(session)}`
    ),
  agents: (project) => getJSON(`/api/agents?project=${encodeURIComponent(project)}`),
  overview: () => getJSON("/api/overview"),
  runs: () => getJSON("/api/runs"),
  run: (project, prompt, opts = {}) =>
    postJSON("/api/run", {
      project,
      prompt,
      resume: opts.resume,
      dryRun: opts.dryRun,
    }),
  stop: (runId) => postJSON("/api/stop", { runId }),
};

// Open the live SSE stream. Returns the EventSource (call .close() to stop).
export function openLive(project, handlers = {}) {
  const es = new EventSource(`/api/live?project=${encodeURIComponent(project)}`);
  es.addEventListener("session", (e) => handlers.onSession?.(JSON.parse(e.data)));
  es.addEventListener("events", (e) => handlers.onEvents?.(JSON.parse(e.data)));
  es.addEventListener("idle", (e) => handlers.onIdle?.(JSON.parse(e.data)));
  es.onerror = (e) => handlers.onError?.(e);
  return es;
}
