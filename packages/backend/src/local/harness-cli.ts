import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { createLlmClient, loadLlmConfig } from "./llm-client.js"
import { runLocalHarness } from "./harness.js"
import { decodeProcess, diagnose, describeThresholds } from "./process.js"

const USAGE = [
  "Usage: bun run harness <process.json> [--dry-run]",
  "",
  "Runs the deterministic audit and, unless --dry-run is set, the local LLM harness.",
  "Configure the endpoint with LLM_BASE_URL (default http://127.0.0.1:11434/v1)",
  "and LLM_MODEL (default qwen2.5-coder:14b)."
].join("\n")

const main = async (): Promise<number> => {
  const args: string[] = process.argv.slice(2)
  const dryRun = args.includes("--dry-run")
  const file = args.find((arg: string) => !arg.startsWith("--"))

  if (!file) {
    console.error(USAGE)
    return 2
  }

  const path = resolve(file)
  let content: string
  try {
    content = await readFile(path, "utf8")
  } catch {
    console.error(`Could not read process file: ${path}`)
    return 2
  }

  let auditProcess
  try {
    auditProcess = decodeProcess(JSON.parse(content))
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 2
  }

  const signals = diagnose(auditProcess)
  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          process_id: auditProcess.process_id,
          name: auditProcess.name,
          thresholds: describeThresholds({
            waitingSharePct: 15,
            activeSharePct: 20,
            errorRateThreshold: 0.05,
            minWaitingMin: 10,
            minProcessingMin: 5
          }),
          signal_count: signals.length,
          signals
        },
        null,
        2
      )
    )
    return 0
  }

  const client = createLlmClient(loadLlmConfig())
  try {
    const outcome = await runLocalHarness(auditProcess, { client })
    console.log(
      JSON.stringify(
        {
          ...outcome.result,
          harness: {
            model_calls: outcome.modelCalls,
            retries: outcome.retries,
            fallbacks: outcome.fallbacks,
            signal_count: outcome.signalCount
          }
        },
        null,
        2
      )
    )
    return outcome.fallbacks > 0 ? 1 : 0
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    return 1
  }
}

process.exitCode = await main()
