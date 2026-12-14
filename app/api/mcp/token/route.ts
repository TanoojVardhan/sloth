import { NextResponse } from "next/server"
import { requireUid } from "@/lib/firebase-admin"
import { hasMcpToken, newMcpToken, revokeMcpToken } from "@/lib/mcp-token"

export const runtime = "nodejs"

/** POST { action: "status" | "create" | "revoke" } with the Firebase ID token. */
export async function POST(req: Request) {
  let uid: string
  try {
    uid = await requireUid(req)
  } catch (res) {
    return res as Response
  }
  const { action } = (await req.json().catch(() => ({}))) as { action?: string }
  if (action === "status") return NextResponse.json({ active: await hasMcpToken(uid) })
  if (action === "create") return NextResponse.json({ token: await newMcpToken(uid) })
  if (action === "revoke") {
    await revokeMcpToken(uid)
    return NextResponse.json({ ok: true })
  }
  return NextResponse.json({ error: "Unknown action." }, { status: 400 })
}
