/** The letter at the top of an index page: క · KA */
export function SectionHeading({ letter, caption }: { letter: string; caption?: string }) {
  return (
    <div className="flex items-baseline justify-center gap-3 border-b-2 border-brand pb-2">
      <span className="font-book text-3xl font-bold tracking-widest text-brand">{letter}</span>
      {caption && <span className="text-sm tracking-[0.2em] text-ink-soft">{caption}</span>}
    </div>
  );
}
