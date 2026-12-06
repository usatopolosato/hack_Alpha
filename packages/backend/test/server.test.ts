import { afterAll, beforeAll, describe, expect, it } from "bun:test"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { createAiServer } from "../src/app.js"
import { createLlmClient } from "../src/local/llm-client.js"
import { loadProcessFixture, startFakeLlm, type FakeLlm } from "./helpers.js"

const proposalFor = (userMessage: string): string => {
  const manualOnly = userMessage.includes('"automation_policy": "manual_only"')
  const humanReview = userMessage.includes('"automation_policy": "human_review"')
  return JSON.stringify({
    methodName: manualOnly ? "Queue ownership redesign" : "Narrow document automation",
    technology: manualOnly ? "manual" : humanReview ? "classic_ml" : "rpa",
    rationale:
      "This method addresses the observed signal in the step while keeping the analyst responsible for the outcome.",
    limitation:
      "The effect depends on implementation quality and adoption, so a measured pilot is still required.",
    ...(manualOnly
      ? {
          waitingAssumption:
            "Queue ownership and batching may reduce waiting, subject to validation."
        }
      : {
          processingAssumption:
            "A timed pilot must validate the expected processing-time change before applying it."
        }),
    ...(humanReview
      ? {
          humanControl:
            "A credit analyst checks every automated classification before it is released."
        }
      : {})
  })
}

describe("local AI HTTP path", () => {
  let fake: FakeLlm
  let server: Server
  let baseUrl: string

  beforeAll(async () => {
    fake = await startFakeLlm((body) => {
      const userMessage =
        body.messages.find((message: { role: string }) => message.role === "user")?.content ?? ""
      return proposalFor(userMessage)
    })
    const client = createLlmClient({
      baseUrl: fake.baseUrl,
      model: "fake-model",
      timeoutMs: 2_000,
      maxTokens: 700,
      temperature: 0,
      jsonMode: "json_object"
    })
    server = createAiServer({ mode: "local", llmClient: client, maxRetries: 1 })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    })
    await fake.close()
  })

  const postAnalyze = async (id: "P001" | "P002" | "P003") => {
    const process = await loadProcessFixture(id)
    return fetch(`${baseUrl}/api/ai/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: `${id}.json`,
        format: "json",
        content: JSON.stringify(process)
      })
    })
  }

  const waitForJob = async (jobId: string) => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const response = await fetch(`${baseUrl}/api/ai/status/${jobId}`)
      const job = await response.json()
      if (job.status !== "pending") return job
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error(`Job ${jobId} did not finish in time.`)
  }

  it("reports local mode and a reachable model without exposing a tunnel", async () => {
    const config = await fetch(`${baseUrl}/api/ai/config`).then((response) => response.json())
    expect(config.mode).toBe("local")
    expect(config.local.model).toBe("fake-model")
    expect(config.local.baseUrl).toBe(fake.baseUrl)

    const status = await fetch(`${baseUrl}/api/ai/local/status`).then((response) =>
      response.json()
    )
    expect(status.reachable).toBe(true)
    expect(status.ready).toBe(true)
    expect(status.modelAvailable).toBe(true)
    expect(status.models).toContain("fake-model")
  })

  it("runs the whole P001 path through submit and status", async () => {
    const response = await postAnalyze("P001")
    expect(response.status).toBe(202)
    const { job_id } = await response.json()
    expect(job_id.startsWith("local-")).toBe(true)

    const job = await waitForJob(job_id)
    expect(job.status).toBe("completed")
    expect(job.result.issues).toHaveLength(7)
    expect(job.result.recommendations).toHaveLength(7)
    expect(job.result.provider).toBe("local")
    expect(job.result.isOptimal).toBe(false)
    expect(
      fake.calls.filter((call) => call.path.endsWith("/chat/completions"))
    ).toHaveLength(7)
  })

  it("short-circuits P003 without another model call", async () => {
    const callsBefore = fake.calls.length
    const response = await postAnalyze("P003")
    expect(response.status).toBe(202)
    const { job_id } = await response.json()

    const job = await waitForJob(job_id)
    expect(job.status).toBe("completed")
    expect(job.result.isOptimal).toBe(true)
    expect(job.result.issues).toEqual([])
    expect(job.result.recommendations).toEqual([])
    expect(fake.calls).toHaveLength(callsBefore)
  })

  it("switches modes explicitly", async () => {
    const switched = await fetch(`${baseUrl}/api/ai/mode`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "tunnel" })
    })
    expect(switched.status).toBe(200)
    const config = await fetch(`${baseUrl}/api/ai/config`).then((response) => response.json())
    expect(config.mode).toBe("tunnel")

    await fetch(`${baseUrl}/api/ai/mode`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "local" })
    })
  })

  it("rejects invalid JSON and BPMN in local mode with an actionable message", async () => {
    const invalid = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "broken.json",
        format: "json",
        content: "{}"
      })
    })
    expect(invalid.status).toBe(400)

    const bpmn = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fileName: "process.bpmn",
        format: "bpmn",
        content: "<definitions />"
      })
    })
    expect(bpmn.status).toBe(400)
    const body = await bpmn.json()
    expect(body.error).toContain("JSON process")
  })
})
