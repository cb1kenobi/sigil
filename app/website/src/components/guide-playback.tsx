import { RecordingPlayer } from '@/components/recording-player';
import type { GuidePlaybackData } from '@/lib/guide-playback';

/** What a guide builds, before the guide: its recording, and a line saying what it is. */
export function GuidePlayback({ columns, label, poster, rows, src }: GuidePlaybackData) {
  return (
    <div className="mb-10">
      <RecordingPlayer columns={columns} label={label} poster={poster} rows={rows} src={src} />
      <p className="mt-4 text-small text-muted">{label}.</p>
    </div>
  );
}
