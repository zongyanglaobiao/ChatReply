import type {NextRequest} from 'next/server';
import {memoryRequest} from '../../../../../server/business/memories';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(req:NextRequest,context:Context){return memoryRequest(req,(await context.params).id);}
export async function PATCH(req:NextRequest,context:Context){return memoryRequest(req,(await context.params).id);}
export async function DELETE(req:NextRequest,context:Context){return memoryRequest(req,(await context.params).id);}
