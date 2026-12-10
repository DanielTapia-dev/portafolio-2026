import {getMode} from '@/lib/avatar/budget';
import {readAvatarConfig} from '@/lib/avatar/config';
import {getAvatarRedis} from '@/lib/avatar/redis';
import {readAnamConfig, readVideoAvailability} from '@/lib/avatar/video';

// Read at request time so the mode never gets frozen into the build.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const config = readAvatarConfig();
  const redis = getAvatarRedis(config);
  const now = new Date();
  const [mode, video] = await Promise.all([
    getMode(redis, config, now),
    readVideoAvailability({config, anam: readAnamConfig(), redis, now: () => now})
  ]);
  return Response.json(
    {mode, video},
    {headers: {'Cache-Control': 'public, s-maxage=30'}}
  );
}
