import { createServer, type IncomingHttpHeaders, type Server } from "node:http"
import type { AddressInfo } from "node:net"

export type RecordedLlmRequest = {
  path: string
  body: any
  headers: IncomingHttpHeaders
}

export type FakeLlm = {
  baseUrl: string
  calls: RecordedLlmRequest[]
  close: () => Promise<void>
}

const writeJson = (res: import("node:http").ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" })
  res.end(JSON.stringify(body))
}

export type FakeLlmHandler = (
  body: any,
  index: number
) => string | Response | Promise<string | Response>

export const startFakeLlm = async (handler?: FakeLlmHandler): Promise<FakeLlm> => {
  const calls: RecordedLlmRequest[] = []
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    }
    const raw = Buffer.concat(chunks).toString("utf8")
    let body: any = null
    try {
      body = raw ? JSON.parse(raw) : null
    } catch {
      body = raw
    }
    const path = req.url ?? "/"
    calls.push({ path, body, headers: req.headers })

    if (path.startsWith("/v1/models")) {
      return writeJson(res, 200, {
        object: "list",
        data: [{ id: "fake-model", object: "model" }]
      })
    }

    if (path.startsWith("/v1/chat/completions")) {
      const output = handler
        ? await handler(body, calls.length - 1)
        : JSON.stringify({
            methodName: "Rules automation",
            technology: "rpa",
            rationale:
              "The observed signal can be addressed by a narrow rule-based automation with a measured pilot.",
            limitation:
              "The effect depends on exception volume and implementation quality, so the analyst must validate it.",
            processingAssumption:
              "A timed pilot must validate the expected processing-time change before applying it."
          })
      if (output instanceof Response) {
        res.writeHead(output.status, Object.fromEntries(output.headers.entries()))
        res.end(await output.text())
        return
      }
      return writeJson(res, 200, {
        id: "fake-completion",
        object: "chat.completion",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: output },
            finish_reason: "stop"
          }
        ]
      })
    }

    return writeJson(res, 404, { error: "Not found" })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port

  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    calls,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}

export const loadProcessFixture = async (id: "P001" | "P002" | "P003") => {
  const { readFile } = await import("node:fs/promises")
  const content = await readFile(
    new URL(`../../../Test data/processes/${id}.json`, import.meta.url),
    "utf8"
  )
  return JSON.parse(content)
}
