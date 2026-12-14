"use client"

import { useEffect, useState } from "react"
import { Plug } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { auth } from "@/lib/firebase"
import { useUnlocked } from "@/lib/e2ee"

async function call(action: "status" | "create" | "revoke") {
  const res = await fetch("/api/mcp/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` },
    body: JSON.stringify({ action }),
  })
  return res.json() as Promise<{ active?: boolean; token?: string }>
}

/** Settings card: personal token so AI apps (Claude, etc.) can reach Sloth over MCP. */
export function McpCard() {
  const encrypted = useUnlocked()
  const [active, setActive] = useState<boolean | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const url = typeof window === "undefined" ? "" : `${window.location.origin}/api/mcp`

  useEffect(() => {
    call("status").then((r) => setActive(!!r.active), () => setActive(false))
  }, [])

  return (
    <Card className="flex flex-col gap-3 p-6 text-sm">
      <div className="flex items-center gap-3">
        <Plug className="h-5 w-5 text-primary" />
        <h2 className="font-display text-lg font-semibold">Connect an AI app (MCP)</h2>
      </div>
      <p className="text-muted-foreground">
        Let Claude or another AI app list and add your tasks and events. It can&apos;t delete anything.
        {encrypted && " Your account uses a passphrase, so the server can't read your data and AI apps won't work."}
      </p>
      {token ? (
        <div className="space-y-2">
          <p className="font-medium">Copy this token now. It won&apos;t be shown again.</p>
          <code className="block break-all rounded bg-muted p-2">{token}</code>
          <p className="text-muted-foreground">For Claude Code, run:</p>
          <code className="block break-all rounded bg-muted p-2">
            claude mcp add --transport http sloth {url} --header &quot;Authorization: Bearer {token}&quot;
          </code>
        </div>
      ) : (
        active !== null && <p className="text-muted-foreground">{active ? "A token is active." : "No token yet."}</p>
      )}
      <div className="flex gap-2">
        <Button size="sm" onClick={async () => { const r = await call("create"); setToken(r.token ?? null); setActive(!!r.token) }}>
          {active ? "Make a new token" : "Make a token"}
        </Button>
        {active && (
          <Button size="sm" variant="outline" onClick={async () => { await call("revoke"); setActive(false); setToken(null) }}>
            Turn off
          </Button>
        )}
      </div>
    </Card>
  )
}
