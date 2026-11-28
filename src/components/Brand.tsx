// The brand's video and mascot at the top of /demo (D-075): files from public/brand/, no styling values of their own.

/** The animation: autoplay, muted, looping, inline on a phone; shown whole at its own aspect ratio, never cropped (D-076). */
export function BrandVideo({ src, testId }: { src: string; testId?: string }) {
  return <video data-testid={testId} src={src} autoPlay muted loop playsInline aria-hidden="true" width={1152} height={768} className="block h-auto w-full rounded-card bg-paper object-contain" />;
}

/** The mascot, in the logo's green circle, larger. */
export function Mascot({ src, alt, testId }: { src: string; alt: string; testId?: string }) {
  return (
    <span data-testid={testId} className="block size-24 flex-none overflow-hidden rounded-full bg-logo">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static image from public/ */}
      <img src={src} alt={alt} width={96} height={96} className="block size-24 object-cover" />
    </span>
  );
}
