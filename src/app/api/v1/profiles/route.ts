import type {NextRequest} from 'next/server';
import {profileRequest} from '../../../../server/business/profiles';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return profileRequest(req);}
export async function POST(req:NextRequest){return profileRequest(req);}
