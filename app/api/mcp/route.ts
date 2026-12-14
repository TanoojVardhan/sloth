import { NextResponse } from "next/server"
import { FieldValue } from "firebase-admin/firestore"
import { adminDb } from "@/lib/firebase-admin"
import { uidForMcpToken } from "@/lib/mcp-token"

export const runtime = "nodejs"

/**
 * MCP server (Streamable HTTP, stateless, JSON replies). AI apps connect with
 *   URL:    https://<site>/api/mcp
 *   Header: Authorization: Bearer sloth_...   (made in Settings → Connect an AI app)
 *
 * Accounts with a passphrase are refused: their content is encrypted and the server can't read it,
 * which is the point. No delete tool on purpose.
 * ponytail: hand-rolled JSON-RPC (4 tools, no SSE, no OAuth); switch to @modelcontextprotocol/sdk
 * if we need streaming, resources, or OAuth for claude.ai / ChatGPT connectors.
 */

const TOOLS = [
  {
    name: "list_tasks",
    description: "List the user's Sloth Planner tasks. By default only unfinished ones.",
    inputSchema: {
      type: "object",
      properties: { include_done: { type: "boolean", description: "Also return finished tasks." } },
    },
  },
  {
    name: "add_task",
    description: "Add a task to Sloth Planner.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        due: { type: "string", description: "Due date/time, ISO 8601 with timezone offset, e.g. 2026-12-18T17:00:00+05:30" },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        notes: { type: "string" },
      },
      required: ["title"],
    },
  },
  {
    name: "complete_task",
    description: "Mark a task as done. Get the id from list_tasks.",
    inputSchema: { type: "object", properties: { task_id: { type: "string" } }, required: ["task_id"] },
  },
  {
    name: "list_events",
    description: "List calendar events in a time range (default: now to 7 days ahead).",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "ISO 8601 start of range" },
        to: { type: "string", description: "ISO 8601 end of range" },
      },
    },
  },
  {
    name: "add_event",
    description: "Add a calendar event to Sloth Planner.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        start: { type: "string", description: "ISO 8601 with timezone offset" },
        end: { type: "string", description: "ISO 8601 with timezone offset" },
        location: { type: "string" },
        reminder_minutes: { type: "number", description: "Minutes before start to remind" },
      },
      required: ["title", "start"],
    },
  },
]

type Args = Record<string, unknown>
const str = (v: unknown, max = 500) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null)
function iso(v: unknown): string | null {
  const s = str(v, 64)
  if (!s) return null
  const t = Date.parse(s)
  if (Number.isNaN(t)) throw new Error(`Not a valid date: ${s}`)
  return new Date(t).toISOString()
}
const toIso = (v: unknown) =>
  v && typeof v === "object" && "toDate" in v ? (v as { toDate: () => Date }).toDate().toISOString() : (v as string | null)

async function callTool(uid: string, name: string, a: Args): Promise<unknown> {
  const now = FieldValue.serverTimestamp()
  if (name === "list_tasks") {
    const snap = await adminDb.collection("tasks").where("userId", "==", uid).get()
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Args & { id: string })
      .filter((t) => !t.enc && (a.include_done === true || t.status !== "done"))
      .map((t) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, due: toIso(t.dueDate) ?? null }))
  }
  if (name === "add_task") {
    const title = str(a.title, 300)
    if (!title) throw new Error("title is required")
    const priority = ["low", "medium", "high"].includes(a.priority as string) ? a.priority : "medium"
    const ref = await adminDb.collection("tasks").add({
      userId: uid, title, status: "todo", priority, dueDate: iso(a.due), projectId: null, tags: [],
      notes: str(a.notes, 5000) ?? "", parentTaskId: null, createdAt: now, updatedAt: now,
    })
    return { id: ref.id, title }
  }
  if (name === "complete_task") {
    const ref = adminDb.collection("tasks").doc(String(a.task_id ?? ""))
    const doc = (await ref.get()).data()
    if (!doc || doc.userId !== uid || doc.enc) throw new Error("Task not found")
    await ref.update({ status: "done", completedAt: new Date().toISOString(), updatedAt: now })
    return { id: ref.id, status: "done" }
  }
  if (name === "list_events") {
    const from = Date.parse(iso(a.from) ?? new Date().toISOString())
    const to = Date.parse(iso(a.to) ?? new Date(from + 7 * 864e5).toISOString())
    const snap = await adminDb.collection("events").where("userId", "==", uid).get()
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as Args & { id: string })
      .filter((e) => !e.enc)
      .map((e) => ({ id: e.id, title: e.title, start: toIso(e.start), end: toIso(e.end) ?? null, location: e.location ?? null }))
      .filter((e) => e.start && Date.parse(e.start) >= from && Date.parse(e.start) <= to)
      .sort((x, y) => Date.parse(x.start!) - Date.parse(y.start!))
  }
  if (name === "add_event") {
    const title = str(a.title, 300)
    const start = iso(a.start)
    if (!title || !start) throw new Error("title and start are required")
    const ref = await adminDb.collection("events").add({
      userId: uid, title, start, end: iso(a.end), location: str(a.location, 300), projectId: null,
      reminderMinutes: typeof a.reminder_minutes === "number" ? a.reminder_minutes : null, createdAt: now, updatedAt: now,
    })
    return { id: ref.id, title, start }
  }
  throw new Error(`Unknown tool: ${name}`)
}

const reply = (id: unknown, result: unknown) => NextResponse.json({ jsonrpc: "2.0", id, result })
const fail = (id: unknown, code: number, message: string, status = 200) =>
  NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, { status })

export async function POST(req: Request) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? ""
  const uid = token ? await uidForMcpToken(token) : null
  if (!uid) return fail(null, -32001, "Missing or invalid Sloth token. Make one in Settings → Connect an AI app.", 401)

  const msg = (await req.json().catch(() => null)) as { id?: unknown; method?: string; params?: Args } | null
  if (!msg || typeof msg.method !== "string") return fail(null, -32700, "Parse error", 400)
  if (msg.id === undefined) return new Response(null, { status: 202 }) // notification

  if (msg.method === "initialize") {
    return reply(msg.id, {
      protocolVersion: (msg.params?.protocolVersion as string) ?? "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "sloth-planner", version: "1.0.0" },
      instructions: "Sloth Planner: the user's tasks and calendar. Use ISO 8601 dates with the user's timezone offset.",
    })
  }
  if (msg.method === "ping") return reply(msg.id, {})
  if (msg.method === "tools/list") return reply(msg.id, { tools: TOOLS })
  if (msg.method === "tools/call") {
    const user = (await adminDb.collection("users").doc(uid).get()).data()
    if (user?.e2ee) {
      return reply(msg.id, {
        isError: true,
        content: [{ type: "text", text: "This account uses a passphrase, so its data is encrypted and the server can't read or write it. AI apps can't connect to encrypted accounts." }],
      })
    }
    try {
      const out = await callTool(uid, String(msg.params?.name), (msg.params?.arguments as Args) ?? {})
      return reply(msg.id, { content: [{ type: "text", text: JSON.stringify(out) }] })
    } catch (e) {
      return reply(msg.id, { isError: true, content: [{ type: "text", text: (e as Error).message }] })
    }
  }
  return fail(msg.id, -32601, `Method not found: ${msg.method}`)
}

export function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } })
}
