import type {NextRequest} from 'next/server';
import {memoryRequest} from '../../../../server/business/memories';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return memoryRequest(req);}
export async function POST(req:NextRequest){return memoryRequest(req);}
