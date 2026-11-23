import type {NextRequest} from 'next/server';
import {templateRequest} from '../../../../server/business/templates';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return templateRequest(req);}
export async function POST(req:NextRequest){return templateRequest(req);}
