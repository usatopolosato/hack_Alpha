import type { AnalysisResult, Recommendation } from "../contracts.js"
import {
  LlmResponseError,
  LlmTimeoutError,
  LlmUnreachableError,
  type LlmClient
} from "./llm-client.js"
import { buildProposalMessages } from "./prompt.js"
import {
  ProposalValidationError,
  parseProposal,
  proposalJsonSchema,
  validateProposalPolicy,
  type Proposal
} from "./proposal.js"
import {
  diagnose,
  DEFAULT_AUDIT_THRESHOLDS,
  type AuditThresholds,
  type DiagnosticSignal,
  type Process,
  type ProcessStep
} from "./process.js"

export type HarnessOptions = {
  client: LlmClient
  thresholds?: AuditThresholds
  maxRetries?: number
}

export type HarnessOutcome = {
  result: AnalysisResult
  modelCalls: number
  retries: number
  fallbacks: number
  signalCount: number
}

const signalLabel = (code: DiagnosticSignal["code"]): string => {
  if (code === "HIGH_WAITING") return "High waiting time"
  if (code === "HIGH_LABOR") return "High share of active manual work"
  return "Elevated error rate"
}

const issueIdFor = (signal: DiagnosticSignal): string =>
  `local-${signal.stepId}-${signal.code.toLowerCase()}`

const fallbackRecommendation = (
  step: ProcessStep,
  signal: DiagnosticSignal,
  retries: number,
  lastError: string
): Recommendation => ({
  id: `${issueIdFor(signal)}-fallback`,
  issueId: issueIdFor(signal),
  stepId: step.step_id,
  methodName: "No automated change",
  technology: "none",
  rationale:
    `The local model did not return a proposal that passed schema and automation-policy checks ` +
    `after ${retries} ${retries === 1 ? "retry" : "retries"}. No change is applied. ` +
    `Last validation result: ${lastError}`.slice(0, 1_200),
  limitation:
    "This signal still needs analyst review. No processing-time, waiting-time, hours, or cost " +
    "effect is assumed by this fallback.",
  needsManualReview: true
})

const recommendationFromProposal = (
  proposal: Proposal,
  signal: DiagnosticSignal
): Recommendation => ({
  id: `${issueIdFor(signal)}-proposal`,
  issueId: issueIdFor(signal),
  stepId: signal.stepId,
  methodName: proposal.methodName,
  technology: proposal.technology,
  rationale: proposal.rationale,
  limitation: proposal.limitation,
  ...(proposal.processingAssumption
    ? { processingAssumption: proposal.processingAssumption }
    : {}),
  ...(proposal.waitingAssumption
    ? { waitingAssumption: proposal.waitingAssumption }
    : {}),
  ...(proposal.humanControl ? { humanControl: proposal.humanControl } : {})
})

const summarize = (
  process: Process,
  signals: DiagnosticSignal[],
  recommendations: Recommendation[],
  fallbacks: number
): string => {
  if (signals.length === 0) {
    return (
      `No material changes are proposed for "${process.name}": no step crossed the configured ` +
      "waiting, active-work, or error-rate thresholds. This is a valid outcome."
    )
  }

  const stepCount = new Set(signals.map((signal) => signal.stepId)).size
  const validated = recommendations.length - fallbacks
  const parts = [
    `Reviewed ${signals.length} diagnostic ${signals.length === 1 ? "signal" : "signals"} ` +
      `across ${stepCount} ${stepCount === 1 ? "step" : "steps"} locally.`
  ]
  if (validated > 0) {
    parts.push(
      `${validated} ${validated === 1 ? "proposal passed" : "proposals passed"} schema and ` +
        "automation-policy checks."
    )
  } else {
    parts.push("No proposal passed schema and automation-policy checks.")
  }
  if (fallbacks > 0) {
    parts.push(
      `${fallbacks} ${fallbacks === 1 ? "signal uses" : "signals use"} a safe no-change fallback ` +
        "and must be reviewed manually."
    )
  }
  return parts.join(" ")
}

export const runLocalHarness = async (
  process: Process,
  options: HarnessOptions
): Promise<HarnessOutcome> => {
  const thresholds = options.thresholds ?? DEFAULT_AUDIT_THRESHOLDS
  const maxRetries = Math.min(3, Math.max(0, Math.trunc(options.maxRetries ?? 3)))
  const signals = diagnose(process, thresholds)
  const steps = new Map(process.steps.map((step) => [step.step_id, step]))

  if (signals.length === 0) {
    return {
      result: {
        summary: summarize(process, signals, [], 0),
        issues: [],
        recommendations: [],
        isOptimal: true,
        provider: "local",
        model: options.client.config.model
      },
      modelCalls: 0,
      retries: 0,
      fallbacks: 0,
      signalCount: 0
    }
  }

  const issues: Array<AnalysisResult["issues"][number]> = []
  const recommendations: Recommendation[] = []
  const warnings: string[] = []
  let modelCalls = 0
  let retries = 0
  let fallbacks = 0

  for (const signal of signals) {
    const step = steps.get(signal.stepId)
    if (!step) {
      throw new Error(`Diagnostic signal points to unknown step "${signal.stepId}".`)
    }

    issues.push({
      id: issueIdFor(signal),
      title: `${signalLabel(signal.code)} at "${step.name}"`,
      severity: signal.severity,
      stepId: step.step_id,
      signal: `${signal.code}: ${signal.evidence}`,
      evidence: signal.evidence
    })

    let accepted: Proposal | undefined
    let previousResponse: string | undefined
    let feedback: string | undefined
    let lastError = "No answer was received."

    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      const messages = buildProposalMessages({
        process,
        step,
        signal,
        feedback,
        previousResponse
      })

      let text: string
      try {
        modelCalls += 1
        text = await options.client.chat(messages, {
          schemaName: "process_improvement_proposal",
          jsonSchema: proposalJsonSchema
        })
      } catch (error) {
        if (error instanceof LlmUnreachableError || error instanceof LlmTimeoutError) {
          throw error
        }
        if (error instanceof LlmResponseError && !error.retryable) {
          throw error
        }
        lastError = error instanceof Error ? error.message : String(error)
        feedback = lastError
        if (attempt < maxRetries) retries += 1
        continue
      }

      try {
        const proposal = parseProposal(text)
        const check = validateProposalPolicy(proposal, step)
        if (!check.ok) throw new ProposalValidationError(check.reason)
        accepted = check.proposal
        break
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error)
        previousResponse = text
        feedback = lastError
        if (attempt < maxRetries) retries += 1
      }
    }

    if (accepted) {
      recommendations.push(recommendationFromProposal(accepted, signal))
    } else {
      fallbacks += 1
      recommendations.push(
        fallbackRecommendation(step, signal, maxRetries, lastError)
      )
      warnings.push(
        `${signal.code} at step "${step.step_id}" used a safe no-change fallback: ${lastError}`
      )
    }
  }

  return {
    result: {
      summary: summarize(process, signals, recommendations, fallbacks),
      issues,
      recommendations,
      isOptimal: false,
      provider: "local",
      model: options.client.config.model,
      ...(warnings.length > 0 ? { warnings } : {})
    },
    modelCalls,
    retries,
    fallbacks,
    signalCount: signals.length
  }
}
