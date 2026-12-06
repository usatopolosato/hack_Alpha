export type LlmJsonMode = "json_object" | "json_schema" | "none"

export type LlmConfig = {
  baseUrl: string
  model: string
  apiKey?: string
  timeoutMs: number
  maxTokens: number
  temperature: number
  jsonMode: LlmJsonMode
}

export type ChatRole = "system" | "user" | "assistant"
export type ChatMessage = { role: ChatRole; content: string }

export type ChatCompletionOptions = {
  schemaName?: string
  jsonSchema?: unknown
}

export interface LlmClient {
  readonly config: LlmConfig
  chat: (messages: ChatMessage[], options?: ChatCompletionOptions) => Promise<string>
  listModels: () => Promise<string[]>
}

export class LlmUnreachableError extends Error {
  readonly _tag = "LlmUnreachableError"

  constructor(
    readonly baseUrl: string,
    message = `The local model endpoint is unreachable at ${baseUrl}. Start Ollama or llama.cpp and try again.`
  ) {
    super(message)
    this.name = "LlmUnreachableError"
  }
}

export class LlmTimeoutError extends Error {
  readonly _tag = "LlmTimeoutError"

  constructor(
    readonly baseUrl: string,
    readonly timeoutMs: number
  ) {
    super(`The local model did not answer within ${Math.round(timeoutMs / 1000)} seconds.`)
    this.name = "LlmTimeoutError"
  }
}

export class LlmResponseError extends Error {
  readonly _tag = "LlmResponseError"

  constructor(
    readonly status: number,
    readonly detail: string,
    readonly retryable = status === 408 || status === 429 || status >= 500
  ) {
    super(`The local model returned HTTP ${status}${detail ? `: ${detail}` : "."}`)
    this.name = "LlmResponseError"
  }
}

const normalizeBaseUrl = (value: string): string => {
  const trimmed = value.trim().replace(/\/+$/, "")
  if (!trimmed) return "http://127.0.0.1:11434/v1"
  try {
    const url = new URL(trimmed)
    if (url.pathname === "" || url.pathname === "/") {
      url.pathname = "/v1"
      return url.toString().replace(/\/$/, "")
    }
    return trimmed
  } catch {
    return trimmed
  }
}

const numberFromEnv = (value: string | undefined, fallback: number): number => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export const loadLlmConfig = (env: Record<string, string | undefined> = process.env): LlmConfig => {
  const jsonMode = (env.LLM_JSON_MODE ?? "json_object").toLowerCase()
  const normalizedJsonMode: LlmJsonMode =
    jsonMode === "json_schema" || jsonMode === "none" ? jsonMode : "json_object"

  return {
    baseUrl: normalizeBaseUrl(
      env.LLM_BASE_URL ?? env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434/v1"
    ),
    model: env.LLM_MODEL ?? "qwen2.5-coder:14b",
    apiKey: env.LLM_API_KEY,
    timeoutMs: Math.max(1_000, numberFromEnv(env.LLM_TIMEOUT_MS, 180_000)),
    maxTokens: Math.max(128, Math.round(numberFromEnv(env.LLM_MAX_TOKENS, 700))),
    temperature: Math.min(2, Math.max(0, numberFromEnv(env.LLM_TEMPERATURE, 0))),
    jsonMode: normalizedJsonMode
  }
}

type ChatCompletionResponse = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>
    }
  }>
  error?: { message?: string } | string
}

const responseText = (payload: ChatCompletionResponse): string => {
  const content = payload.choices?.[0]?.message?.content
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content.map((part) => part.text ?? "").join("")
  }
  return ""
}

const errorDetail = (payload: unknown, fallback: string): string => {
  if (typeof payload === "object" && payload !== null) {
    const record = payload as Record<string, unknown>
    const error = record.error
    if (typeof error === "string") return error
    if (typeof error === "object" && error !== null) {
      const message = (error as Record<string, unknown>).message
      if (typeof message === "string") return message
    }
    if (typeof record.detail === "string") return record.detail
  }
  return fallback
}

export const createLlmClient = (config: LlmConfig = loadLlmConfig()): LlmClient => {
  const call = async (
    path: string,
    init: RequestInit,
    timeoutMs: number
  ): Promise<Response> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetch(`${config.baseUrl}${path}`, { ...init, signal: controller.signal })
    } catch (error) {
      if (controller.signal.aborted) {
        throw new LlmTimeoutError(config.baseUrl, timeoutMs)
      }
      throw new LlmUnreachableError(
        config.baseUrl,
        error instanceof Error && error.message
          ? `The local model endpoint is unreachable at ${config.baseUrl}: ${error.message}`
          : undefined
      )
    } finally {
      clearTimeout(timer)
    }
  }

  const listModels = async (): Promise<string[]> => {
    const response = await call("/models", { method: "GET" }, Math.min(config.timeoutMs, 3_000))
    const text = await response.text()
    if (!response.ok) {
      throw new LlmResponseError(response.status, text.slice(0, 300))
    }
    let payload: unknown
    try {
      payload = JSON.parse(text)
    } catch {
      return []
    }
    const data = (payload as { data?: Array<{ id?: unknown }> }).data
    if (!Array.isArray(data)) return []
    return data
      .map((item) => (typeof item.id === "string" ? item.id : ""))
      .filter((item) => item.length > 0)
  }

  const chat = async (
    messages: ChatMessage[],
    options: ChatCompletionOptions = {}
  ): Promise<string> => {
    const body: Record<string, unknown> = {
      model: config.model,
      messages,
      stream: false,
      temperature: config.temperature,
      max_tokens: config.maxTokens
    }

    if (config.jsonMode === "json_object") {
      body.response_format = { type: "json_object" }
    } else if (config.jsonMode === "json_schema" && options.jsonSchema) {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: options.schemaName ?? "proposal",
          strict: true,
          schema: options.jsonSchema
        }
      }
    }

    const headers: Record<string, string> = { "content-type": "application/json" }
    if (config.apiKey?.trim()) headers.authorization = `Bearer ${config.apiKey.trim()}`

    const response = await call(
      "/chat/completions",
      { method: "POST", headers, body: JSON.stringify(body) },
      config.timeoutMs
    )
    const text = await response.text()
    let payload: unknown = {}
    try {
      payload = text ? JSON.parse(text) : {}
    } catch {
      if (!response.ok) {
        throw new LlmResponseError(response.status, text.slice(0, 300))
      }
      throw new LlmResponseError(response.status, "The endpoint returned a non-JSON response.")
    }

    if (!response.ok) {
      throw new LlmResponseError(response.status, errorDetail(payload, text.slice(0, 300)))
    }

    const content = responseText(payload as ChatCompletionResponse).trim()
    if (!content) {
      throw new LlmResponseError(response.status, "The model returned an empty message.")
    }
    return content
  }

  return { config, chat, listModels }
}
