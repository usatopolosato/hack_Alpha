import { describe, expect, it } from "bun:test"
import { decodeProcess, diagnose, InvalidProcessError } from "../src/local/process.js"
import { loadProcessFixture } from "./helpers.js"

describe("process schema and deterministic diagnosis", () => {
  it("decodes the supplied P001 process and finds only threshold signals", async () => {
    const process = decodeProcess(await loadProcessFixture("P001"))
    const signals = diagnose(process)

    expect(process.steps).toHaveLength(6)
    expect(signals).toHaveLength(7)
    expect(signals.map((signal) => `${signal.stepId}:${signal.code}`)).toEqual([
      "s1:HIGH_WAITING",
      "s2:HIGH_WAITING",
      "s2:HIGH_LABOR",
      "s2:HIGH_ERROR_RATE",
      "s4:HIGH_WAITING",
      "s4:HIGH_LABOR",
      "s5:HIGH_WAITING"
    ])
    expect(signals.every((signal) => signal.evidence.length > 20)).toBe(true)
  })

  it("returns no signals for the optimal P003 process", async () => {
    const process = decodeProcess(await loadProcessFixture("P003"))
    expect(diagnose(process)).toEqual([])
  })

  it("rejects duplicate step ids and unknown next steps", () => {
    expect(() =>
      decodeProcess({
        process_id: "bad",
        name: "Bad",
        monthly_volume: 1,
        hourly_cost_rub: 1,
        steps: [
          {
            step_id: "s1",
            name: "One",
            role: "Analyst",
            action_type: "other",
            processing_min: 1,
            waiting_min: 1,
            automation_policy: "allow",
            next_steps: ["missing"]
          }
        ]
      })
    ).toThrow(InvalidProcessError)

    expect(() =>
      decodeProcess({
        process_id: "bad",
        name: "Bad",
        monthly_volume: 1,
        hourly_cost_rub: 1,
        steps: [
          {
            step_id: "s1",
            name: "One",
            role: "Analyst",
            action_type: "other",
            processing_min: 1,
            waiting_min: 1,
            automation_policy: "allow",
            next_steps: []
          },
          {
            step_id: "s1",
            name: "Two",
            role: "Analyst",
            action_type: "other",
            processing_min: 1,
            waiting_min: 1,
            automation_policy: "allow",
            next_steps: []
          }
        ]
      })
    ).toThrow(/Duplicate step_id/)
  })
})
