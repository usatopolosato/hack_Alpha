export type Session = { tunnelUrl: string; sessionToken: string }

export function parseSession(text: string, now = Date.now()): Session {
  if (text.length > 16000) throw new Error("Session data is too large.")
  let data: unknown
  try { data = JSON.parse(text.trim()) } catch { throw new Error("Invalid session JSON.") }
  if (!data || typeof data !== "object") throw new Error("Invalid session JSON.")
  const value = data as Record<string, unknown>
  if (typeof value.tunnelUrl !== "string" || typeof value.sessionToken !== "string" || !value.sessionToken.trim() || value.sessionToken.length > 512) throw new Error("Session must contain URL and token.")
  let url: URL
  try { url = new URL(value.tunnelUrl) } catch { throw new Error("Invalid session URL.") }
  if (url.protocol !== "https:" || !url.hostname.endsWith(".trycloudflare.com") || url.username || url.password || url.port || url.search || url.hash || !["", "/"].includes(url.pathname)) throw new Error("Invalid session URL.")
  if (value.createdAt !== undefined && (typeof value.createdAt !== "number" || !Number.isFinite(value.createdAt) || value.createdAt * 1000 > now + 60000 || now - value.createdAt * 1000 >= 7200000)) throw new Error("Session expired. Export it again from Colab.")
  return { tunnelUrl: url.origin, sessionToken: value.sessionToken.trim() }
}

export function sessionFromHash(hash: string): Session | null {
  if (!hash.startsWith("#connect=")) return null
  try {
    const encoded = hash.slice(9)
    if (encoded.length > 22000) throw new Error()
    const bytes = Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0))
    return parseSession(new TextDecoder().decode(bytes))
  } catch { throw new Error("Invalid connection link. Paste session JSON instead.") }
}
