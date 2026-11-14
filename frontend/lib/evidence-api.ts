import { createApiRequest, DidrahApiError } from './api-http';

export interface DocumentMatch { fileName:string; method:string; qualityStatus:string; pageNumber:number|null; startLine:number|null; endLine:number|null; text:string; matchedTerms:string[]; retrievalEligible:boolean }
export interface DatasetCandidate { fileName:string; sheetName:string|null; rowCount:number; columns:{name:string;dataType:string}[]; matchedTerms:string[] }
export interface EvidenceSearchResult { limitations:string[]; documents:DocumentMatch[]; structuredData:DatasetCandidate[] }
const isRecord=(v:unknown):v is Record<string,unknown> => typeof v==='object'&&v!==null;
export function parseEvidenceSearch(value:unknown):EvidenceSearchResult {
 const invalid=(): never=>{throw new DidrahApiError('پاسخ جست‌وجوی منابع از backend ناقص یا نامعتبر است. دوباره تلاش کنید.',502,'invalid_response')};
 if(!isRecord(value)) return invalid();
 const root=value;
 if(!Array.isArray(root.limitations)||!root.limitations.every(x=>typeof x==='string')||!Array.isArray(root.documents)||!Array.isArray(root.structuredData)) return invalid();
 for(const x of root.documents){if(!isRecord(x)||typeof x.fileName!=='string'||typeof x.method!=='string'||typeof x.qualityStatus!=='string'||typeof x.text!=='string'||!Array.isArray(x.matchedTerms)||typeof x.retrievalEligible!=='boolean'||!(x.pageNumber===null||typeof x.pageNumber==='number')||!(x.startLine===null||typeof x.startLine==='number')||!(x.endLine===null||typeof x.endLine==='number'))invalid()}
 for(const x of root.structuredData){if(!isRecord(x)||typeof x.fileName!=='string'||!(x.sheetName===null||typeof x.sheetName==='string')||typeof x.rowCount!=='number'||!Array.isArray(x.columns)||!x.columns.every(c=>isRecord(c)&&typeof c.name==='string'&&typeof c.dataType==='string')||!Array.isArray(x.matchedTerms))invalid()}
 return value as unknown as EvidenceSearchResult;
}
export function createEvidenceApi(base:string,fetcher:typeof fetch=fetch){const request=createApiRequest(base,fetcher);return {async search(projectId:string,q:string,limit=10){const body=await request<unknown>(`projects/${encodeURIComponent(projectId)}/evidence/search?q=${encodeURIComponent(q)}&limit=${limit}`);return parseEvidenceSearch(body)}}}
