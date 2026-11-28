/** Another page of the app shown in a phone-sized frame, with a caption above it. */
export function PhoneFrame({ src, caption, testId }: { src: string; caption: string; testId?: string }) {
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-sm text-muted">{caption}</figcaption>
      <iframe
        data-testid={testId}
        src={src}
        title={caption}
        className="h-(--tufi-phone-height) w-(--tufi-phone-width) rounded-card border border-border bg-background"
      />
    </figure>
  );
}
