import { Context, Data, Effect, Layer, Schema } from "effect"
import {
  AnalyzeRequestSchema,
  JobAcceptedSchema,
  JobStatusSchema,
  TunnelConfigSchema,
  type AnalyzeRequest,
  type JobStatus,
  type TunnelConfig
} from "./contracts.js"

export class InvalidTunnelUrl extends Data.TaggedError("InvalidTunnelUrl")<{
  readonly message: string
}> {}

export class TunnelUnreachable extends Data.TaggedError("TunnelUnreachable")<{
  readonly message: string
  readonly url: string
}> {}

export class TunnelTimeout extends Data.TaggedError("TunnelTimeout")<{
  readonly message: string
  readonly url: string
}> {}

export class TunnelResponseError extends Data.TaggedError("TunnelResponseError")<{
  readonly message: string
  readonly status: number
}> {}

export interface TunnelClientShape {
  readonly health: () => Effect.Effect<unknown, InvalidTunnelUrl | TunnelUnreachable | TunnelTimeout | TunnelResponseError>
  readonly getConfig: () => { tunnelUrl: string; tokenConfigured: boolean }
  readonly setConfig: (config: TunnelConfig) => Effect.Effect<{ configured: boolean }, InvalidTunnelUrl>
  readonly submit: (request: AnalyzeRequest) => Effect.Effect<{ job_id: string }, InvalidTunnelUrl | TunnelUnreachable | TunnelTimeout | TunnelResponseError>
  readonly status: (jobId: string) => Effect.Effect<JobStatus, InvalidTunnelUrl | TunnelUnreachable | TunnelTimeout | TunnelResponseError>
}

export class TunnelClient extends Context.Tag("TunnelClient")<
  TunnelClient,
  TunnelClientShape
>() {}

const validateTunnelUrl = (value: string): Effect.Effect<string, InvalidTunnelUrl> =>
  Effect.try({
    try: () => {
      const url = new URL(value)
      if (url.protocol !== "https:" || !url.hostname.endsWith(".trycloudflare.com")) {
        throw new Error("Use an HTTPS *.trycloudflare.com Quick Tunnel URL.")
      }
      return url.origin
    },
    catch: (cause) => new InvalidTunnelUrl({ message: cause instanceof Error ? cause.message : "Invalid tunnel URL." })
  })

export const makeTunnelClient = () => {
  let config: TunnelConfig = {
    tunnelUrl: process.env.AI_TUNNEL_URL ?? process.env.KAGGLE_TUNNEL_URL ?? "",
    sessionToken: process.env.AI_TUNNEL_TOKEN ?? process.env.KAGGLE_TUNNEL_TOKEN ?? ""
  }

  const validateConfig = (input: TunnelConfig) =>
    Effect.gen(function* () {
      const parsed = Schema.decodeUnknownSync(TunnelConfigSchema)(input)
      const tunnelUrl = yield* validateTunnelUrl(parsed.tunnelUrl)
      if (!parsed.sessionToken.trim()) {
        return yield* Effect.fail(new InvalidTunnelUrl({ message: "Paste the one-session token printed by the Colab notebook." }))
      }
      return { ...parsed, tunnelUrl }
    })

  const callTunnel = <A>(path: string, method: "GET" | "POST", body?: unknown, schema?: Schema.Schema<A>) =>
    Effect.gen(function* () {
      const active = yield* validateConfig(config)
      const url = `${active.tunnelUrl}${path}`
      const response = yield* Effect.tryPromise({
        try: () => fetch(url, {
          method,
          headers: {
            "content-type": "application/json",
            "x-session-token": active.sessionToken
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(20_000)
        }),
        catch: (cause) => {
          if (cause instanceof DOMException && cause.name === "TimeoutError") {
            return new TunnelTimeout({ message: "The Colab tunnel did not respond within 20 seconds.", url })
          }
          return new TunnelUnreachable({ message: "The Colab tunnel is unreachable. Check that the notebook and Quick Tunnel are still running.", url })
        }
      })

      if (response.status === 522 || response.status === 524 || response.status === 504) {
        return yield* Effect.fail(new TunnelTimeout({
          message: `The Cloudflare tunnel timed out (HTTP ${response.status}).`,
          url
        }))
      }
      if (response.status === 502 || response.status === 503 || response.status === 521 || response.status === 523) {
        return yield* Effect.fail(new TunnelUnreachable({
          message: `The Colab service is unreachable through the tunnel (HTTP ${response.status}).`,
          url
        }))
      }
      if (!response.ok) {
        const detail = yield* Effect.tryPromise({
          try: async () => {
            const body = await response.json() as { detail?: unknown }
            return typeof body.detail === "string" ? body.detail.slice(0, 500) : ""
          },
          catch: () => new TunnelResponseError({ message: "Unreadable error response.", status: response.status })
        })
        return yield* Effect.fail(new TunnelResponseError({
          message: `Colab returned HTTP ${response.status}. ${detail}`,
          status: response.status
        }))
      }

      const payload: unknown = yield* Effect.tryPromise({
        try: () => response.json(),
        catch: () => new TunnelUnreachable({ message: "Colab returned an unreadable response.", url })
      })
      if (!schema) return payload as A
      return yield* Effect.try({
        try: () => Schema.decodeUnknownSync(schema)(payload),
        catch: () => new TunnelResponseError({ message: "Colab returned a response that did not match the API schema.", status: response.status })
      })
    })

  const service: TunnelClientShape = {
    health: () => callTunnel("/health", "GET"),
    getConfig: () => ({ tunnelUrl: config.tunnelUrl, tokenConfigured: Boolean(config.sessionToken) }),
    setConfig: (input) =>
      Effect.gen(function* () {
        const next = { ...input, sessionToken: input.sessionToken.trim() || config.sessionToken }
        config = yield* validateConfig(next)
        return { configured: true }
      }),
    submit: (input) =>
      Effect.gen(function* () {
        const request = yield* Effect.try({
          try: () => Schema.decodeUnknownSync(AnalyzeRequestSchema)(input),
          catch: () => new InvalidTunnelUrl({ message: "The process payload is invalid." })
        })
        return yield* callTunnel("/analyze", "POST", request, JobAcceptedSchema)
      }),
    status: (jobId) => callTunnel(`/status/${encodeURIComponent(jobId)}`, "GET", undefined, JobStatusSchema)
  }

  return {
    service,
    layer: Layer.succeed(TunnelClient, service)
  }
}
