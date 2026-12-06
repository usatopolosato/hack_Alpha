import { Schema } from "effect"
import { TECHNOLOGIES, Technology } from "../contracts.js"
import type { ProcessStep } from "./process.js"

export const ProposalSchema = Schema.Struct({
  methodName: Schema.String.pipe(Schema.minLength(3), Schema.maxLength(120)),
  technology: Technology,
  rationale: Schema.String.pipe(Schema.minLength(20), Schema.maxLength(1_200)),
  limitation: Schema.String.pipe(Schema.minLength(10), Schema.maxLength(800)),
  processingAssumption: Schema.optional(Schema.String.pipe(Schema.maxLength(500))),
  waitingAssumption: Schema.optional(Schema.String.pipe(Schema.maxLength(500))),
  humanControl: Schema.optional(Schema.String.pipe(Schema.maxLength(500)))
})
export type Proposal = typeof ProposalSchema.Type

export class ProposalValidationError extends Error {
  readonly _tag = "ProposalValidationError"

  constructor(message: string) {
    super(message)
    this.name = "ProposalValidationError"
  }
}

export const proposalJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["methodName", "technology", "rationale", "limitation"],
  properties: {
    methodName: { type: "string", minLength: 3, maxLength: 120 },
    technology: { type: "string", enum: [...TECHNOLOGIES] },
    rationale: { type: "string", minLength: 20, maxLength: 1_200 },
    limitation: { type: "string", minLength: 10, maxLength: 800 },
    processingAssumption: { type: "string", maxLength: 500 },
    waitingAssumption: { type: "string", maxLength: 500 },
    humanControl: { type: "string", maxLength: 500 }
  }
} as const

const OPTIONAL_FIELDS = [
  "processingAssumption",
  "waitingAssumption",
  "humanControl"
] as const

export const extractJsonObject = (text: string): unknown => {
  const withoutFences = text
    .replace(/^\s*```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim()
  const start = withoutFences.indexOf("{")
  const end = withoutFences.lastIndexOf("}")
  if (start < 0 || end <= start) {
    throw new ProposalValidationError("The model response does not contain a JSON object.")
  }
  try {
    return JSON.parse(withoutFences.slice(start, end + 1))
  } catch (error) {
    throw new ProposalValidationError(
      `The model response is not valid JSON: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

export const parseProposal = (text: string): Proposal => {
  const parsed = extractJsonObject(text)
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new ProposalValidationError("The model response must be a JSON object.")
  }

  const normalized: Record<string, unknown> = { ...(parsed as Record<string, unknown>) }
  for (const key of OPTIONAL_FIELDS) {
    const value = normalized[key]
    if (value === null || value === undefined) {
      delete normalized[key]
    } else if (typeof value === "string" && !value.trim()) {
      delete normalized[key]
    }
  }
  for (const [key, value] of Object.entries(normalized)) {
    if (typeof value === "string") normalized[key] = value.trim().replace(/\s+/g, " ")
  }

  const technology = normalized.technology
  if (
    typeof technology !== "string" ||
    !(TECHNOLOGIES as readonly string[]).includes(technology)
  ) {
    throw new ProposalValidationError(
      `technology ${JSON.stringify(technology)} is invalid. Use exactly one of: ` +
        `${TECHNOLOGIES.join(", ")}. Do not copy automation_policy into technology.`
    )
  }

  try {
    return Schema.decodeUnknownSync(ProposalSchema, { onExcessProperty: "error" })(normalized)
  } catch (error) {
    throw new ProposalValidationError(
      `The proposal does not match the required schema: ${
        error instanceof Error ? error.message.replace(/\s+/g, " ").slice(0, 700) : String(error)
      }`
    )
  }
}

export type ProposalCheck =
  | { ok: true; proposal: Proposal }
  | { ok: false; reason: string }

export const validateProposalPolicy = (proposal: Proposal, step: ProcessStep): ProposalCheck => {
  const automated = proposal.technology !== "manual" && proposal.technology !== "none"

  if (step.automation_policy === "manual_only" && automated) {
    return {
      ok: false,
      reason:
        `Step "${step.step_id}" is manual_only, so technology "${proposal.technology}" is forbidden. ` +
        'Use "manual" or "none" and do not propose automation of execution.'
    }
  }

  if (step.automation_policy === "manual_only" && proposal.processingAssumption) {
    return {
      ok: false,
      reason:
        `Step "${step.step_id}" is manual_only: do not claim a processing-time reduction. ` +
        "Only organisational waiting changes are allowed."
    }
  }

  if (
    step.automation_policy === "human_review" &&
    automated &&
    !proposal.humanControl
  ) {
    return {
      ok: false,
      reason:
        `Step "${step.step_id}" is human_review: an automated proposal must include ` +
        "a concrete humanControl."
    }
  }

  if (proposal.technology === "ocr_llm_human_review" && !proposal.humanControl) {
    return {
      ok: false,
      reason:
        'Technology "ocr_llm_human_review" requires a concrete humanControl because a person ' +
        "must check the extracted result."
    }
  }

  if (
    proposal.technology === "none" &&
    (proposal.processingAssumption || proposal.waitingAssumption)
  ) {
    return {
      ok: false,
      reason:
        'Technology "none" means no change: omit processingAssumption and waitingAssumption.'
    }
  }

  return { ok: true, proposal }
}
