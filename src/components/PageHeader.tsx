import type { ReactNode } from "react";

/** A settings page heading: the title shows on desktop (the phone bar has it). */
export function PageHeader({ title, description, action }: { title: string; description: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5 pt-1 lg:pt-0">
      <div>
        <h1 className="hidden lg:block text-[26px] font-semibold tracking-[-0.025em] leading-tight">{title}</h1>
        <p className="text-sm text-muted lg:mt-1 max-w-xl">{description}</p>
      </div>
      {action}
    </div>
  );
}

/** A bordered list in the share-table style. */
export function ListCard({ children }: { children: ReactNode }) {
  return <div className="bg-surface border border-line rounded-xl overflow-hidden divide-y divide-line">{children}</div>;
}
