import { createRootRouteWithContext, Outlet, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { useAuthStatus, useLogout, useShareStats } from "../api/hooks";
import { ToastProvider } from "../components/ui/Toast";
import { FullPageSpinner } from "../components/ui/Spinner";
import { ThemeToggle } from "../components/ThemeToggle";
import { AppMark } from "../components/AppMark";
import { ShellContext } from "../components/Shell";
import { NewShareWizard } from "../components/NewShareWizard";
import { SHARE_TYPES, isShareType, type ShareType } from "../components/shareTypes";
import { formatCount } from "../lib/format";
import { LogOut, Plus, Share2, Shield, KeyRound, CloudUpload, type LucideIcon } from "lucide-react";
import { useState, useRef, useEffect, useCallback, type ReactNode } from "react";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
});

function RootLayout() {
  return (
    <ToastProvider>
      <AuthGate />
    </ToastProvider>
  );
}

function AuthGate() {
  const { data: auth, isLoading } = useAuthStatus();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (auth?.appName) document.title = auth.appName;
  }, [auth?.appName]);

  // A shared page looks the same to its owner as to anyone else: no shell.
  if (pathname.startsWith("/s/")) return <Outlet />;

  if (isLoading) return <FullPageSpinner />;

  if (auth?.needsSetup || !auth?.authenticated) {
    return <Outlet />;
  }

  return <AppShell username={auth.user?.username || ""} appName={auth.appName || "Share"} />;
}

function AppShell({ username, appName }: { username: string; appName: string }) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [droppedFile, setDroppedFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);

  const openNewShare = useCallback((file?: File | null) => {
    setDroppedFile(file ?? null);
    setWizardOpen(true);
  }, []);

  // Drop a file anywhere in the app to share it.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragOver(true);
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragOver(false);
    };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      // A drop inside an open dialog is that dialog's own (its drop zones).
      if (wizardOpen) return;
      const file = e.dataTransfer?.files[0];
      if (file) openNewShare(file);
    };
    document.addEventListener("dragenter", onEnter);
    document.addEventListener("dragleave", onLeave);
    document.addEventListener("dragover", onOver);
    document.addEventListener("drop", onDrop);
    return () => {
      document.removeEventListener("dragenter", onEnter);
      document.removeEventListener("dragleave", onLeave);
      document.removeEventListener("dragover", onOver);
      document.removeEventListener("drop", onDrop);
    };
  }, [openNewShare, wizardOpen]);

  return (
    <ShellContext.Provider value={{ openNewShare }}>
      <div className="min-h-screen lg:flex">
        <Sidebar username={username} appName={appName} onNewShare={() => openNewShare()} />
        <MobileHeader username={username} />
        <main className="flex-1 min-w-0">
          <div className="px-4 pb-28 lg:px-9 lg:py-7 lg:pb-10 max-w-[1240px]">
            <Outlet />
          </div>
        </main>
      </div>

      {dragOver && !wizardOpen && (
        <div className="fixed inset-0 z-50 bg-overlay backdrop-blur-[2px] flex items-center justify-center pointer-events-none p-6">
          <div className="bg-surface border-2 border-dashed border-accent rounded-[18px] px-12 py-10 text-center shadow-2xl">
            <CloudUpload size={40} className="mx-auto mb-3 text-accent" />
            <div className="text-lg font-semibold">Drop to share</div>
            <div className="text-sm text-muted mt-1">The file opens in a new share</div>
          </div>
        </div>
      )}

      <NewShareWizard
        open={wizardOpen}
        onClose={() => { setWizardOpen(false); setDroppedFile(null); }}
        initialFile={droppedFile}
      />
    </ShellContext.Provider>
  );
}

function useActiveType(): { onDashboard: boolean; type: string | undefined } {
  return useRouterState({
    select: (s) => {
      const search = s.location.search as { type?: unknown };
      return {
        onDashboard: s.location.pathname === "/",
        type: isShareType(search.type) ? search.type : undefined,
      };
    },
  });
}

function Sidebar({ username, appName, onNewShare }: { username: string; appName: string; onNewShare: () => void }) {
  const { data: stats } = useShareStats();
  const { onDashboard, type: activeType } = useActiveType();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <aside className="hidden lg:flex sticky top-0 h-screen w-[248px] shrink-0 flex-col gap-5 bg-surface border-r border-line px-3.5 py-5">
      <Link to="/" search={{}} className="flex items-center gap-2.5 px-1.5 font-semibold text-[15px] tracking-[-0.01em]">
        <AppMark />
        <span className="truncate">{appName}</span>
      </Link>

      <button
        type="button"
        onClick={onNewShare}
        className="h-10 rounded-[10px] bg-accent text-accent-ink font-semibold text-sm inline-flex items-center justify-center gap-2 hover:brightness-105 cursor-pointer"
      >
        <Plus size={16} strokeWidth={2.2} /> New share
      </button>

      <nav aria-label="Shares" className="flex flex-col gap-0.5">
        <NavItem to="/" type={undefined} icon={Share2} label="All shares" count={stats?.total} active={onDashboard && !activeType} />
        {SHARE_TYPES.map((t) => (
          <NavItem
            key={t.type}
            to="/"
            type={t.type}
            icon={t.icon}
            label={t.plural}
            count={stats ? stats.byType[t.type] || 0 : undefined}
            active={onDashboard && activeType === t.type}
          />
        ))}
      </nav>

      <nav aria-label="Account" className="flex flex-col gap-0.5">
        <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Account</div>
        <NavItem to="/settings/passkeys" icon={Shield} label="Passkeys" active={pathname === "/settings/passkeys"} />
        <NavItem to="/settings/api-keys" icon={KeyRound} label="API keys" active={pathname === "/settings/api-keys"} />
      </nav>

      <div className="mt-auto pt-4 border-t border-line flex items-center gap-2 px-0.5">
        <UserButton username={username} />
        <ThemeToggle />
      </div>
    </aside>
  );
}

