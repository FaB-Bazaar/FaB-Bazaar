"use client";

import React, { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Search, Info, Images, Plus, X } from 'lucide-react';
import CardSearchDialog from '@/components/dialogs/cards/card-search-dialog';
import { Card, CardContent } from '@/components/ui/card';
import { LinkedCards } from '@/components/articles/LinkedCards';
import { CardTextarea } from '@/components/articles/CardTextarea';
import { toDisplayText, fromDisplayText } from '@/lib/articles/card-link-text';
import { CARD_ROW_SIZES, DEFAULT_CARD_ROW_SIZE, buildCardRowMdx, type CardRowSize } from '@/lib/articles/card-row';

interface MdxEditorProps {
  value: string;
  onChange: (newValue: string) => void;
  rows?: number;
}

export function MdxEditor({ value, onChange, rows = 15 }: MdxEditorProps) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [insertedCards, setInsertedCards] = useState<any[]>([]);
  // Card row: the author picks several cards and a size, then inserts them as one row of images.
  const [isRowMode, setIsRowMode] = useState(false);
  const [rowCards, setRowCards] = useState<Array<{ printingId: string; name: string; imageUrl?: string }>>([]);
  const [rowSize, setRowSize] = useState<CardRowSize>(DEFAULT_CARD_ROW_SIZE);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Map codes to display names for preview
  const getDisplayInfo = (printing: any) => {
    const foilingMap: Record<string, string> = {
      's': 'NF',  // Standard/Normal
      'r': 'RF',  // Rainbow Foil
      'c': 'CF',  // Cold Foil
      'g': 'GF'   // Gold Foil
    };
    
    const editionMap: Record<string, string> = {
      'n': 'Normal',
      'f': '1st Edition',
      'u': 'Unlimited',
      'a': 'Alpha'
    };
    
    const foiling = foilingMap[printing.foiling] || printing.foiling?.toUpperCase() || 'Unknown';
    const edition = editionMap[printing.edition] || printing.edition?.toUpperCase() || 'Unknown';
    const setCode = printing.collector_number || printing.set?.toUpperCase() || 'Unknown';
    const price = printing.tcg_low ? `${Number(printing.tcg_low).toFixed(2)}` : 'No price';
    
    return {
      foiling,
      edition,
      setCode,
      price,
      fullDisplay: `${setCode} ${edition} ${foiling} (${price})`
    };
  };

  // Format card details for text insertion
  const formatCardDetailsForText = (printing: any) => {
    const details = [];
    
    // Get display info
    const displayInfo = getDisplayInfo(printing);
    
    // Add edition if not Normal (skip Normal edition)
    if (displayInfo.edition && displayInfo.edition !== 'Normal' && displayInfo.edition !== 'Unknown') {
      details.push(displayInfo.edition);
    }
    
    // Add foiling (always show foiling since NF is important)
    if (displayInfo.foiling && displayInfo.foiling !== 'Unknown') {
      details.push(displayInfo.foiling);
    }
    
    // Add set code
    if (displayInfo.setCode !== 'Unknown') {
      details.push(displayInfo.setCode);
    }
    
    return details.length > 0 ? ` ${details.join(', ')}` : '';
  };

  const handleCardSelect = (selection: any) => {
    const { card, printing } = selection;
    const printingId = printing.printing_id || printing.unique_id;
    const cardName = card.display_name || card.name || 'Unknown Card';

    if (!printingId) {
      console.error("No printingId found in selection");
      return;
    }

    if (isRowMode) {
      setRowCards(prev => [...prev, { printingId, name: cardName, imageUrl: printing.image_url }]);
      setIsSearchOpen(false);
      return;
    }

    // Add the selected card to the list
    const newCardEntry = {
      card,
      printing,
      displayInfo: getDisplayInfo(printing),
      timestamp: Date.now()
    };
    
    setInsertedCards(prev => [newCardEntry, ...prev]);

    // Format the card details for text insertion
    const cardDetails = formatCardDetailsForText(printing);

    const textToInsert = `**<InlineCard printingId="${printingId}">${cardName}</InlineCard>**${cardDetails}`;
    insertTextAtCursor(textToInsert);
    setIsSearchOpen(false);
  };

  // Helper function to insert text at the cursor's position
  const insertTextAtCursor = (textToInsert: string) => {
    const textarea = textareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newText = 
        textarea.value.substring(0, start) + 
        textToInsert + 
        textarea.value.substring(end);
      
      // The box shows plain words (card links hidden), so its text and cursor
      // are in display terms: go back to the stored text, keeping the links.
      onChange(fromDisplayText(newText, value));

      setTimeout(() => {
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + toDisplayText(textToInsert).length;
      }, 0);
    }
  };

  const closeRowMode = () => {
    setIsRowMode(false);
    setRowCards([]);
  };

  const insertCardRow = () => {
    const mdx = buildCardRowMdx(rowCards, rowSize);
    // A blank line on each side: MDX only reads a component as a block when it stands alone.
    if (mdx) insertTextAtCursor(`\n\n${mdx}\n\n`);
    closeRowMode();
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-between items-center">
        <h4 className="text-sm font-medium text-muted-foreground">Content Editor</h4>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsRowMode(true)}
            disabled={isRowMode}
          >
            <Images className="h-4 w-4 mr-2" />
            Insert Card Row
          </Button>
          <Button 
            type="button" 
            variant="outline" 
            size="sm"
            onClick={() => setIsSearchOpen(true)}
          >
            <Search className="h-4 w-4 mr-2" />
            Insert Card Component
          </Button>
        </div>
      </div>

      {isRowMode && (
        <Card data-testid="card-row-builder">
          <CardContent className="p-3 space-y-3">
            <p className="text-sm text-muted-foreground">
              Pick the cards in the order they should appear, choose a size, then insert the row where your cursor is.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              {rowCards.map((card, index) => (
                <div key={`${card.printingId}-${index}`} className="relative w-16">
                  {card.imageUrl ? (
                    <img src={card.imageUrl} alt={card.name} title={card.name} className="w-16 rounded border" />
                  ) : (
                    <div className="w-16 aspect-[63/88] rounded border bg-muted p-1 text-[10px]">{card.name}</div>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${card.name}`}
                    onClick={() => setRowCards(prev => prev.filter((_, i) => i !== index))}
                    className="absolute -top-2 -right-2 rounded-full border bg-background p-0.5 text-destructive"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setIsSearchOpen(true)}>
                <Plus className="h-4 w-4 mr-1" />
                Add card
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1" role="group" aria-label="Image size">
                <span className="text-sm text-muted-foreground mr-1">Size</span>
                {(Object.keys(CARD_ROW_SIZES) as CardRowSize[]).map(size => (
                  <Button
                    key={size}
                    type="button"
                    size="sm"
                    variant={rowSize === size ? 'default' : 'outline'}
                    aria-pressed={rowSize === size}
                    onClick={() => setRowSize(size)}
                    className="capitalize"
                  >
                    {size}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={closeRowMode}>
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={insertCardRow} disabled={rowCards.length === 0}>
                  Insert row ({rowCards.length})
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Show list of inserted cards */}
      {insertedCards.length > 0 && (
        <Card className="bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
          <CardContent className="p-3">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span className="text-sm font-medium text-blue-900 dark:text-blue-100">
                  Cards inserted in this section ({insertedCards.length}):
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setInsertedCards([])}
                className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-200"
              >
                Clear list
              </Button>
            </div>
            
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {insertedCards.map((cardEntry, index) => (
                <div key={`${cardEntry.printing.printing_id}-${cardEntry.timestamp}`} className="flex items-start gap-3 p-2 bg-white dark:bg-slate-800 rounded border">
                  {cardEntry.printing.image_url && (
                    <img 
                      src={cardEntry.printing.image_url} 
                      alt={cardEntry.card.display_name}
                      className="w-8 h-10 object-cover rounded border flex-shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-blue-800 dark:text-blue-200 truncate">
                      {cardEntry.card.display_name}
                    </div>
                    <div className="text-xs font-mono text-blue-700 dark:text-blue-300">
                      {cardEntry.displayInfo.fullDisplay}
                    </div>
                    <div className="text-xs font-mono text-blue-600 dark:text-blue-400">
                      ID: {cardEntry.printing.printing_id}
                    </div>
                  </div>
                  <div className="text-xs text-blue-600 dark:text-blue-400 flex-shrink-0">
                    #{insertedCards.length - index}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <CardTextarea
        ref={textareaRef}
        value={value}
        onChange={onChange}
        rows={rows}
        className="font-mono text-sm"
        placeholder="Write your Markdown/MDX content here...&#10;&#10;Examples:&#10;- **<InlineCard printingId=&quot;abc123&quot;>Card Name</InlineCard>**&#10;- <CardRow size=&quot;small&quot;> with <CardImage printingId=&quot;abc123&quot; /> inside (Insert Card Row)&#10;- Regular markdown content&#10;- ## Headings and **bold text**"
      />

      <LinkedCards value={value} onChange={onChange} />

      <CardSearchDialog
        open={isSearchOpen}
        onOpenChange={setIsSearchOpen}
        onSelectCard={handleCardSelect}
      />
    </div>
  );
}