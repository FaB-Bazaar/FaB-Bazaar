"use client"

// The one ad on the site: a bar pinned to the bottom of an article page.
// Mounted only by app/articles/[author]/[slug]/page.tsx (lib/ads/article-ads.test.ts
// fails if anything else mounts it or loads Google ad code).

import { useContext, useEffect, useRef } from "react"
import { useCookieConsent } from "@/contexts/CookieConsentContext"
import { AuthContext } from "@/contexts/AuthContext"
import { ADSENSE_CLIENT, ARTICLE_AD_SLOT, shouldShowArticleAd } from "@/lib/ads/article-ads"

declare global {
  interface Window {
    adsbygoogle?: unknown[]
  }
}

const SCRIPT_ID = "adsense-script"

function loadAdSense() {
  if (document.getElementById(SCRIPT_ID)) return
  const script = document.createElement("script")
  script.id = SCRIPT_ID
  script.async = true
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`
  script.crossOrigin = "anonymous"
  document.head.appendChild(script)
}

export function ArticleAd() {
  const auth = useContext(AuthContext)
  const { consentGiven, consentOptions } = useCookieConsent()
  const requested = useRef(false)
  const isProduction = process.env.NODE_ENV === "production"

  // Wait for sign-in to settle so a supporter never gets an ad request.
  const show =
    !auth?.loading &&
    shouldShowArticleAd({
      consentGiven,
      advertising: consentOptions.advertising,
      isSupporter: !!auth?.user?.isMetafySupporter,
    })

  useEffect(() => {
    if (!show || !isProduction || requested.current) return
    requested.current = true
    loadAdSense()
    try {
      ;(window.adsbygoogle = window.adsbygoogle || []).push({})
    } catch (error) {
      console.error("AdSense error:", error)
    }
  }, [show, isProduction])

  if (!show) return null

  return (
    // Google marks a slot it has no ad for as unfilled; the bar and the space
    // kept for it then disappear, so readers never get an empty strip. Hidden
    // only AFTER that answer: a slot with no size is never requested at all.
    <div className="has-[ins[data-ad-status=unfilled]]:hidden">
      {/* Keeps the end of the page clear of the pinned bar. */}
      <div aria-hidden="true" className="h-[66px] sm:h-[106px]" />
      <aside
        aria-label="Advertisement"
        data-testid="article-ad"
        className="fixed bottom-0 left-0 right-0 z-[40] border-t border-gray-300 bg-white dark:border-gray-700 dark:bg-gray-900"
      >
        <div className="mx-auto flex h-[66px] w-full max-w-6xl items-center justify-center overflow-hidden px-2 sm:h-[106px]">
          {isProduction ? (
            <ins
              className="adsbygoogle h-[50px] w-[320px] sm:h-[90px] sm:w-[728px]"
              style={{ display: "inline-block" }}
              data-ad-client={ADSENSE_CLIENT}
              data-ad-slot={ARTICLE_AD_SLOT}
            />
          ) : (
            <p className="text-sm text-gray-700 dark:text-gray-300">Ad shows here on the live site</p>
          )}
        </div>
      </aside>
    </div>
  )
}