function NavItem({ to, type, icon: Icon, label, count, active }: {
  to: "/" | "/settings/passkeys" | "/settings/api-keys";
  type?: ShareType;
  icon: LucideIcon;
  label: string;
  count?: number;
  active: boolean;
}) {
  const className = `flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-sm transition-colors ${
    active ? "bg-surface-2 text-fg font-medium" : "text-muted hover:text-fg hover:bg-surface-2/60"
  }`;
  const inner = (
    <>
      <Icon size={16} strokeWidth={1.75} className="shrink-0" />
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-xs tabular-nums text-muted">{formatCount(count)}</span>}
    </>
  );
  if (to === "/") {
    return (
      <Link to="/" search={type ? { type } : {}} className={className} aria-current={active ? "page" : undefined}>
        {inner}
      </Link>
    );
  }
  return <Link to={to} className={className} aria-current={active ? "page" : undefined}>{inner}</Link>;
}

function Avatar({ name }: { name: string }) {
  return (
    <span className="w-7 h-7 rounded-full bg-surface-2 border border-line inline-flex items-center justify-center text-xs font-semibold shrink-0 uppercase" aria-hidden="true">
      {name.slice(0, 1) || "?"}
    </span>
  );
}

function useSignOut() {
  const logout = useLogout();
  const navigate = useNavigate();
  return () => logout.mutate(undefined, { onSuccess: () => navigate({ to: "/login" }) });
}

/** The sidebar's user row: a menu that opens upwards with Sign out. */
function UserButton({ username }: { username: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const signOut = useSignOut();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative flex-1 min-w-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Signed in as ${username}`}
        className="w-full flex items-center gap-2 h-9 px-1 rounded-lg hover:bg-surface-2 cursor-pointer text-left"
      >
        <Avatar name={username} />
        <span className="flex-1 min-w-0 truncate text-sm">{username}</span>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 bottom-full mb-2 w-52 bg-surface border border-line rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.35)] p-1.5 z-50">
          <div className="px-2.5 py-2 text-xs text-muted truncate">Signed in as {username}</div>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); signOut(); }}
            className="w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-sm hover:text-danger hover:bg-surface-2 cursor-pointer"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

const PAGE_TITLES: Record<string, string> = {
  "/": "Shares",
  "/settings/passkeys": "Passkeys",
  "/settings/api-keys": "API keys",
};

/** Phone and tablet: a compact bar with the page title and an account menu. */
function MobileHeader({ username }: { username: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <header className="lg:hidden sticky top-0 z-30 bg-bg/90 backdrop-blur flex items-center gap-3 px-4 h-[60px]">
      <Link to="/" search={{}} aria-label="All shares">
        <AppMark size={28} />
      </Link>
      <h1 className="flex-1 text-[17px] font-semibold tracking-[-0.01em] truncate">{PAGE_TITLES[pathname] ?? "Shares"}</h1>
      <AccountMenu username={username} />
    </header>
  );
}

function AccountMenu({ username }: { username: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const signOut = useSignOut();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account"
        className="w-9 h-9 rounded-full bg-surface-2 border border-line inline-flex items-center justify-center text-sm font-semibold uppercase cursor-pointer"
      >
        {username.slice(0, 1) || "?"}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 mt-2 w-60 bg-surface border border-line rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.35)] p-1.5 z-50">
          <div className="px-2.5 py-2 text-sm font-medium truncate">{username}</div>
          <MenuLink to="/" onClick={() => setOpen(false)} icon={Share2}>All shares</MenuLink>
          <MenuLink to="/settings/passkeys" onClick={() => setOpen(false)} icon={Shield}>Passkeys</MenuLink>
          <MenuLink to="/settings/api-keys" onClick={() => setOpen(false)} icon={KeyRound}>API keys</MenuLink>
          <div className="flex items-center justify-between px-2.5 py-2 my-1 border-y border-line">
            <span className="text-sm text-muted">Theme</span>
            <ThemeToggle />
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); signOut(); }}
            className="w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-sm text-muted hover:text-danger hover:bg-surface-2 cursor-pointer"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function MenuLink({ to, onClick, icon: Icon, children }: { to: "/" | "/settings/passkeys" | "/settings/api-keys"; onClick: () => void; icon: LucideIcon; children: ReactNode }) {
  return (
    <Link
      to={to}
      search={to === "/" ? {} : undefined}
      role="menuitem"
      onClick={onClick}
      className="flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-sm text-fg hover:bg-surface-2"
    >
      <Icon size={15} className="text-muted" /> {children}
    </Link>
  );
}
