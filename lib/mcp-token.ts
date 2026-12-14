import { createHash, randomBytes } from "crypto"
import { adminDb } from "./firebase-admin"

// One personal access token per account, for AI apps that connect over MCP.
// Only its SHA-256 hash is stored (mcpTokens/{uid}), so a database leak can't be replayed.

const hash = (t: string) => createHash("sha256").update(t).digest("hex")

/** Makes a new token (replacing any old one) and returns it. It is shown to the user once. */
export async function newMcpToken(uid: string): Promise<string> {
  const token = "sloth_" + randomBytes(24).toString("base64url")
  await adminDb.collection("mcpTokens").doc(uid).set({ hash: hash(token), createdAt: Date.now() })
  return token
}

export async function revokeMcpToken(uid: string) {
  await adminDb.collection("mcpTokens").doc(uid).delete()
}

export async function hasMcpToken(uid: string) {
  return (await adminDb.collection("mcpTokens").doc(uid).get()).exists
}

/** The uid a token belongs to, or null. */
export async function uidForMcpToken(token: string): Promise<string | null> {
  if (!token.startsWith("sloth_")) return null
  const snap = await adminDb.collection("mcpTokens").where("hash", "==", hash(token)).limit(1).get()
  return snap.empty ? null : snap.docs[0].id
}
