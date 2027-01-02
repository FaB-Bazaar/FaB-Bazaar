"use client";

// A text box for article text that can hold card links. The writer sees and
// edits plain words; the <InlineCard> tags (and their printing ids) stay in
// the stored value and are carried through each edit
// (lib/articles/card-link-text). The links are listed by <LinkedCards> below
// the box. `value`/`onChange` speak the STORED text; the ref is the real
// textarea, whose own value and selection are in DISPLAY text — code that
// splices at the cursor must go through fromDisplayText.

import * as React from 'react';
import { Textarea } from '@/components/ui/textarea';
import { toDisplayText, fromDisplayText } from '@/lib/articles/card-link-text';

type CardTextareaProps = Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange'> & {
  value: string;
  onChange: (stored: string) => void;
};

export const CardTextarea = React.forwardRef<HTMLTextAreaElement, CardTextareaProps>(
  ({ value, onChange, ...props }, ref) => (
    <Textarea
      ref={ref}
      value={toDisplayText(value)}
      onChange={(e) => onChange(fromDisplayText(e.target.value, value))}
      {...props}
    />
  ),
);
CardTextarea.displayName = 'CardTextarea';
