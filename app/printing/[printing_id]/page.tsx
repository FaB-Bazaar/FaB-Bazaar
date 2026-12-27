// app/printing/[printing_id]/page.tsx
"use client"

import React, { useState, useEffect, use } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ArrowLeft, Heart, Plus, ExternalLink, Users, TrendingUp, Package, RefreshCw } from "lucide-react"
import CardDisplay from "@/components/printing/CardDisplay"
import { useToast } from "@/hooks/use-toast"
import { useAuth } from "@/contexts/AuthContext"
import { useWantsAddTarget } from "@/hooks/useWantsAddTarget"
import { WantsAddTargetPicker } from "@/components/wants/WantsAddTargetPicker"
import { SET_MAP, FOILING_MAP, RARITY_MAP, EDITION_MAP } from "@/lib/fab-constants"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import WhoHasDropdown from "@/components/shared/WhoHasDropdown"
import BinderSelector from "@/components/printing/BinderSelector"
import { useCookieConsent } from '@/contexts/CookieConsentContext'
import { TcgAffiliateLink } from '@/components/tracking'
import FoilCardImage from '@/components/shared/FoilCardImage'
import { artStylesFromPrinting, foilInsetFromValues } from '@/lib/foil'
import { sortPrintingsByLanguage, languageFlag, languageName } from '@/lib/utils/printing-language'
import { RarityIcon } from '@/components/shared/RarityIcon'
import { RulesText } from '@/components/cards/CardDetailsLightbox'
import { getSetImageOrFallback } from '@/lib/set-images'

interface PrintingDetailPageProps {
  params: Promise<{
    printing_id: string
  }>
}

