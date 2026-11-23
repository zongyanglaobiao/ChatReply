import type {NextRequest} from 'next/server';
import {materialRequest} from '../../../../server/business/materials';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return materialRequest(req);}
export async function POST(req:NextRequest){return materialRequest(req);}
