import {defaultVideoDeps, handleVideoSession} from '@/lib/avatar/video';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = (request: Request) => handleVideoSession(request, defaultVideoDeps());
