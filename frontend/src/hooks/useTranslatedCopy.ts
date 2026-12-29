import { useEffect, useState } from 'react';
import type { LanguageCode, StructuredRecommendation } from '@contracts/types';
import { translateWithSarvam } from '@/services/sarvam';

/**
 * Instant native Malayalam dictionaries for dynamic store alerts & categories
 * so UI + AI alerts work 100% in Malayalam immediately even offline or before Sarvam keys are set.
 */
const ML_EXACT_STRINGS: Record<string, string> = {
  'Smart Inventory': 'സ്മാർട്ട് ഇൻവെന്ററി',
  'Inventory Control': 'സ്റ്റോക്ക് നിയന്ത്രണം',
  'Expiry & Waste Prevention': 'കാലാവധി & പാഴാക്കൽ തടയൽ',
  'Profit Intelligence': 'ലാഭ വിശകലനം',
  'Working Capital': 'പ്രവർത്തന മൂലധനം',
  'Customer Intelligence': 'ഉപഭോക്തൃ വിശകലനം',
  'Demand Forecast': 'ഡിമാൻഡ് പ്രവചനം',
  'Reorder 25 stockout-risk items immediately': 'സ്റ്റോക്ക് തീരാൻ സാധ്യതയുള്ള 25 ഉൽപ്പന്നങ്ങൾ ഉടൻ റീഓർഡർ ചെയ്യുക',
  'Mark down 12 batches expiring within 14 days': '14 ദിവസത്തിനുള്ളിൽ കാലാവധി തീരുന്ന 12 ബാച്ചുകൾക്ക് ഡിസ്കൗണ്ട് നൽകുക',
  'Curb unapproved discounting on declining-margin items': 'ലാഭം കുറയുന്ന ഉൽപ്പന്നങ്ങളിലെ അനാവശ്യ ഡിസ്കൗണ്ടുകൾ നിയന്ത്രിക്കുക',
  'Release ₹36,140 tied up in slow & dead stock': 'വിൽക്കാതെ കിടക്കുന്ന സ്റ്റോക്കിലെ ₹36,140 മൂലധനം തിരിച്ചുപിടിക്കുക',
  '25 fast-moving products (including Palakkad Matta Rice (5 kg) and Kera Cold-Pressed Coconut Oil (1 L)) have Days of Cover equal to or below their supplier lead time.':
    'വേഗത്തിൽ വിൽക്കുന്ന 25 ഉൽപ്പന്നങ്ങളുടെ (പാലക്കാട് മട്ട അരി 5 kg, കേര വെളിച്ചെണ്ണ 1 L ഉൾപ്പെടെ) സ്റ്റോക്ക് വിതരണ സമയത്തേക്കാൾ കുറവാണ്.',
  '2 batches have already expired and 12 dairy, bakery, and frozen batches expire within 14 days.':
    '2 ബാച്ചുകളുടെ കാലാവധി കഴിഞ്ഞു; 12 പാൽ, ബേക്കറി, ഫ്രോസൺ ബാച്ചുകളുടെ കാലാവധി 14 ദിവസത്തിനുള്ളിൽ അവസാനിക്കും.',
  '6 items saw margin drops up to 4.2% due to promo discounts and fresh produce returns.':
    'പ്രമോ ഡിസ്കൗണ്ടുകളും പഴം-പച്ചക്കറി റിട്ടേണുകളും കാരണം 6 ഉൽപ്പന്നങ്ങളുടെ ലാഭവിഹിതം 4.2% വരെ കുറഞ്ഞു.',
  '7 specialty items (Almond Flour, Truffle Pretzels, Almond Milk) have not moved in 45–112 days.':
    '7 സ്പെഷ്യാലിറ്റി ഉൽപ്പന്നങ്ങൾ (ആൽമണ്ട് ഫ്ലോർ, ട്രഫിൾ പ്രെറ്റ്സെൽ, ആൽമണ്ട് മിൽക്ക്) 45–112 ദിവസമായി വിറ്റഴിക്കപ്പെട്ടിട്ടില്ല.',
  'Approve purchase order for the 25 stockout-risk SKUs today to prevent weekend stockouts.':
    'വാരാന്ത്യത്തിൽ സ്റ്റോക്ക് തീരാതിരിക്കാൻ 25 ഉൽപ്പന്നങ്ങൾക്കുള്ള പർച്ചേസ് ഓർഡർ ഇന്ന് തന്നെ നൽകുക.',
  'Quarantine 2 expired batches immediately and offer 15–25% markdown on items expiring in 1–3 days.':
    'കാലാവധി കഴിഞ്ഞ 2 ബാച്ചുകൾ മാറ്റി, 1–3 ദിവസത്തിനുള്ളിൽ തീരുന്നവയ്ക്ക് 15–25% ഡിസ്കൗണ്ട് നൽകുക.',
  'Audit promo discounts on Coconut Oil and Dairy; move high-shrinkage produce to daily chill replenishment.':
    'വെളിച്ചെണ്ണ, പാൽ ഡിസ്കൗണ്ടുകൾ പരിശോധിച്ച് പഴം-പച്ചക്കറികൾക്ക് പ്രതിദിന സ്റ്റോക്ക് ക്രമീകരിക്കുക.',
  'Halt repeat orders on dead stock and run a 25% checkout bundle discount to free working capital.':
    'വിൽക്കാത്ത ഉൽപ്പന്നങ്ങളുടെ പുതിയ ഓർഡർ നിർത്തി 25% ക്ലിയറൻസ് ഓഫറിലൂടെ പണം തിരികെ നേടുക.',
};

