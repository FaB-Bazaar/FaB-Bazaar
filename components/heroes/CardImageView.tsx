import Link from 'next/link';
import { cardImageWidth } from '@/lib/articles/card-row';

interface CardImageViewProps {
  printingId: string;
  /** Missing while loading, or when the printing has no image. */
  imageUrl?: string | null;
  name?: string;
  size?: string;
}

/**
 * One card image in an article, linked to its card page. Shared by the article
 * page (`CardImage`, looked up on the server) and the editor preview
 * (`PreviewCardImage`, looked up in the browser). Width comes from its own
 * `size`, else from the `CardRow` around it.
 */
export default function CardImageView({ printingId, imageUrl, name, size }: CardImageViewProps) {
  const label = name || 'Card';
  return (
    <Link
      href={`/printing/${printingId}`}
      className="not-prose block max-w-full shrink-0"
      style={{ width: cardImageWidth(size) }}
      title={label}
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt={label}
          loading="lazy"
          className="block w-full h-auto aspect-[63/88] object-cover rounded-lg"
        />
      ) : (
        <span className="flex w-full aspect-[63/88] items-center justify-center rounded-lg border bg-muted p-2 text-center text-xs text-muted-foreground">
          {label}
        </span>
      )}
    </Link>
  );
}
