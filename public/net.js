// net.js — talk to the local server.

export async function getJSON(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error(`${url} -> ${r.status}`);
  return r.json();
}

export const api = {
  projects: () => getJSON("/api/projects"),
  sessions: (project) => getJSON(`/api/sessions?project=${encodeURIComponent(project)}`),
  timeline: (project, session) =>
    getJSON(
      `/api/timeline?project=${encodeURIComponent(project)}&session=${encodeURIComponent(session)}`
    ),
  agents: (project) => getJSON(`/api/agents?project=${encodeURIComponent(project)}`),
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
