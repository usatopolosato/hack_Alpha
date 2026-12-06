import { describe, expect, it } from "bun:test"
import {
  createLlmClient,
  LlmResponseError,
  LlmTimeoutError,
  type LlmConfig
} from "../src/local/llm-client.js"
import { startFakeLlm } from "./helpers.js"

const configFor = (baseUrl: string, timeoutMs = 2_000): LlmConfig => ({
  baseUrl,
  model: "fake-model",
  timeoutMs,
  maxTokens: 321,
  temperature: 0,
  jsonMode: "json_object"
})

describe("OpenAI-compatible local LLM client", () => {
  it("sends deterministic generation settings and parses the message", async () => {
    const fake = await startFakeLlm(() => '{"methodName":"Test"}')
    try {
      const client = createLlmClient(configFor(fake.baseUrl))
      const text = await client.chat([
        { role: "system", content: "Return JSON." },
        { role: "user", content: "Signal" }
      ])

      expect(text).toBe('{"methodName":"Test"}')
      const call = fake.calls[0]
      expect(call.path).toBe("/v1/chat/completions")
      expect(call.body.model).toBe("fake-model")
      expect(call.body.temperature).toBe(0)
      expect(call.body.max_tokens).toBe(321)
      expect(call.body.stream).toBe(false)
      expect(call.body.response_format).toEqual({ type: "json_object" })
      expect(call.body.messages).toHaveLength(2)
    } finally {
      await fake.close()
    }
  })

  it("lists models from the OpenAI-compatible endpoint", async () => {
    const fake = await startFakeLlm()
    try {
      const client = createLlmClient(configFor(fake.baseUrl))
      expect(await client.listModels()).toEqual(["fake-model"])
    } finally {
      await fake.close()
    }
  })

  it("surfaces retryable HTTP errors with the endpoint detail", async () => {
    const fake = await startFakeLlm(
      () => Response.json({ error: { message: "model is loading" } }, { status: 503 })
    )
    try {
      const client = createLlmClient(configFor(fake.baseUrl))
      let error: unknown
      try {
        await client.chat([{ role: "user", content: "hello" }])
      } catch (cause) {
        error = cause
      }
      expect(error).toBeInstanceOf(LlmResponseError)
      expect((error as LlmResponseError).status).toBe(503)
      expect((error as LlmResponseError).retryable).toBe(true)
      expect((error as Error).message).toContain("model is loading")
    } finally {
      await fake.close()
    }
  })

  it("times out instead of holding the request forever", async () => {
    const fake = await startFakeLlm(async () => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      return "{}"
    })
    try {
      const client = createLlmClient(configFor(fake.baseUrl, 60))
      await expect(
        client.chat([{ role: "user", content: "hello" }])
      ).rejects.toBeInstanceOf(LlmTimeoutError)
    } finally {
      await fake.close()
    }
  })
})
