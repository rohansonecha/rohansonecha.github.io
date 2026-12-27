// Talks to organizer/server.py. Every call resolves to JSON or throws an Error
// whose message can be shown; error.status is the HTTP status.
async function call(method, path, body) {
  const r = await fetch(`api/${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `The organizer server answered ${r.status}`), { status: r.status });
  return data;
}

export const load = () => call('GET', 'state');
export const save = (rev, draft) => call('PUT', 'draft', { rev, draft });
export const publish = (rev, message, draft) => call('POST', 'publish', { rev, message, draft });
export const restorePrevious = (rev) => call('POST', 'restore', { rev });
export const thumb = (path) => '/' + path.replace(/^images\//, 'images-sized/').replace(/\.jpe?g$/i, '-1000.webp');
export const full = (path) => '/' + path.replace(/^images\//, 'images-sized/').replace(/\.jpe?g$/i, '-2000.webp');
