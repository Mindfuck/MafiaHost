export async function api(path: string, body?: unknown) {
  const res = await fetch('/api/' + path, {
    headers: { 'x-mafia': 'setup', 'content-type': 'application/json' },
    method: body === undefined ? 'GET' : 'POST',
    body: JSON.stringify(body),
  })
  const data = await res.json()
  if (!res.ok) throw Error(data.error)
  return data
}
