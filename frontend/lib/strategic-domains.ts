import { createApiRequest, DidrahApiError } from './api-http';
import type { StrategyPath } from './projects';

const domainDefinitions = {
  business_strategy: ['business', 'استراتژی کسب‌وکار', /استراتژی کسب.وکار|business strategy/u],
  brand_strategy: ['brand', 'استراتژی برند', /برند|جایگاه.یابی|\bbrand(?:ing)?\b/u],
  integrated_communications: ['communications', 'استراتژی ارتباطات یکپارچه', /ارتباطات یکپارچه|integrated communications/u],
  product_development: ['product', 'استراتژی توسعه محصول', /توسعه محصول|product development/u],
  visual_identity: ['visual-identity', 'راهبرد هویت بصری', /هویت بصری|visual identity/u],
} as const;

export type StrategicDomainId = keyof typeof domainDefinitions;
export interface StrategicDomain {
  id: StrategicDomainId;
  path: StrategyPath;
  label: string;
  status: 'reference_mvp' | 'contract_only';
}

export const localDomains: StrategicDomain[] = (Object.keys(domainDefinitions) as StrategicDomainId[]).map(id => ({
  id, path: domainDefinitions[id][0], label: domainDefinitions[id][1],
  status: id === 'brand_strategy' ? 'reference_mvp' : 'contract_only',
}));

// A future implementation can supply a suggestion from the server at this boundary.
export type SuggestStrategicDomain = (question: string) => StrategicDomainId | null;
export const suggestStrategicDomain: SuggestStrategicDomain = question => {
  const clean = question.normalize('NFKC').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
  const matches = localDomains.filter(domain => domainDefinitions[domain.id][2].test(clean));
  return matches.length === 1 ? matches[0].id : null;
};

export function canStartDomain(domains: StrategicDomain[], id: string) {
  return domains.some(domain => domain.id === id && domain.path === 'brand' && domain.status === 'reference_mvp');
}

export async function listStrategicDomains(baseUrl: string, fetcher: typeof fetch = fetch): Promise<StrategicDomain[]> {
  const body = await createApiRequest(baseUrl, fetcher)<unknown>('strategic-domains', undefined, 12000);
  const invalid = () => new DidrahApiError('فهرست مسیرهای راهبردی معتبر نیست.', 0, 'invalid_response');
  if (!Array.isArray(body) || body.length !== localDomains.length) throw invalid();
  return localDomains.map(domain => {
    const matches = body.filter(item => item?.id === domain.id);
    const item = matches[0];
    if (matches.length !== 1 || item.project_path !== domain.path || typeof item.name_fa !== 'string' ||
      (item.status !== 'reference_mvp' && item.status !== 'contract_only')) throw invalid();
    return { ...domain, label: item.name_fa, status: item.status };
  });
}
