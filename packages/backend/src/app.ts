import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { Cause, Effect, Exit, Option, Schema } from "effect"
import {
  AnalyzeRequestSchema,
  SetAiModeSchema,
  TunnelConfigSchema,
  type AiMode,
  type AnalysisResult
} from "./contracts.js"
import {
  InvalidTunnelUrl,
  TunnelClient,
  TunnelResponseError,
  TunnelTimeout,
  TunnelUnreachable,
  makeTunnelClient
} from "./tunnel-client.js"
import { createLlmClient, type LlmClient, type LlmConfig } from "./local/llm-client.js"
import { createLocalJobService } from "./local/job-service.js"
import {
  decodeProcess,
  diagnose,
  DEFAULT_AUDIT_THRESHOLDS,
  InvalidProcessError,
  type AuditThresholds
} from "./local/process.js"

const HOST = "127.0.0.1"
const PORT = Number(process.env.BACKEND_PORT ?? 3001)
const MAX_BODY_BYTES = 3 * 1024 * 1024

export type CreateAiServerOptions = {
  mode?: AiMode
  llmClient?: LlmClient
  llmConfig?: LlmConfig
  maxRetries?: number
  thresholds?: AuditThresholds
}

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
  if (error instanceof InvalidTunnelUrl) {
    return send(res, 400, { error: error.message, tag: error._tag })
  }
  if (error instanceof InvalidProcessError) {
    return send(res, 400, { error: error.message, tag: error._tag })
  }
  if (error instanceof TunnelTimeout) {
    return send(res, 504, { error: error.message, tag: error._tag })
  }
  if (error instanceof TunnelUnreachable) {
    return send(res, 502, { error: error.message, tag: error._tag })
  }
  if (error instanceof TunnelResponseError) {
    return send(res, 502, { error: error.message, tag: error._tag })
  }
  return send(res, 400, {
    error: error instanceof Error ? error.message : "The request could not be processed."
  })
}

const runEffect = async <A, E>(program: Effect.Effect<A, E>): Promise<A> => {
  const exit = await Effect.runPromiseExit(program)
  if (Exit.isSuccess(exit)) return exit.value
  const failure = Cause.failureOption(exit.cause)
  if (Option.isSome(failure)) throw failure.value
  throw Cause.squash(exit.cause)
}

const localAnalysisPath = async (
  body: unknown,
  local: ReturnType<typeof createLocalJobService>,
  res: ServerResponse
) => {
  const input = Schema.decodeUnknownSync(AnalyzeRequestSchema)(body)
  if (input.format !== "json") {
    return send(res, 400, {
      error:
        "Local analysis needs a JSON process with timing fields. Switch to Colab tunnel mode " +
        "for BPMN text, or import the supplied JSON process format."
    })
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.content)
  } catch {
    return send(res, 400, {
      error: "The uploaded process is not valid JSON."
    })
  }

  const process = decodeProcess(parsed)
  const accepted = local.submit(process)
  return send(res, 202, accepted)
}

const signalTitle = (code: "HIGH_WAITING" | "HIGH_LABOR" | "HIGH_ERROR_RATE"): string => {
  if (code === "HIGH_WAITING") return "High waiting time"
  if (code === "HIGH_LABOR") return "High share of active work"
  return "Elevated error rate"
}

