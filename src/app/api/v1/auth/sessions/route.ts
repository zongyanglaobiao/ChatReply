import type {NextRequest} from 'next/server';
import {sessionRequest} from '../../../../../server/business/sessions';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:NextRequest){return sessionRequest(req);}
