import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { Cause, Effect, Exit, Option, Schema } from "effect"
import {
  AnalyzeRequestSchema,
  TunnelConfigSchema
} from "./contracts.js"
import {
  InvalidTunnelUrl,
  TunnelClient,
  TunnelResponseError,
  TunnelTimeout,
  TunnelUnreachable,
  makeTunnelClient
} from "./tunnel-client.js"

const { layer } = makeTunnelClient()
const tunnel = Effect.runSync(Effect.provide(TunnelClient, layer))
const HOST = "127.0.0.1"
const PORT = Number(process.env.BACKEND_PORT ?? 3001)
const MAX_BODY_BYTES = 3 * 1024 * 1024

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(body))
}

const readJson = async (req: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += data.length
    if (size > MAX_BODY_BYTES) throw new Error("Request is larger than 3 MB.")
    chunks.push(data)
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"))
}

const reportError = (res: ServerResponse, error: unknown) => {
  if (error instanceof InvalidTunnelUrl) return send(res, 400, { error: error.message, tag: error._tag })
  if (error instanceof TunnelTimeout) return send(res, 504, { error: error.message, tag: error._tag })
  if (error instanceof TunnelUnreachable) return send(res, 502, { error: error.message, tag: error._tag })
  if (error instanceof TunnelResponseError) return send(res, 502, { error: error.message, tag: error._tag })
  return send(res, 400, { error: error instanceof Error ? error.message : "The request could not be processed." })
}

const runEffect = async <A, E>(program: Effect.Effect<A, E>): Promise<A> => {
  const exit = await Effect.runPromiseExit(program)
  if (Exit.isSuccess(exit)) return exit.value
  const failure = Cause.failureOption(exit.cause)
  if (Option.isSome(failure)) throw failure.value
  throw Cause.squash(exit.cause)
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `${HOST}:${PORT}`}`)

  if (req.method === "GET" && url.pathname === "/api/ai/health") {
    try { return send(res, 200, await runEffect(tunnel.health())) }
    catch (error) { return reportError(res, error) }
  }

  if (req.method === "GET" && url.pathname === "/api/ai/config") {
    return send(res, 200, tunnel.getConfig())
  }

  if (req.method === "PUT" && url.pathname === "/api/ai/config") {
    try {
      const config = Schema.decodeUnknownSync(TunnelConfigSchema)(await readJson(req))
      const saved = await runEffect(tunnel.setConfig(config))
      return send(res, 200, saved)
    } catch (error) {
      return reportError(res, error)
    }
  }

  if (req.method === "POST" && url.pathname === "/api/ai/analyze") {
    try {
      const input = Schema.decodeUnknownSync(AnalyzeRequestSchema)(await readJson(req))
      const accepted = await runEffect(tunnel.submit(input))
      return send(res, 202, accepted)
    } catch (error) {
      return reportError(res, error)
    }
  }

  const statusMatch = url.pathname.match(/^\/api\/ai\/status\/([^/]+)$/)
  if (req.method === "GET" && statusMatch) {
    try {
      const result = await runEffect(tunnel.status(decodeURIComponent(statusMatch[1])))
      return send(res, 200, result)
    } catch (error) {
      return reportError(res, error)
    }
  }

  return send(res, 404, { error: "Route not found." })
})

server.listen(PORT, HOST, () => {
  console.log(`Prototype API listening at http://${HOST}:${PORT}`)
})
