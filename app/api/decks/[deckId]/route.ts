// app/api/decks/[deckId]/route.ts - Updated for service layer
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequest } from '@/lib/auth/multi-auth';
import { deckService, articleService, userService } from '@/lib/services';
import { getValidMetafyAccessToken } from '@/lib/metafy/tokens';
import { displayUsername } from '@/lib/utils/display-username';

/**
 * Is this deck embedded in the given PUBLISHED article? That is what lets an
 * article's readers see a private deck: the article is named by its public id
 * (what the decklist block sends), it must be published, and one of its
 * decklist sections must point at exactly this deck.
 */
async function isDeckEmbeddedInArticle(
  deckIds: string[],
  articlePublicId?: string | null
): Promise<boolean> {
  if (!articlePublicId) {
    return false;
  }

  try {
    const result = await articleService.getArticleByPublicId(articlePublicId);
    const article = result.success ? result.data : null;

    if (!article || article.status !== 'published') {
      return false;
    }

    return (article.sections || []).some(
      (section: any) =>
        section.type === 'decklist-block' &&
        typeof section.deckId === 'string' &&
        deckIds.includes(section.deckId)
    );
  } catch (error) {
    return false;
  }
}

// GET /api/decks/[deckId]
export async function GET(
  request: NextRequest,
  { params }: { params: { deckId: string } }
) {
  try {
    const resolvedParams = await params;
    const url = new URL(request.url);

    // The article this deck is being read from, by public id. The decklist
    // block sends `articlePublicId`; pages cached before every article moved
    // to /articles/ send `heroPublicId` — same kind of id, same table.
    const articlePublicId =
      url.searchParams.get('articlePublicId') || url.searchParams.get('heroPublicId');

    const authResult = await authenticateRequest(request, {}, { allowOAuth: true });

    // Use service layer to fetch deck
    // First try with userId (ownership check), then without (public/unlisted access)
    let result = await deckService.findByPublicId(
      resolvedParams.deckId,
      authResult.success ? authResult.userId : undefined
    );

    if (result.success && !result.data && authResult.success) {
      // Not found as owner — try without userId constraint (for public/unlisted decks)
      result = await deckService.findByPublicId(resolvedParams.deckId);
    }

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error
      }, { status: 404 });
    }

    const deck = result.data;

    if (!deck) {
      return NextResponse.json({
        success: false,
        error: 'Deck not found'
      }, { status: 404 });
    }

    // Check if deck is embedded in the provided article/hero context
    let isEmbedded = false;
    if (articlePublicId && deck.visibility === 'private') {
      isEmbedded = await isDeckEmbeddedInArticle(
        [resolvedParams.deckId, deck.publicId].filter(Boolean) as string[],
        articlePublicId
      );
    }

    // Determine ownership / co-ownership
    const isOwner = authResult.success && deck.userId?.toString() === authResult.userId;
    const isCoOwner = authResult.success && !isOwner && (deck.coOwners ?? []).includes(authResult.userId!);

    // Check access for private decks (allow if embedded in article/hero, or if owner/co-owner)
    if (deck.visibility === 'private' && !isEmbedded && !isOwner && !isCoOwner) {
      return NextResponse.json({
        success: false,
        error: 'Deck not found or access denied'
      }, { status: 404 });
    }

    // Determine if user can edit (owner or co-owner)
    const canEdit = isOwner || isCoOwner;

    // Check Metafy guide access (if deck is gated to guide purchasers)
    if (deck.metafyGuideId && !canEdit) {
      let hasAccess = false;
      if (authResult.success) {
        const token = await getValidMetafyAccessToken(authResult.userId);
        if (token) {
          try {
            const purchaseRes = await fetch(
              `https://metafy.gg/irk/api/v1/me/purchases/guides/${deck.metafyGuideId}`,
              { headers: { Authorization: `Bearer ${token}` } }
            );
            if (purchaseRes.ok) {
              const purchaseData = await purchaseRes.json();
              hasAccess = purchaseData.has_access === true;
            }
          } catch {
            // Network error — deny access
          }
        }
      }
      if (!hasAccess) {
        return NextResponse.json(
          { success: false, error: `metafy_access_required:${deck.metafyGuideId}` },
          { status: 403 }
        );
      }
    }

    // Resolve owner's display username
    const ownerResult = await userService.findById(deck.userId);
    const ownerUsername = ownerResult.success && ownerResult.data?.username
      ? displayUsername(ownerResult.data.username)
      : null;

    // Private notes (gamePlan / cardNotes / matchupNotes) are owner/co-owner only.
    const safeMetadata =
      canEdit || !deck.metadata
        ? deck.metadata
        : { ...deck.metadata, gamePlan: undefined, cardNotes: undefined, matchupNotes: undefined };

    return NextResponse.json({
      success: true,
      data: { ...deck, metadata: safeMetadata, canEdit, isCoOwner, ownerUsername },
    });

  } catch (error) {
    console.error('[SingleDeck] Error fetching deck:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// PATCH /api/decks/[deckId] - Update deck settings
export async function PATCH(
  request: NextRequest,
  { params }: { params: { deckId: string } }
) {
  try {
    const body = await request.json();
    const resolvedParams = await params;

    // Authentication required for updates
    const authResult = await authenticateRequest(request, body, { allowOAuth: true });
    if (!authResult.success) {
      return NextResponse.json({
        success: false,
        error: authResult.error || 'Authentication required'
      }, { status: 401 });
    }

    // Determine if the caller is the primary owner or a co-owner
    const deckLookup = await deckService.findByPublicId(resolvedParams.deckId);
    const deckData = deckLookup.success ? deckLookup.data : null;
    const isOwner = deckData?.userId === authResult.userId;
    const isCoOwner = !isOwner && (deckData?.coOwners ?? []).includes(authResult.userId!);

    if (!isOwner && !isCoOwner) {
      return NextResponse.json({ success: false, error: 'Deck not found or access denied' }, { status: 404 });
    }

    // Co-owners cannot change owner-only settings
    if (isCoOwner && (body.visibility !== undefined || body.isPublic !== undefined || body.metafyGuideId !== undefined || body.availableOnTalishar !== undefined)) {
      return NextResponse.json({ success: false, error: 'Only the deck owner can change visibility and settings' }, { status: 403 });
    }

    // Use service layer to update deck
    const result = await deckService.updateDeck(
      resolvedParams.deckId,
      authResult.userId!,
      {
        name: body.name,
        description: body.description,
        format: body.format,
        heroName: body.hero,
        visibility: body.visibility,
        isPublic: body.isPublic,
        metafyGuideId: body.metafyGuideId,
        availableOnTalishar: body.availableOnTalishar,
        pinnedInNav: body.pinnedInNav,
        eventName: body.eventName,
        eventDate: body.eventDate,
        placing: body.placing,
        folder: body.folder,
      }
    );

    if (!result.success) {
      const status = result.error === 'Deck not found or access denied' ? 404 : 400;
      return NextResponse.json({
        success: false,
        error: result.error
      }, { status });
    }

    return NextResponse.json({
      success: true,
      deck: result.data,
      message: 'Deck updated successfully'
    });

  } catch (error) {
    console.error('[SingleDeck] Error updating deck:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// DELETE /api/decks/[deckId] - Delete deck
export async function DELETE(
  request: NextRequest,
  { params }: { params: { deckId: string } }
) {
  try {
    const resolvedParams = await params;
    const url = new URL(request.url);

    // Authentication required for deletion
    const authResult = await authenticateRequest(request, {}, { allowOAuth: true });

    if (!authResult.success) {
      return NextResponse.json({
        success: false,
        error: authResult.error || 'Authentication required'
      }, { status: 401 });
    }

    // Use service layer to delete deck
    const result = await deckService.deleteDeck(resolvedParams.deckId, authResult.userId!);

    if (!result.success) {
      return NextResponse.json({
        success: false,
        error: result.error
      }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      message: 'Deck deleted successfully'
    });

  } catch (error) {
    console.error('[SingleDeck] Error deleting deck:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}