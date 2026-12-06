// Link preview (title / Open Graph) for a wants list's address.
// A private or missing list previews NOTHING about itself — the lookup is made
// as a signed-out visitor, so only public and unlisted lists resolve.
import type { Metadata } from "next"
import { userService, wantsService } from "@/lib/services"
import { displayUsername } from "@/lib/utils/display-username"
import { wantsListPreview, WANTS_LIST_PREVIEW_FALLBACK } from "@/lib/wants/list-preview"
import { wantsListShareHref } from "@/lib/wants/active-list"

const BASE_URL = process.env.NEXTAUTH_URL || "https://fabbazaar.app"
const FALLBACK_IMAGE = `${BASE_URL}/icon-512x512.png`

export async function generateMetadata(
  { params }: { params: Promise<{ listId: string }> }
): Promise<Metadata> {
  const { listId } = await params
  const fallback: Metadata = { ...WANTS_LIST_PREVIEW_FALLBACK }

  try {
    // No viewer: a private list is denied here, exactly as it is for a visitor.
    const listResult = await wantsService.getWantsList(listId)
    if (!listResult.success || !listResult.data) return fallback
    const list = listResult.data

    const userResult = await userService.getBasicInfo(list.userId)
    if (!userResult.success || !userResult.data) return fallback
    const ownerName = displayUsername(userResult.data.username || userResult.data.discordUsername || "User")

    const wantsResult = await wantsService.getUserWants(list.userId, { wantsListId: list.id }, { limit: 1000 })
    const items = wantsResult.success ? wantsResult.data.items : []
    const total = wantsResult.success ? wantsResult.data.total ?? items.length : 0

    // tcg_low is THE price
    const byPrice = [...items].sort((a, b) => (b.tcg_low || 0) - (a.tcg_low || 0))
    const topNames = byPrice.slice(0, 3).map((item) => item.display_name || item.name).filter(Boolean)

    const { title, description } = wantsListPreview({
      ownerName,
      listName: list.name,
      isDefault: list.isDefault,
      total,
      topNames,
    })

    const url = `${BASE_URL}${wantsListShareHref(list)}`
    const ogImage = byPrice[0]?.image_url || FALLBACK_IMAGE

    return {
      title,
      description,
      openGraph: {
        title: `${title} | FaB Bazaar`,
        description,
        url,
        images: [{ url: ogImage, alt: title }],
        type: "website",
      },
      twitter: { card: "summary", title, description, images: [ogImage] },
      alternates: { canonical: url },
    }
  } catch (error) {
    console.error("[Wants List Metadata] Error generating metadata:", error)
    return fallback
  }
}

export default function WantsListLayout({ children }: { children: React.ReactNode }) {
  return children
}
