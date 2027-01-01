import { printingsService } from '@/lib/services';
import CardImageView from './CardImageView';

interface CardImageProps {
  printingId: string;
  /** Alt text and a readable label in the editor; the card's own name wins when found. */
  name?: string;
  /** small | medium | large. Leave out inside a sized `<CardRow>`. */
  size?: string;
}

/**
 * A plain card image for article text blocks, by printing id:
 * `<CardImage printingId="…" />`, usually inside `<CardRow size="small">`.
 * Unlike `HeroCard` it shows only the image, no price or badges.
 */
export default async function CardImage({ printingId, name, size }: CardImageProps) {
  let imageUrl: string | null = null;
  let cardName = name;
  try {
    const result = await printingsService.getPrintingById(printingId);
    if (result.success && result.data) {
      const printing = result.data as { image_url?: string | null; display_name?: string; name?: string };
      imageUrl = printing.image_url ?? null;
      cardName = printing.display_name || printing.name || name;
    }
  } catch (error) {
    console.error(`[CardImage] Failed to fetch printingId ${printingId}:`, error);
  }
  return <CardImageView printingId={printingId} imageUrl={imageUrl} name={cardName} size={size} />;
}
