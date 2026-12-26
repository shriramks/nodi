import type { ReactNode } from "react";

// The description column sizes to the widest description and never wraps; values wrap in the rest.
export function InsightRows({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-[minmax(0,1fr)_max-content] gap-x-3.5">{children}</div>;
}

export function InsightRow({
  description,
  value,
}: {
  description: string;
  value: ReactNode;
}) {
  return (
    <div className="col-span-2 grid grid-cols-subgrid items-baseline border-b border-divider py-3 last:border-b-0">
      <p
        className="tabnum min-w-0 break-words text-[17px] font-bold leading-[1.3] text-foreground"
      >
        {value}
      </p>
      <p className="whitespace-nowrap text-[15px] leading-[1.35] text-text-2">{description}</p>
    </div>
  );
}
