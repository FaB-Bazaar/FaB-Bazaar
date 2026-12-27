// Card rules text, rendered. The stored text is markup — **bold** keywords,
// _italic_ reminder text, {br} line breaks, {p}/{d}/{r}/{h}/{i} stat tokens
// (parsed by lib/cards/rules-text.ts). Anything that shows card text uses one
// of these two components; printing the string raw shows the markup.
import React from "react";
import { parseRulesText, type RulesSegment } from "@/lib/cards/rules-text";
import { RULE_TOKEN_ICON } from "@/app/volzar/rule-glyphs";

// {g} is CardVault's life token in rendered text ({h} appears too); both map
// to the health glyph. Unrepresented tokens ({t} tap, {c} chi, …) fall through
// as literal text.
const TOKEN_ICON: Record<string, { src: string; alt: string }> = {
  ...RULE_TOKEN_ICON,
  g: RULE_TOKEN_ICON.h,
};

function renderRulesSegment(seg: RulesSegment, i: number): React.ReactNode {
  switch (seg.type) {
    case 'text':
      return <span key={i}>{seg.value}</span>;
    case 'icon': {
      const icon = TOKEN_ICON[seg.token];
      return icon
        // eslint-disable-next-line @next/next/no-img-element
        ? <img key={i} src={icon.src} alt={icon.alt} title={icon.alt} className="inline-block h-[1em] w-[1em] mx-px align-[-0.125em]" />
        : <span key={i}>{`{${seg.token}}`}</span>;
    }
    case 'bold':
      // Colours follow the surrounding text: this is used on light and dark surfaces.
      return <strong key={i} className="font-semibold">{seg.children.map(renderRulesSegment)}</strong>;
    case 'italic':
      return <em key={i} className="opacity-90">{seg.children.map(renderRulesSegment)}</em>;
  }
}

/** Rules markup on one line (a space where each line break was) — for a
 *  clamped excerpt or a short reminder. */
export function RulesInline({ text }: { text: string }) {
  const paras = parseRulesText(text);
  return (
    <>
      {paras.map((segs, i) => (
        <React.Fragment key={i}>
          {i > 0 ? " " : null}
          {segs.map(renderRulesSegment)}
        </React.Fragment>
      ))}
    </>
  );
}

/** Full rules text, a paragraph per line. `className` sets the text colour
 *  (default: the card lightbox's light-on-dark). */
export function RulesText({ text, className = "text-gray-200" }: { text: string; className?: string }) {
  const paras = parseRulesText(text);
  if (paras.length === 0) return null;
  return (
    <div className={`space-y-1.5 text-sm leading-snug ${className}`}>
      {paras.map((segs, i) => (
        <p key={i}>{segs.map(renderRulesSegment)}</p>
      ))}
    </div>
  );
}
