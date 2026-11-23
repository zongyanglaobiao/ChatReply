import type {NextRequest} from 'next/server';
import {summaryRequest} from '../../../../../server/business/summaries';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(req:NextRequest,context:Context){return summaryRequest(req,(await context.params).id);}
export async function PATCH(req:NextRequest,context:Context){return summaryRequest(req,(await context.params).id);}
