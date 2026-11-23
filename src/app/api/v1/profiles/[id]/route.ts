import type {NextRequest} from 'next/server';
import {profileRequest} from '../../../../../server/business/profiles';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(req:NextRequest,context:Context){return profileRequest(req,(await context.params).id);}
export async function PATCH(req:NextRequest,context:Context){return profileRequest(req,(await context.params).id);}