const AffiliateDisclosure = () => {
  const { consentOptions } = useCookieConsent()

  return (
    <div className="container mx-auto px-2 sm:px-4 mt-2 sm:mt-4">
      <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-700 rounded-lg p-2 sm:p-3">
        <div className="flex items-center gap-2 sm:gap-3">
          {/* The CDN wordmark is white: a dark pill keeps it readable in light mode. */}
          <span data-testid="tcgplayer-wordmark" className="flex-shrink-0 rounded bg-gray-900 px-1.5 py-1">
            <img
              src="https://imagedelivery.net/jR5MG4_30kkyiS4RKxXOPg/596dace2-8614-4efc-b58d-0b0ebdc0d300/public"
              alt="TCGPlayer"
              className="h-4 w-auto sm:h-5"
            />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm text-blue-800 dark:text-blue-200 leading-relaxed">
              {consentOptions.advertising ? (
                <>
                  <span className="block sm:inline">TCGPlayer links include affiliate tracking to support this site.</span>
                  <span className="block sm:inline sm:ml-1">
                    Adjust in your <button
                      onClick={() => document.dispatchEvent(new Event('openCookiePreferences'))}
                      className="underline hover:text-blue-900 dark:hover:text-blue-100 font-medium"
                    >
                      cookie preferences
                    </button>.
                  </span>
                </>
              ) : (
                <>
                  <span className="block sm:inline">Help support this site by enabling affiliate tracking.</span>
                  <span className="block sm:inline sm:ml-1">
                    Enable in <button
                      onClick={() => document.dispatchEvent(new Event('openCookiePreferences'))}
                      className="underline hover:text-blue-900 dark:hover:text-blue-100 font-medium"
                    >
                      cookie preferences
                    </button> for small commissions at no extra cost.
                  </span>
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PrintingDetailPage({ params }: PrintingDetailPageProps) {
  const [printing, setPrinting] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [addingToWants, setAddingToWants] = useState(false)
  const [addedToWants, setAddedToWants] = useState(false)
  const [showBinderSelector, setShowBinderSelector] = useState(false)

  // Who Has data
  const [whoHasData, setWhoHasData] = useState<any>(null)
  const [whoHasLoading, setWhoHasLoading] = useState(false)
  const [whoHasError, setWhoHasError] = useState<string | null>(null)

  // Sibling printings (same card_unique_id) grouped by language
  const [otherPrintings, setOtherPrintings] = useState<any[]>([])
  const [otherPrintingsLoading, setOtherPrintingsLoading] = useState(false)
  const [selectedSiblingId, setSelectedSiblingId] = useState<string | null>(null)
  const [selectedTextLang, setSelectedTextLang] = useState<string | null>(null)
  // DFC flip — printing_id whose OTHER face the rail is showing
  // (other_face_image_url / other_face_name ride the search payload).
  // Keyed by id so picking another printing starts on its own face.
  const [flippedRailId, setFlippedRailId] = useState<string | null>(null)


  // Unwrap the params Promise
  const resolvedParams = use(params)

  const { user } = useAuth()
  const { toast } = useToast()
  // Which wants list "Add to Wants" lands on (Main unless the user picked another)
  const { targetListId, addedMessage } = useWantsAddTarget()

  const router = useRouter()

  // Check if user came from search
  const [searchParams, setSearchParams] = useState<{ from?: string; query?: string }>({})

  useEffect(() => {
    // Get URL search parameters on client side
    const urlParams = new URLSearchParams(window.location.search)
    setSearchParams({
      from: urlParams.get('from') || undefined,
      query: urlParams.get('query') || undefined
    })
  }, [])

  useEffect(() => {
    fetchPrintingDetails()
    fetchWhoHasData()
  }, [resolvedParams.printing_id])

  // Default the card-text language to the URL printing's language once loaded
  useEffect(() => {
    if (printing?.language) setSelectedTextLang((printing.language as string).toLowerCase())
  }, [printing?.language])

  // Once the main printing loads, fetch siblings sharing the same card_unique_id
  useEffect(() => {
    if (!printing?.card_unique_id) return
    let cancelled = false
    ;(async () => {
      try {
        setOtherPrintingsLoading(true)
        const response = await fetch(
          `/api/printings/search?cardUniqueId=${encodeURIComponent(printing.card_unique_id)}&show=all&limit=200`
        )
        if (!response.ok) return
        const data = await response.json()
        if (cancelled || !data?.success) return
        const list = data.data?.printings || []
        setOtherPrintings(list)
        setSelectedSiblingId(resolvedParams.printing_id)
      } catch (err) {
        console.error('Failed to load other printings:', err)
      } finally {
        if (!cancelled) setOtherPrintingsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [printing?.card_unique_id])

  const fetchPrintingDetails = async () => {
    try {
      setLoading(true)
      setError(null)

      console.log('🔍 Fetching printing details for ID:', resolvedParams.printing_id)

      // Use the correct parameter name and format for the existing API
      const response = await fetch(`/api/printings/search?printingIds=${encodeURIComponent(resolvedParams.printing_id)}&show=all&limit=1`)
      
      if (!response.ok) {
        throw new Error(`Failed to fetch printing details: ${response.status}`)
      }

      const responseData = await response.json()
      console.log('📡 Raw API response:', responseData)
      
      if (!responseData.success) {
        throw new Error(responseData.error || 'Failed to fetch printing details')
      }

      const printings = responseData.data.printings || []
      console.log('📋 Printings array:', printings)
      
      if (printings.length === 0) {
        throw new Error('Printing not found')
      }

      // Get the first (and should be only) printing result
      const printingData = printings[0]
      console.log('🃏 Individual printing data:', printingData)
      console.log('🏷️ Keywords:', printingData.keywords, 'Type:', typeof printingData.keywords)
      console.log('🎯 Types:', printingData.types, 'Type:', typeof printingData.types)
      console.log('👥 Classes:', printingData.classes, 'Type:', typeof printingData.classes)
      console.log('✨ Talents:', printingData.talents, 'Type:', typeof printingData.talents)
      console.log('🎨 Artists:', printingData.artists, 'Type:', typeof printingData.artists)
      
      setPrinting(printingData)
      
    } catch (err: any) {
      console.error('❌ Error fetching printing details:', err)
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const fetchWhoHasData = async () => {
    try {
      setWhoHasLoading(true)
      setWhoHasError(null)

      console.log('🔍 Fetching who has data for ID:', resolvedParams.printing_id)

      const response = await fetch(`/api/whohas?printingIds=${encodeURIComponent(resolvedParams.printing_id)}&limit=20&sortBy=quantity`)
      
      if (!response.ok) {
        throw new Error(`Failed to fetch who has data: ${response.status}`)
      }

      const data = await response.json()
      console.log('📡 Who has data response:', data)
      
      if (!data.success) {
        throw new Error(data.error || 'Failed to fetch who has data')
      }

      console.log('👥 Owners array:', data.owners, 'Type:', typeof data.owners)
      if (data.owners && data.owners.length > 0) {
        console.log('🔍 First owner matching_cards:', data.owners[0].matching_cards, 'Type:', typeof data.owners[0].matching_cards)
      }

      setWhoHasData(data)
      
    } catch (err: any) {
      console.error('❌ Error fetching who has data:', err)
      setWhoHasError(err.message)
    } finally {
      setWhoHasLoading(false)
    }
  }

  const handleAddToWants = async () => {
    if (!user) {
      toast({ 
        title: "Login required", 
        description: "Please log in to add cards to your wants list.", 
        variant: "destructive" 
      })
      return
    }

    if (!printing) return

    try {
      setAddingToWants(true)

      const response = await fetch('/api/wants/add', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          printingId: printing.printing_id || printing.unique_id,
          quantity: 1,
          priority: 'medium',
          notes: '',
          ...(targetListId ? { wantsListId: targetListId } : {}),
        }),
      })

      const result = await response.json()

      if (result.success) {
        toast({
          title: addedMessage,
          description: printing.display_name || printing.name,
          variant: "default"
        })
        
        setAddedToWants(true)
        setTimeout(() => setAddedToWants(false), 3000)
      } else {
        throw new Error(result.error || 'Failed to add to wants list')
      }
    } catch (error: any) {
      console.error('Error adding to wants list:', error)
      toast({ 
        title: "Error", 
        description: error.message || "Failed to add card to wants list.", 
        variant: "destructive" 
      })
    } finally {
      setAddingToWants(false)
    }
  }

  const getDisplayInfo = (printing: any) => {
    if (!printing) return {}
    
    return {
      setName: SET_MAP[printing.set as keyof typeof SET_MAP] || printing.set?.toUpperCase() || 'Unknown Set',
      foilingName: FOILING_MAP[printing.foiling as keyof typeof FOILING_MAP] || printing.foiling || 'Unknown Foiling',
      rarityName: RARITY_MAP[printing.rarity as keyof typeof RARITY_MAP] || printing.rarity?.toUpperCase() || 'Unknown Rarity',
      editionName: EDITION_MAP[printing.edition as keyof typeof EDITION_MAP] || printing.edition?.toUpperCase() || 'Unknown Edition'
    }
  }

  const formatPrice = (price: number | null | undefined) => {
    if (!price || price <= 0) return 'N/A'
    return `$${price.toFixed(2)}`
  }

  const getPriceColor = (priceType: string, price: number | null | undefined) => {
    if (!price || price <= 0) return 'text-gray-400'
    
    switch (priceType) {
      case 'low': return 'text-green-600'
      case 'market': return 'text-blue-600 font-bold'
      case 'mid': return 'text-orange-600'
      case 'high': return 'text-red-600'
      default: return 'text-gray-700'
    }
  }

  // Add safety check for loading state
  if (loading || !printing) {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="text-center py-12">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full mx-auto mb-4"></div>
          <p>Loading printing details...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="container mx-auto py-8 px-4">
        <div className="mb-6">
          <Link href="/browse" className="inline-flex items-center text-gray-600 dark:text-gray-400 hover:text-gray-900">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Browse
          </Link>
        </div>
        <div className="text-center py-12 bg-red-50 rounded-lg border border-red-200">
          <h2 className="text-xl font-semibold text-red-900 mb-2">Error</h2>
          <p className="text-red-700">{error}</p>
          <Button 
            variant="outline" 
            onClick={fetchPrintingDetails}
            className="mt-4"
          >
            Try Again
          </Button>
        </div>
      </div>
    )
  }

  const displayInfo = getDisplayInfo(printing)

  return (
    <>
      <AffiliateDisclosure />
      <div className="container mx-auto py-4 px-4 max-w-7xl 2xl:max-w-[1500px]">
      {/* Main content: a large card on the left, actions + the list of printings to its right */}
      <div className="grid grid-cols-1 xl:grid-cols-[310px_minmax(0,1fr)] 2xl:grid-cols-[350px_minmax(0,1fr)] gap-5 mb-6">


        {/* RIGHT: actions, list of printings */}
        <div className="order-2 space-y-3 min-w-0">
          {/* All 4 actions in one row on lg+, 2×2 on mobile */}
          {/* Signed out: one clear way forward instead of four dead buttons */}
          {!user && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
              <Link
                href={`/auth/login?callbackUrl=${encodeURIComponent(`/printing/${resolvedParams.printing_id}`)}`}
                className="inline-flex h-10 items-center rounded-md bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                Sign in to add this card
              </Link>
              <span className="text-sm text-gray-800 dark:text-gray-200">
                Track it in your collection, put it on your wants list, and see who has it for trade.
              </span>
            </div>
          )}
          <div data-testid="printing-actions" className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            <Button
              onClick={() => setShowBinderSelector(true)}
              disabled={!user}
              className="h-9 bg-blue-600 text-white hover:bg-blue-700 dark:bg-blue-600 dark:text-white dark:hover:bg-blue-500"
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Add to Collection
            </Button>
            <Button
              onClick={handleAddToWants}
              disabled={addingToWants || !user}
              variant="outline"
              className={
                "h-9 border-gray-300 bg-white text-gray-900 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700" +
                (addedToWants ? " border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300" : "")
              }
            >
              {addingToWants ? "Adding..." : addedToWants ? (
                <><Heart className="mr-1.5 h-4 w-4 fill-current" />Added!</>
              ) : (
                <><Heart className="mr-1.5 h-4 w-4" />Add to Wants</>
              )}
            </Button>
            {printing.printing_id && (
              <WhoHasDropdown
                printingId={printing.printing_id}
                cardName={printing.display_name || printing.name}
                searchMode="printing"
                className="inline-flex h-9 w-full items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                buttonText="Who Has This"
              />
            )}
            {printing.card_unique_id && (
              <WhoHasDropdown
                cardUniqueId={printing.card_unique_id}
                cardName={printing.display_name || printing.name}
                searchMode="unique"
                className="inline-flex h-9 w-full items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-900 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                buttonText="Who Has Any Version"
              />
            )}
          </div>

          {/* Which wants list "Add to Wants" lands on — only shown to someone with several lists */}
          <WantsAddTargetPicker />

          {/* The list of printings, with the card details beside it on a wide screen */}
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-start">
          {/* All printings selector — pick a sibling to update the large preview */}
          <div className="border border-gray-300 dark:border-gray-700 rounded-lg overflow-hidden bg-white dark:bg-gray-900">
            <div className="px-3 py-2 border-b border-gray-300 dark:border-gray-700 flex items-center justify-between">
              <h2 className="font-semibold text-sm text-gray-900 dark:text-gray-100">All Printings</h2>
              {otherPrintings.length > 0 && (
                <span className="text-xs text-gray-600 dark:text-gray-400">{otherPrintings.length} total</span>
              )}
            </div>
            <div className="p-2.5 max-h-[640px] overflow-y-auto">
              {otherPrintingsLoading ? (
                <div className="text-center py-4">
                  <div className="animate-spin h-5 w-5 border-2 border-primary border-t-transparent rounded-full mx-auto"></div>
                </div>
              ) : otherPrintings.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-4">No other printings found.</p>
              ) : (
                (() => {
                  const sorted = sortPrintingsByLanguage(otherPrintings)
                  const groups = new Map<string, any[]>()
                  for (const p of sorted) {
                    const lang = (p.language || 'en').toLowerCase()
                    if (!groups.has(lang)) groups.set(lang, [])
                    groups.get(lang)!.push(p)
                  }
                  return (
                    <div className="space-y-2">
                      {Array.from(groups.entries()).map(([lang, items]) => (
                        <div key={lang}>
                          <div className="flex items-center gap-2 mb-1.5 pb-1 border-b border-gray-300 dark:border-gray-700">
                            <span className="text-base" aria-label={`Language: ${lang}`}>{languageFlag(lang)}</span>
                            <h3 className="font-semibold text-xs text-gray-900 dark:text-gray-100">{languageName(lang)}</h3>
                            <span className="text-xs text-gray-600 dark:text-gray-400">({items.length})</span>
                          </div>
                          <div className="flex flex-col gap-1">
                            {items.map((p: any) => {
                              const pid = p.printing_id || p.unique_id
                              const isSelected = pid === (selectedSiblingId || resolvedParams.printing_id)
                              const isCurrent = pid === resolvedParams.printing_id
                              const setName = SET_MAP[p.set as keyof typeof SET_MAP] || p.set?.toUpperCase() || 'Unknown'
                              const foilingName = FOILING_MAP[p.foiling as keyof typeof FOILING_MAP] || p.foiling || ''
                              const priceLabel = (p.tcg_low != null && p.tcg_low > 0) ? formatPrice(p.tcg_low) : null
                              // Short edition labels — always shown when non-normal so 1st vs Unl is visible at a glance
                              const editionShort: string | null = (() => {
                                const e = (p.edition || '').toLowerCase()
                                if (e === 'f' || e === 'first' || e === '1st' || e === 'first edition') return '1st'
                                if (e === 'u' || e === 'unl' || e === 'unlimited' || e === 'unlimited edition') return 'Unl'
                                if (e === 'a' || e === 'alpha') return 'Alpha'
                                return null
                              })()
                              const isFullArt = typeof p.art_variations === 'string' && p.art_variations.includes('FA')
                              const isExtArt = !!p.is_extended_art
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  data-testid="printing-row"
                                  aria-pressed={isSelected}
                                  onClick={() => setSelectedSiblingId(pid)}
                                  className={`w-full flex items-center gap-2.5 px-2 py-1 rounded border text-left text-[13px] text-gray-900 dark:text-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                                    isSelected
                                      ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600 dark:border-blue-400 dark:bg-blue-900/30 dark:ring-blue-400'
                                      : 'border-gray-300 bg-gray-50 hover:border-blue-400 hover:bg-white dark:border-gray-700 dark:bg-gray-800 dark:hover:border-blue-500 dark:hover:bg-gray-700'
                                  }`}
                                >
                                  <div className="w-[26px] h-9 flex-shrink-0 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
                                    <img src={p.image_url || '/placeholder.svg'} alt="" className="w-full h-full object-cover" loading="lazy" />
                                  </div>
                                  <div className="min-w-0 flex-1 flex items-center gap-1.5 [&>.inline-flex]:flex-shrink-0 [&>.inline-flex]:whitespace-nowrap">
                                    <span className="font-medium truncate" title={setName}>{setName}</span>
                                    {foilingName && <Badge variant="secondary" className="text-[11px] px-1.5 py-0">{foilingName}</Badge>}
                                    {editionShort && <Badge variant="outline" className="text-[11px] px-1.5 py-0">{editionShort}</Badge>}
                                    {isFullArt && <Badge variant="outline" className="text-[11px] px-1.5 py-0 border-amber-400 text-amber-700 dark:text-amber-300">Full Art</Badge>}
                                    {isExtArt && <Badge variant="outline" className="text-[11px] px-1.5 py-0 border-sky-400 text-sky-700 dark:text-sky-300">Ext Art</Badge>}
                                    {isCurrent && <Badge className="text-[11px] px-1.5 py-0">Current</Badge>}
                                  </div>
                                  {p.collector_number && (
                                    <span className="hidden sm:block flex-shrink-0 font-mono text-xs text-gray-600 dark:text-gray-400">{p.collector_number}</span>
                                  )}
                                  <span className="w-14 flex-shrink-0 text-right tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                    {priceLabel ?? <span className="font-normal text-gray-600 dark:text-gray-400">—</span>}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                })()
              )}
            </div>
          </div>

            {/* Card details — beside the list on desktop, under it on smaller screens */}
            <Tabs defaultValue="details" className="w-full min-w-0">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="details">Card Details</TabsTrigger>
                <TabsTrigger value="technical">Technical Info</TabsTrigger>
              </TabsList>

              <TabsContent value="details" className="mt-3">
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="text-base">Card Information</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 p-4 pt-2">
                    {/* Card Text — language selector built from sibling printings */}
                    {(() => {
                      // Map of lang → first non-empty text we find among siblings.
                      // Each printing's `text` is already COALESCE(card_translations.text, cards.text)
                      // for THAT printing's language, so iterating siblings gives us all available translations.
                      const textByLang = new Map<string, string>()
                      const printingLang = (printing.language || 'en').toLowerCase()
                      if (printing.text) textByLang.set(printingLang, printing.text)
                      for (const p of otherPrintings) {
                        const lang = (p.language || 'en').toLowerCase()
                        if (!textByLang.has(lang) && p.text) textByLang.set(lang, p.text)
                      }

                      if (textByLang.size === 0) return null

                      // Active language: user-picked → URL printing's → first available
                      const activeLang = (selectedTextLang && textByLang.has(selectedTextLang))
                        ? selectedTextLang
                        : textByLang.has(printingLang) ? printingLang : Array.from(textByLang.keys())[0]
                      const activeText = textByLang.get(activeLang) || ''

                      // Sort languages with en/fr/ja priority (same as elsewhere)
                      const sortedLangs = sortPrintingsByLanguage(
                        Array.from(textByLang.keys()).map(l => ({ language: l }))
                      ).map(o => o.language as string)

                      return (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                            <h3 className="font-semibold text-sm">Card Text</h3>
                            {textByLang.size > 1 && (
                              <div className="flex items-center gap-1" role="tablist" aria-label="Card text language">
                                {sortedLangs.map(lang => (
                                  <button
                                    key={lang}
                                    type="button"
                                    role="tab"
                                    aria-selected={lang === activeLang}
                                    onClick={() => setSelectedTextLang(lang)}
                                    title={`Show ${lang.toUpperCase()} text`}
                                    className={`text-base leading-none px-1.5 py-0.5 rounded transition-all ${
                                      lang === activeLang
                                        ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-900/30'
                                        : 'opacity-50 hover:opacity-100 hover:bg-gray-100 dark:hover:bg-gray-800'
                                    }`}
                                  >
                                    {languageFlag(lang)}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          {/* Stored text is markup (**bold**, _italic_, {br}, {p}…): render it, don't print it. */}
                          <div data-testid="card-text" className="p-3 rounded bg-gray-50 dark:bg-gray-800">
                            <RulesText text={activeText} className="text-gray-800 dark:text-gray-200" />
                          </div>
                        </div>
                      )
                    })()}

                    {/* Keywords - SAFE VERSION */}
                    {Array.isArray(printing.keywords) && printing.keywords.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-sm mb-1.5">Keywords</h3>
                        <div className="flex flex-wrap gap-2">
                          {printing.keywords.map((keyword: string, index: number) => (
                            <Badge key={`${keyword}-${index}`} variant="secondary">
                              {keyword}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Types - SAFE VERSION */}
                    {Array.isArray(printing.types) && printing.types.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-sm mb-1.5">Types</h3>
                        <div className="flex flex-wrap gap-2">
                          {printing.types.map((type: string, index: number) => (
                            <Badge key={`${type}-${index}`} variant="outline">
                              {type}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Classes - SAFE VERSION */}
                    {Array.isArray(printing.classes) && printing.classes.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-sm mb-1.5">Classes</h3>
                        <div className="flex flex-wrap gap-2">
                          {printing.classes.map((cls: string, index: number) => (
                            <Badge key={`${cls}-${index}`} variant="default">
                              {cls}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Talents - SAFE VERSION */}
                    {Array.isArray(printing.talents) && printing.talents.length > 0 && (
                      <div>
                        <h3 className="font-semibold text-sm mb-1.5">Talents</h3>
                        <div className="flex flex-wrap gap-2">
                          {printing.talents.map((talent: string, index: number) => (
                            <Badge key={`${talent}-${index}`} variant="destructive">
                              {talent}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="technical" className="mt-3">
                <Card>
                  <CardHeader className="p-4 pb-2">
                    <CardTitle className="text-base">Technical Details</CardTitle>
                  </CardHeader>
                  <CardContent className="p-4 pt-2">
                    <div className="grid grid-cols-1 gap-2 text-sm break-words">
                      <div>
                        <strong>Printing ID:</strong> {printing.printing_id}
                      </div>
                      <div>
                        <strong>Card Unique ID:</strong> {printing.card_unique_id || printing.cardId}
                      </div>
                      {printing.collector_number && (
                        <div>
                          <strong>Card Number:</strong> {printing.collector_number}
                        </div>
                      )}
                      <div>
                        <strong>Set Code:</strong> {printing.set}
                      </div>
                      <div>
                        <strong>Edition:</strong> {printing.edition}
                      </div>
                      <div>
                        <strong>Foiling:</strong> {printing.foiling}
                      </div>
                      <div>
                        <strong>Rarity:</strong> {printing.rarity}
                      </div>
                      {printing.color && (
                        <div>
                          <strong>Color:</strong> {printing.color}
                        </div>
                      )}
                      {printing.pitch !== null && (
                        <div>
                          <strong>Pitch:</strong> {printing.pitch}
                        </div>
                      )}
                      {Array.isArray(printing.artists) && printing.artists.length > 0 && (
                        <div>
                          <strong>Artists:</strong> {printing.artists.join(', ')}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>

          {/* Binder Selector Modal */}
          {showBinderSelector && printing && (
            <BinderSelector
              printingId={printing.printing_id || printing.unique_id}
              cardName={printing.display_name || printing.name}
              onSuccess={() => setShowBinderSelector(false)}
              onCancel={() => setShowBinderSelector(false)}
            />
          )}
        </div>

        {/* LEFT: large preview of the selected printing */}
        <aside className="order-1 xl:sticky xl:top-20 xl:self-start">
          {(() => {
            const rail = (otherPrintings.length > 0
              ? otherPrintings.find((p: any) => (p.printing_id || p.unique_id) === selectedSiblingId)
              : null) || printing
            const railSetName = SET_MAP[rail.set as keyof typeof SET_MAP] || rail.set?.toUpperCase() || 'Unknown'
            const railFoiling = FOILING_MAP[rail.foiling as keyof typeof FOILING_MAP] || rail.foiling
            const railEdition = rail.edition && rail.edition !== 'n'
              ? EDITION_MAP[rail.edition as keyof typeof EDITION_MAP] || rail.edition.toUpperCase()
              : null
            const railLang = (rail.language || 'en').toLowerCase()
            const setLogo = rail.set ? getSetImageOrFallback(rail.set, rail.set) : null
            const hasPitch = rail.pitch != null && rail.pitch > 0
            const hasCost = rail.cost != null
            const hasPower = rail.power != null
            const hasDefense = rail.defense != null
            const isViewingDifferent = selectedSiblingId && selectedSiblingId !== resolvedParams.printing_id
            const railName = rail.display_name || rail.name
            const otherFaceUrl = typeof rail.other_face_image_url === 'string' && rail.other_face_image_url ? rail.other_face_image_url : null
            const otherFaceName = rail.other_face_name || 'other face'
            const railId = rail.printing_id || rail.unique_id
            const showingOtherFace = flippedRailId === railId && !!otherFaceUrl

            return (
              <div className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 p-3 space-y-2.5">
                <div className="relative max-w-[300px] sm:max-w-[360px] mx-auto xl:max-w-none">
                  <FoilCardImage
                    foiling={rail.foiling}
                    artStyle={artStylesFromPrinting(rail.art_variations, rail.is_extended_art)}
                    foilInset={foilInsetFromValues(rail.foil_inset_top, rail.foil_inset_right, rail.foil_inset_bottom, rail.foil_inset_left, rail.foil_inset_round)}
                    src={(showingOtherFace ? otherFaceUrl : rail.image_url) || '/placeholder.svg'}
                    alt={showingOtherFace ? otherFaceName : railName}
                    className="w-full rounded-md shadow"
                    imgClassName="w-full h-auto rounded-md"
                    expandable
                  />
                  {/* Flip - double-faced cards only. Always shown (not hover-gated):
                      the button IS the "this card has a back" cue (same as /opt). */}
                  {otherFaceUrl && (
                    <button
                      type="button"
                      aria-label={showingOtherFace ? `Flip back to ${railName}` : `Flip to ${otherFaceName}`}
                      title={showingOtherFace ? `Show ${railName}` : `Show ${otherFaceName}`}
                      aria-pressed={showingOtherFace}
                      onClick={() => setFlippedRailId(showingOtherFace ? null : railId)}
                      className={`absolute top-2 right-2 z-10 w-8 h-8 rounded-md flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                        showingOtherFace
                          ? 'bg-blue-600 text-white hover:bg-blue-700'
                          : 'bg-black/50 text-white/90 hover:bg-black/70 hover:text-white'
                      }`}
                    >
                      <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* The main action of the rail: straight under the card. */}
                {rail.tcgplayer_url && (
                  <TcgAffiliateLink
                    tcgplayerUrl={rail.tcgplayer_url}
                    feature="PrintingRailBuy"
                    className="flex h-10 items-center justify-center gap-2 rounded-md bg-blue-600 px-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-gray-900"
                    title={`Buy ${rail.display_name || rail.name} on TCGplayer`}
                  >
                    <span>Buy on</span>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="https://imagedelivery.net/jR5MG4_30kkyiS4RKxXOPg/596dace2-8614-4efc-b58d-0b0ebdc0d300/public"
                      alt="TCGplayer"
                      className="h-4 w-auto"
                    />
                    {rail.tcg_low != null && rail.tcg_low > 0 && (
                      <span className="ml-auto tabular-nums">{formatPrice(rail.tcg_low)}</span>
                    )}
                  </TcgAffiliateLink>
                )}

                {setLogo && (
                  <div className="flex justify-center">
                    <img
                      src={setLogo}
                      alt={rail.set?.toUpperCase() || ''}
                      title={rail.set?.toUpperCase() || ''}
                      className="h-8 w-auto object-contain drop-shadow-[0_1px_1px_rgba(0,0,0,0.6)]"
                    />
                  </div>
                )}

                <div>
                  <div data-testid="rail-printing-name" className="text-sm font-semibold text-gray-900 dark:text-white">
                    {rail.display_name || rail.name}
                    {rail.collector_number && (
                      <span className="font-normal text-gray-500 dark:text-gray-400 font-mono"> — {rail.collector_number}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300 flex-wrap mt-1">
                    <span aria-label={`Language: ${railLang}`}>{languageFlag(railLang)}</span>
                    {rail.rarity && <RarityIcon rarityCode={rail.rarity} size="sm" />}
                    {railEdition && <span>{railEdition}</span>}
                    {railFoiling && <span>{railFoiling}</span>}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{railSetName}</div>
                </div>

                {(hasPitch || hasCost || hasPower || hasDefense) && (
                  <div className="flex items-center justify-center gap-2.5 text-sm text-gray-700 dark:text-gray-200">
                    {hasPitch && (
                      <span className="inline-flex items-center" title={`Pitch ${rail.pitch}`}>
                        <img src={`/fab/symbols/pitch${rail.pitch}.png`} alt={`Pitch ${rail.pitch}`} className="w-5 h-5 object-contain" />
                      </span>
                    )}
                    {hasCost && (
                      <span className="relative inline-flex items-center justify-center w-5 h-5 shrink-0" title={`Cost ${rail.cost}`}>
                        <img src="/fab/symbols/cost.png" alt="Cost" className="w-5 h-5 object-contain" />
                        <span className="absolute font-bold text-[10px] leading-none text-white drop-shadow-[0_0_2px_rgba(0,0,0,1)]">{rail.cost}</span>
                      </span>
                    )}
                    {hasPower && (
                      <span className="inline-flex items-center gap-1 tabular-nums font-semibold" title={`Power ${rail.power}`}>
                        <span>{rail.power}</span>
                        <img src="/fab/symbols/power.png" alt="Power" className="w-4 h-4 object-contain" />
                      </span>
                    )}
                    {hasDefense && (
                      <span className="inline-flex items-center gap-1 tabular-nums font-semibold" title={`Defense ${rail.defense}`}>
                        <span>{rail.defense}</span>
                        <img src="/fab/symbols/block.png" alt="Defense" className="w-4 h-4 object-contain" />
                      </span>
                    )}
                  </div>
                )}

                {isViewingDifferent && (
                  <Link
                    href={`/printing/${selectedSiblingId}`}
                    className="block w-full text-center py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-medium transition-colors"
                  >
                    Go to This Printing's Page
                  </Link>
                )}
              </div>
            )
          })()}
        </aside>
      </div>

      </div>
    </>
  )
}
