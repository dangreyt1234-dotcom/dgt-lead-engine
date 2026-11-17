import type { Profile, Analysis } from "@workspace/api-zod";
import { DomainError } from "./model";

// Local and explainable, deliberately no paid AI API, website fetching or scraping.
const sectors = [
  { words: /travel|touris|destination|hotel|hospitality|booking|holiday|event/i, industries: ["Hospitality", "Travel & tourism", "Events & venues"], keywords: ["independent hotels", "tour operators", "event venues", "corporate travel"] },
  { words: /web|design|digital|marketing|seo|brand|social/i, industries: ["Professional services", "Retail & e-commerce", "Hospitality"], keywords: ["independent businesses", "online presence", "customer acquisition", "website improvement"] },
  { words: /software|technology|saas|it support|cyber|automation/i, industries: ["Technology", "Professional services", "Manufacturing"], keywords: ["business software", "process automation", "growing teams", "IT operations"] },
  { words: /clean|facilit|maintenance|property|construction|building/i, industries: ["Property management", "Construction", "Facilities management"], keywords: ["commercial premises", "property managers", "maintenance contracts", "office facilities"] },
  { words: /account|financ|bookkeep|legal|consult/i, industries: ["Professional services", "Small businesses", "Retail & e-commerce"], keywords: ["business owners", "growing companies", "professional advice", "operational support"] },
  { words: /health|fitness|medical|wellness/i, industries: ["Health & wellness", "Fitness", "Professional services"], keywords: ["independent clinics", "wellness providers", "fitness studios", "practice management"] },
];
export function analyse(profile: Profile): Analysis {
  const text = [profile.description, profile.services, profile.icp].join(" ").trim();
  if (text.length < 20) throw new DomainError("Add at least 20 characters describing your business, services or ideal customers, then choose Analyse business. A website is optional.");
  const matches = sectors.filter(s => s.words.test(text));
  const words = text.toLowerCase().match(/[a-z][a-z-]{3,}/g) ?? [];
  const stop = new Set(["that","with","from","this","your","their","they","have","help","business","businesses","company","companies","provide","services","customers","clients","about","into","more","want","need","them","which","using"]);
  const keywords = [...new Set([...words.filter(w => !stop.has(w)).slice(0, 12), ...matches.flatMap(m => m.keywords)])].slice(0, 18);
  return {
    industries: [...new Set(matches.flatMap(m => m.industries))].slice(0, 8).length ? [...new Set(matches.flatMap(m => m.industries))].slice(0, 8) : ["Professional services", "Small businesses"],
    keywords, regions: ["United Kingdom", "United States"],
    rationale: `Suggestions use your saved description, services and ideal-client information${matches.length ? `, matching ${matches.length} service categories` : ""}. No website was crawled and no contacts were discovered. These are editable starting points, not verified market research. Review the industries and regions before confirming.`,
    confirmed: false,
  };
}
