import type { ReactNode } from "react";
import { AppMark } from "./AppMark";

/** Login and first-run setup: the app mark, a heading and one card. */
export function AuthLayout({ appName, subtitle, children }: { appName: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-bg">
      <div className="w-full max-w-[400px]">
        <div className="flex flex-col items-center text-center mb-7">
          <AppMark size={44} />
          <h1 className="text-2xl font-semibold tracking-[-0.025em] mt-4">{appName}</h1>
          <p className="text-sm text-muted mt-1">{subtitle}</p>
        </div>
        <div className="bg-surface border border-line rounded-[18px] p-6 space-y-5">{children}</div>
      </div>
    </div>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return <div role="alert" className="p-3 rounded-lg bg-danger-bg text-danger text-sm">{children}</div>;
}
