import { getSiteMetadata } from '@/shared/utils/favicon';
import { NextRequest } from 'next/server';


export const revalidate = 600;        // 10 min edge cache

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get('url');
  if (!url) return new Response('url param required', { status: 400 });

  const meta = await getSiteMetadata(url);
  return Response.json(meta, { status: 200 });
}
