/** One index line: name … value, page. The dots are the book's own device. */
export function DottedLeader({
  left, right, meta, onClick, muted,
}: {
  left: string;
  right?: string;
  meta?: string;
  onClick?: () => void;
  muted?: boolean;
}) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      onClick={onClick}
      className={`flex w-full items-baseline gap-2 py-1.5 text-left font-book text-lg ${
        onClick ? 'hover:bg-brand/5 focus-visible:outline-2 focus-visible:outline-brand' : ''
      }`}
    >
      <span className={muted ? 'text-ink-soft' : 'text-ink'}>{left}</span>
      <span className="mb-1 flex-1 border-b border-dotted border-leader" aria-hidden="true" />
      {right && <span className="font-semibold tabular-nums">{right}</span>}
      {meta && <span className="w-14 text-right text-sm text-ink-soft tabular-nums">{meta}</span>}
    </Wrapper>
  );
}
