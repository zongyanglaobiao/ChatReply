import type {NextRequest} from 'next/server';
import {sessionRequest} from '../../../../../../server/business/sessions';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function DELETE(req:NextRequest,context:Context){return sessionRequest(req,(await context.params).id);}
