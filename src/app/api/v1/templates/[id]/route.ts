import type {NextRequest} from 'next/server';
import {templateRequest} from '../../../../../server/business/templates';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
export async function GET(req:NextRequest,context:Context){return templateRequest(req,(await context.params).id);}
export async function PATCH(req:NextRequest,context:Context){return templateRequest(req,(await context.params).id);}
export async function DELETE(req:NextRequest,context:Context){return templateRequest(req,(await context.params).id);}
export async function POST(req:NextRequest,context:Context){return templateRequest(req,(await context.params).id);}
