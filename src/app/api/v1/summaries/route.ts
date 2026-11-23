import type {NextRequest} from 'next/server';
import {summaryRequest} from '../../../../server/business/summaries';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return summaryRequest(req);}
export async function POST(req:NextRequest){return summaryRequest(req);}
