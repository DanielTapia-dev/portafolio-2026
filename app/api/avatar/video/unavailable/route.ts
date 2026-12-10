import {defaultVideoDeps, handleVideoUnavailable} from '@/lib/avatar/video';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = (request: Request) => handleVideoUnavailable(request, defaultVideoDeps());
