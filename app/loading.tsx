import { LoaderCircle } from 'lucide-react';

export default function Loading() {
  return (
    <div className="grid min-h-dvh place-items-center bg-paper">
      <div className="flex flex-col items-center gap-3 text-ink-soft">
        <LoaderCircle className="size-8 animate-spin" aria-hidden="true" />
        <p className="text-sm" role="status">
          Wczytywanie rejonów…
        </p>
      </div>
    </div>
  );
}