const deterministicAudit = (body: unknown, thresholds: AuditThresholds): AnalysisResult => {
  const input = Schema.decodeUnknownSync(AnalyzeRequestSchema)(body)
  if (input.format !== "json") {
    throw new InvalidProcessError(
      "Deterministic audit needs a JSON process with timing fields. BPMN stays available through the optional AI path."
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(input.content)
  } catch {
    throw new InvalidProcessError("The uploaded process is not valid JSON.")
  }

  const process = decodeProcess(parsed)
  const signals = diagnose(process, thresholds)
  const stepCount = new Set(signals.map((signal) => signal.stepId)).size
  const issues = signals.map((signal) => ({
    id: `local-${signal.stepId}-${signal.code.toLowerCase()}`,
    title: `${signalTitle(signal.code)} at "${signal.stepName}"`,
    severity: signal.severity,
    stepId: signal.stepId,
    signal: `${signal.code}: ${signal.evidence}`,
    evidence: signal.evidence
  }))

  return {
    summary:
      signals.length === 0
        ? `No material changes are proposed for "${process.name}": no step crossed the configured waiting, active-work, or error-rate thresholds. This is a valid outcome.`
        : `Deterministic audit of "${process.name}" found ${signals.length} signal${signals.length === 1 ? "" : "s"} across ${stepCount} step${stepCount === 1 ? "" : "s"}. No AI model was called; proposals need the local model or analyst input.`,
    issues,
    recommendations: [],
    isOptimal: signals.length === 0,
    provider: "deterministic",
    model: "none"
  }
}

export const createAiServer = (options: CreateAiServerOptions = {}) => {
  const llm = options.llmClient ?? createLlmClient(options.llmConfig)
  const retriesFromEnv = Number(process.env.LLM_MAX_RETRIES ?? 3)
  const local = createLocalJobService({
    client: llm,
    maxRetries: options.maxRetries ?? (Number.isFinite(retriesFromEnv) ? retriesFromEnv : 3),
    thresholds: options.thresholds
  })

  const { layer } = makeTunnelClient()
  const tunnel = Effect.runSync(Effect.provide(TunnelClient, layer))
  let mode: AiMode =
    options.mode ?? (process.env.AI_MODE === "tunnel" ? "tunnel" : "local")

  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? `${HOST}:${PORT}`}`)

    if (req.method === "GET" && url.pathname === "/api/ai/config") {
      return send(res, 200, {
        mode,
        ...tunnel.getConfig(),
        local: {
          baseUrl: llm.config.baseUrl,
          model: llm.config.model
        }
      })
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

    if (req.method === "PUT" && url.pathname === "/api/ai/mode") {
      try {
        const input = Schema.decodeUnknownSync(SetAiModeSchema)(await readJson(req))
        mode = input.mode
        return send(res, 200, { mode })
      } catch (error) {
        return reportError(res, error)
      }
    }

    if (req.method === "GET" && url.pathname === "/api/ai/local/status") {
      return send(res, 200, await local.probe())
    }

    if (req.method === "POST" && url.pathname === "/api/ai/diagnose") {
      try {
        const thresholds = options.thresholds ?? DEFAULT_AUDIT_THRESHOLDS
        return send(res, 200, deterministicAudit(await readJson(req), thresholds))
      } catch (error) {
        return reportError(res, error)
      }
    }

    if (req.method === "POST" && url.pathname === "/api/ai/analyze") {
      try {
        const body = await readJson(req)
        if (mode === "local") return await localAnalysisPath(body, local, res)

        const input = Schema.decodeUnknownSync(AnalyzeRequestSchema)(body)
        const accepted = await runEffect(tunnel.submit(input))
        return send(res, 202, accepted)
      } catch (error) {
        return reportError(res, error)
      }
    }

    const statusMatch = url.pathname.match(/^\/api\/ai\/status\/([^/]+)$/)
    if (req.method === "GET" && statusMatch) {
      try {
        const jobId = decodeURIComponent(statusMatch[1])
        if (local.has(jobId)) return send(res, 200, local.status(jobId))
        if (jobId.startsWith("local-")) {
          return send(res, 404, {
            error: "Local analysis job was not found in this backend session."
          })
        }
        const result = await runEffect(tunnel.status(jobId))
        return send(res, 200, result)
      } catch (error) {
        return reportError(res, error)
      }
    }

    return send(res, 404, { error: "Route not found." })
  })
}

export const startAiServer = (options: CreateAiServerOptions = {}) => {
  const server = createAiServer(options)
  server.listen(PORT, HOST, () => {
    console.log(
      `Prototype API listening at http://${HOST}:${PORT} (${options.mode ?? process.env.AI_MODE ?? "local"} AI mode)`
    )
  })
  return server
}
