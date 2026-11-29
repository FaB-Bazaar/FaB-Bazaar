import { NextRequest, NextResponse } from "next/server"
import { authenticateRequest } from "@/lib/auth/multi-auth"
import { deckService } from "@/lib/services"
import { deckVersionFailure } from "@/lib/deck/deck-versions"

/**
 * POST /api/decks/[deckId]/versions/[versionNumber]/edit — start editing from
 * a saved version: its cards replace the deck's (unsaved changes are saved as
 * a new version first). Owner or co-owner. Answers
 * `{ versionNumber, savedFirst, missing }`.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ deckId: string; versionNumber: string }> }) {
  const authResult = await authenticateRequest(request, {}, { allowOAuth: true })
  if (!authResult.success || !authResult.userId) {
    return NextResponse.json({ error: authResult.error }, { status: 401 })
  }

  const { deckId, versionNumber } = await params
  const number = /^[1-9]\d{0,8}$/.test(versionNumber) ? Number(versionNumber) : null
  if (number === null) {
    return NextResponse.json({ error: "versionNumber must be a positive whole number" }, { status: 400 })
  }

  const result = await deckService.editFromVersion(deckId, authResult.userId, number)
  if (!result.success) {
    const failure = deckVersionFailure(result.error)
    return NextResponse.json({ error: failure.error }, { status: failure.status })
  }

  return NextResponse.json({ success: true, data: result.data })
}
