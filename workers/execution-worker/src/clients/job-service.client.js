export function createJobServiceClient({
  baseUrl,
  token,
  timeoutMs = 5000,
  fetchImpl = globalThis.fetch,
}) {
  async function post(path, body = {}) {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'X-Internal-Service-Token': token },
      body: JSON.stringify(body),
      signal: globalThis.AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`Job Service callback returned ${response.status}`);
    return response.json();
  }
  return {
    startJob: (id) => post(`/internal/jobs/${encodeURIComponent(id)}/start`),
    completeJob: (id, payload) =>
      post(`/internal/jobs/${encodeURIComponent(id)}/complete`, payload),
  };
}
