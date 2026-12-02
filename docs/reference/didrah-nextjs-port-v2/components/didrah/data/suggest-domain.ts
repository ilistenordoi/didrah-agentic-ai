import type { Domain } from "@/lib/didrah/types";

/**
 * Conservative rule-based domain suggestion (keywords, not AI). The manager always confirms the domain.
 * The existing frontend has its own version in lib/strategic-domains.ts: prefer that one when integrating.
 */
export function suggestDomain(text: string): { kind: "single"; domainId: Domain["id"]; reason: string } | { kind: "ambiguous"; options: Array<{ domainId: Domain["id"]; reason: string }> } | null {
  const t = text.trim();
  if (t.length < 6) return null;
  const brand = /جایگاه|برند|رقبا|تمایز|ارزش پیشنهادی/.test(t);
  const business = /رشد|سود|بازار جدید|کسب‌وکار|درآمد/.test(t);
  const comms = /کمپین|پیام|رسانه|تبلیغ/.test(t);
  const product = /محصول|خط تولید|دمنوش/.test(t);
  const visual = /لوگو|هویت بصری|بسته‌بندی|رنگ/.test(t);
  const hits: Array<{ domainId: Domain["id"]; reason: string }> = [];
  if (brand) hits.push({ domainId: "brand_strategy", reason: "به جایگاه، رقبا یا تمایز اشاره دارد" });
  if (business) hits.push({ domainId: "business_strategy", reason: "به رشد، درآمد یا بازار اشاره دارد" });
  if (comms) hits.push({ domainId: "integrated_communications", reason: "به پیام یا کمپین اشاره دارد" });
  if (product) hits.push({ domainId: "product_development", reason: "به محصول یا خط تولید اشاره دارد" });
  if (visual) hits.push({ domainId: "visual_identity", reason: "به جنبه‌های بصری اشاره دارد" });
  if (hits.length === 1) return { kind: "single", domainId: hits[0]!.domainId, reason: hits[0]!.reason };
  if (hits.length > 1) return { kind: "ambiguous", options: hits.slice(0, 3) };
  return { kind: "ambiguous", options: [{ domainId: "business_strategy", reason: "واژه کلیدی روشنی پیدا نشد" }, { domainId: "brand_strategy", reason: "واژه کلیدی روشنی پیدا نشد" }] };
}

