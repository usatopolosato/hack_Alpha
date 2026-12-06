import { describe, expect, it } from "bun:test"
import type { LlmClient, LlmConfig } from "../src/local/llm-client.js"
import { LlmResponseError, LlmUnreachableError } from "../src/local/llm-client.js"
import { runLocalHarness } from "../src/local/harness.js"
import { decodeProcess } from "../src/local/process.js"
import { loadProcessFixture } from "./helpers.js"

const config: LlmConfig = {
  baseUrl: "http://fake.local/v1",
  model: "fake-model",
  timeoutMs: 1_000,
  maxTokens: 700,
  temperature: 0,
  jsonMode: "json_object"
}

type FakeClient = {
  client: LlmClient
  messages: Array<Array<{ role: string; content: string }>>
  calls: () => number
}

const fakeClient = (
  handler: (userMessage: string, callIndex: number) => string | Error
): FakeClient => {
  const messages: FakeClient["messages"] = []
  let count = 0
  const client: LlmClient = {
    config,
    chat: async (input) => {
      messages.push(input)
      const userMessage = input.find((message) => message.role === "user")?.content ?? ""
      const output = handler(userMessage, count)
      count += 1
      if (output instanceof Error) throw output
      return output
    },
    listModels: async () => ["fake-model"]
  }
  return { client, messages, calls: () => count }
}

const validProposalFor = (userMessage: string): string => {
  const manualOnly = userMessage.includes('"automation_policy": "manual_only"')
  const humanReview = userMessage.includes('"automation_policy": "human_review"')

  return JSON.stringify({
    methodName: manualOnly ? "Queue ownership redesign" : "Narrow document automation",
    technology: manualOnly ? "manual" : humanReview ? "classic_ml" : "rpa",
    rationale:
      "This method directly addresses the observed signal in the step while keeping the analyst responsible for the outcome.",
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

const oneSignalProcess = (policy: "allow" | "human_review" | "manual_only") =>
  decodeProcess({
    process_id: "T001",
    name: "One signal test",
    monthly_volume: 100,
    hourly_cost_rub: 1_000,
    steps: [
      {
        step_id: "s1",
        name: "Review request",
        role: "Analyst",
        action_type: "approval",
        processing_min: 0.5,
        waiting_min: 30,
        automation_policy: policy,
        next_steps: []
      }
    ]
  })

describe("local LLM harness", () => {
  it("does not call the model when the process is optimal", async () => {
    const process = decodeProcess(await loadProcessFixture("P003"))
    const fake = fakeClient(() => {
      throw new Error("The model must not be called for an optimal process.")
    })

    const outcome = await runLocalHarness(process, { client: fake.client })

    expect(fake.calls()).toBe(0)
    expect(outcome.modelCalls).toBe(0)
    expect(outcome.result.isOptimal).toBe(true)
    expect(outcome.result.issues).toEqual([])
    expect(outcome.result.recommendations).toEqual([])
    expect(outcome.result.summary).toContain("No material changes")
  })

  it("creates one structured request per P001 signal and accepts valid proposals", async () => {
    const process = decodeProcess(await loadProcessFixture("P001"))
    const fake = fakeClient((userMessage) => validProposalFor(userMessage))

    const outcome = await runLocalHarness(process, { client: fake.client })

    expect(fake.calls()).toBe(7)
    expect(outcome.signalCount).toBe(7)
    expect(outcome.result.issues).toHaveLength(7)
    expect(outcome.result.recommendations).toHaveLength(7)
    expect(outcome.fallbacks).toBe(0)
    expect(outcome.result.recommendations.every((item) => !item.needsManualReview)).toBe(true)
    expect(outcome.result.isOptimal).toBe(false)

    const manualOnly = outcome.result.recommendations.filter((item) =>
      ["s4", "s5"].includes(item.stepId)
    )
    expect(manualOnly.every((item) => ["manual", "none"].includes(item.technology))).toBe(true)
    expect(manualOnly.every((item) => !item.processingAssumption)).toBe(true)

    const humanReview = outcome.result.recommendations.find((item) => item.stepId === "s2")
    expect(humanReview?.humanControl).toBeTruthy()
  })

  it("retries with validation feedback and accepts a corrected answer", async () => {
    const process = oneSignalProcess("allow")
    const fake = fakeClient((userMessage, index) => {
      if (index === 0) return "not a json object"
      expect(userMessage).toContain("rejected")
      return validProposalFor(userMessage)
    })

    const outcome = await runLocalHarness(process, { client: fake.client, maxRetries: 3 })

    expect(fake.calls()).toBe(2)
    expect(outcome.retries).toBe(1)
    expect(outcome.fallbacks).toBe(0)
    expect(outcome.result.recommendations).toHaveLength(1)
    expect(outcome.result.recommendations[0].technology).toBe("rpa")
  })

  it("retries human_review proposals that omit a human control", async () => {
    const process = oneSignalProcess("human_review")
    const fake = fakeClient((userMessage, index) => {
      const proposal = JSON.parse(validProposalFor(userMessage))
      if (index === 0) delete proposal.humanControl
      return JSON.stringify(proposal)
    })

    const outcome = await runLocalHarness(process, { client: fake.client, maxRetries: 3 })

    expect(fake.calls()).toBe(2)
    expect(outcome.retries).toBe(1)
    expect(outcome.fallbacks).toBe(0)
    expect(outcome.result.recommendations[0].humanControl).toContain("analyst")
  })

  it("uses a safe no-change fallback after three retries on a policy violation", async () => {
    const process = oneSignalProcess("manual_only")
    const fake = fakeClient(() =>
      JSON.stringify({
        methodName: "Full RPA",
        technology: "rpa",
        rationale:
          "Automate the entire approval step so the waiting signal disappears from the process.",
        limitation: "This conflicts with the step policy and must not be applied."
      })
    )

    const outcome = await runLocalHarness(process, { client: fake.client, maxRetries: 3 })
    const fallback = outcome.result.recommendations[0]

    expect(fake.calls()).toBe(4)
    expect(outcome.retries).toBe(3)
    expect(outcome.fallbacks).toBe(1)
    expect(fallback.technology).toBe("none")
    expect(fallback.needsManualReview).toBe(true)
    expect(fallback.processingAssumption).toBeUndefined()
    expect(fallback.waitingAssumption).toBeUndefined()
    expect(outcome.result.warnings?.[0]).toContain("manual_only")
    expect(fake.messages[1][1].content).toContain("manual_only")
  })

  it("fails fast when the local endpoint is unreachable", async () => {
    const process = oneSignalProcess("allow")
    const fake = fakeClient(() => new LlmUnreachableError(config.baseUrl))

    await expect(runLocalHarness(process, { client: fake.client })).rejects.toThrow(
      /unreachable/
    )
    expect(fake.calls()).toBe(1)
  })

  it("does not retry a non-retryable HTTP error", async () => {
    const process = oneSignalProcess("allow")
    const fake = fakeClient(() => new LlmResponseError(401, "invalid api key"))

    await expect(runLocalHarness(process, { client: fake.client })).rejects.toThrow(/HTTP 401/)
    expect(fake.calls()).toBe(1)
  })
})