const HI_EXACT_STRINGS: Record<string, string> = {
  'Smart Inventory': 'स्मार्ट इन्वेंटरी',
  'Inventory Control': 'स्टॉक नियंत्रण',
  'Expiry & Waste Prevention': 'एक्सपायरी व नुकसान रोकथाम',
  'Profit Intelligence': 'मुनाफ़ा विश्लेषण',
  'Working Capital': 'वर्किंग कैपिटल',
  'Customer Intelligence': 'ग्राहक विश्लेषण',
  'Reorder 25 stockout-risk items immediately': 'स्टॉक खत्म होने वाले 25 उत्पाद तुरंत रीऑर्डर करें',
  'Mark down 12 batches expiring within 14 days': '14 दिन में एक्सपायर होने वाले 12 बैच पर छूट दें',
  'Curb unapproved discounting on declining-margin items': 'कम होते मार्जिन वाले उत्पादों पर अनावश्यक डिस्काउंट रोकें',
  'Release ₹36,140 tied up in slow & dead stock': 'धीमे व डेड स्टॉक में फंसे ₹36,140 मुक्त करें',
};

export function translateStaticKnown(text: string, lang: LanguageCode): string | null {
  if (lang === 'en') return text;
  if (lang === 'ml' && ML_EXACT_STRINGS[text]) return ML_EXACT_STRINGS[text];
  if (lang === 'hi' && HI_EXACT_STRINGS[text]) return HI_EXACT_STRINGS[text];
  return null;
}

/**
 * Translates an array of StructuredRecommendation objects cleanly via native dictionary
 * plus live Sarvam translation (mayura:v1) with caching when Sarvam keys are configured.
 */
export function useTranslatedRecommendations(
  recs: StructuredRecommendation[],
  lang: LanguageCode
): StructuredRecommendation[] {
  const [translated, setTranslated] = useState<StructuredRecommendation[]>(recs);

  useEffect(() => {
    if (lang === 'en' || recs.length === 0) {
      setTranslated(recs);
      return;
    }

    // Immediate pass using local curated translations
    const instant = recs.map((r) => ({
      ...r,
      category: translateStaticKnown(r.category, lang) || r.category,
      title: translateStaticKnown(r.title, lang) || r.title,
      observed: translateStaticKnown(r.observed, lang) || r.observed,
      recommended_action: translateStaticKnown(r.recommended_action, lang) || r.recommended_action,
      why_it_matters: translateStaticKnown(r.why_it_matters, lang) || r.why_it_matters,
    }));
    setTranslated(instant);

    let active = true;
    void (async () => {
      const resolved = await Promise.all(
        instant.map(async (r, idx) => {
          const orig = recs[idx];
          const needCat = !translateStaticKnown(orig.category, lang);
          const needTitle = !translateStaticKnown(orig.title, lang);
          const needObs = !translateStaticKnown(orig.observed, lang);
          const needAct = !translateStaticKnown(orig.recommended_action, lang);

          if (!needCat && !needTitle && !needObs && !needAct) {
            return r;
          }

          const [cTx, tTx, oTx, aTx] = await Promise.all([
            needCat ? translateWithSarvam(orig.category, lang, 'en') : Promise.resolve({ translatedText: r.category }),
            needTitle ? translateWithSarvam(orig.title, lang, 'en') : Promise.resolve({ translatedText: r.title }),
            needObs ? translateWithSarvam(orig.observed, lang, 'en') : Promise.resolve({ translatedText: r.observed }),
            needAct ? translateWithSarvam(orig.recommended_action, lang, 'en') : Promise.resolve({ translatedText: r.recommended_action }),
          ]);

          return {
            ...r,
            category: cTx.translatedText || r.category,
            title: tTx.translatedText || r.title,
            observed: oTx.translatedText || r.observed,
            recommended_action: aTx.translatedText || r.recommended_action,
          };
        })
      );

      if (active) setTranslated(resolved);
    })();

    return () => {
      active = false;
    };
  }, [recs, lang]);

  return translated;
}
