import { createFileRoute, useNavigate, useRouter, Link } from "@tanstack/react-router";
import { useState, useEffect, useRef, useCallback } from "react";
import { useAuthStatus, useShares, useShareStats, useDeleteShare, type Share } from "../api/hooks";
import { Spinner } from "../components/ui/Spinner";
import { Button, IconButton } from "../components/ui/Button";
import { E2EBadge } from "../components/ui/Badge";
import { EditShareModal } from "../components/EditShareModal";
import { QrCodeModal } from "../components/QrCodeModal";
import { useToast } from "../components/ui/Toast";
import { useShell } from "../components/Shell";
import { SHARE_TYPES, isShareType, shareTypeIcon, type ShareType } from "../components/shareTypes";
import { describeExpiry, formatShortDate, formatCount } from "../lib/format";
import { parsePage, pageToCorrect } from "../lib/pagination";
import {
  Plus, Copy, ExternalLink, Trash2, Search, Pencil, QrCode, MoreHorizontal, X, Inbox,
} from "lucide-react";

interface DashboardSearch {
  type?: ShareType;
  q?: string;
  page?: number;
}

const PER_PAGE = 25;

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): DashboardSearch => ({
    type: isShareType(search.type) ? search.type : undefined,
    q: typeof search.q === "string" && search.q ? search.q : undefined,
    page: parsePage(search.page, PER_PAGE),
  }),
  component: Dashboard,
});

function Dashboard() {
  const { data: auth } = useAuthStatus();
  const navigate = useNavigate();

  useEffect(() => {
    if (auth?.needsSetup) navigate({ to: "/setup" });
    else if (auth && !auth.authenticated) navigate({ to: "/login" });
  }, [auth, navigate]);

  if (!auth?.authenticated || auth.needsSetup) return null;
  return <DashboardContent />;
}

function DashboardContent() {
  const { type: typeFilter, q: search, page = 1 } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { openNewShare } = useShell();
  const [editingShareId, setEditingShareId] = useState<string | null>(null);
  const [qrShare, setQrShare] = useState<{ slug: string; title: string } | null>(null);
  const router = useRouter();
  // The search state, as a whole. The URL's q is the truth: it is what the
  // list shows, and what Back, Forward and links restore. A draft is what the
  // user is typing on this page, not yet written to the URL (250 ms after the
  // last key). A draft lives only until the next navigation: any navigation
  // that is not our own write (a sidebar link, the logo, a type chip, Back,
  // Forward, even a link to the URL we are already on) drops it and cancels
  // its pending write, so typing never undoes a click. Our own navigations
  // (writing q, correcting the page) keep what was typed since.
  const [draft, setDraft] = useState<string | null>(null);
  const searchInput = draft ?? search ?? "";
  const ownNavigation = useRef<{ wroteQ: string | undefined } | "keep-draft" | null>(null);
  useEffect(() => router.subscribe("onBeforeNavigate", () => {
    const own = ownNavigation.current;
    ownNavigation.current = null;
    if (own === "keep-draft") return;
    if (own === null) { setDraft(null); return; }
    // Our write: the input now shows the URL, unless typing went on since.
    setDraft((d) => (d !== null && (d.trim() || undefined) === own.wroteQ ? null : d));
  }), [router]);
  const navigateOwn = useCallback((update: (prev: DashboardSearch) => DashboardSearch, own: { wroteQ: string | undefined } | "keep-draft") => {
    ownNavigation.current = own;
    // If the router never announced it (nothing to do), forget it, so the
    // next navigation by someone else is not taken for ours.
    void navigate({ search: update, replace: true }).finally(() => {
      if (ownNavigation.current === own) ownNavigation.current = null;
    });
  }, [navigate]);
  // On a phone the search field is shown while the user has it open, and
  // always while the URL holds a query, so a list filtered by Back, Forward
  // or a saved link never hides its query. Editing the field opens it for
  // good (until Close), so clearing a restored query does not unmount the
  // field, and the keyboard, under the user's fingers.
  const [phoneSearchOpen, setPhoneSearchOpen] = useState(false);
  const editPhoneSearch = (v: string) => { setPhoneSearchOpen(true); setDraft(v); };
  const phoneSearchShown = phoneSearchOpen || !!search;
  const searchRef = useRef<HTMLInputElement>(null);
  const phoneSearchRef = useRef<HTMLInputElement>(null);
  const { data: stats } = useShareStats();
  const { data: shares, isLoading } = useShares({ type: typeFilter, page, perPage: PER_PAGE, search });
  const deleteShare = useDeleteShare();
  const { toast } = useToast();

  // Typing filters after a short pause; the query lives in the URL. Only a
  // user edit (a draft) is written back.
  useEffect(() => {
    if (draft === null) return;
    const next = draft.trim() || undefined;
    if (next === search) return;
    const t = setTimeout(() => {
      navigateOwn((prev) => ({ ...prev, q: next, page: undefined }), { wroteQ: next });
    }, 250);
    return () => clearTimeout(t);
  }, [draft, search, navigateOwn]);

  // The response decides the page: one the worker could not serve (it fell
  // back to page 1), or one past the end (a saved page-2 link after shares
  // were deleted, or deleting the last row on the last page), moves the URL
  // to the page that has the rows, instead of labelling them wrongly or
  // showing "No shares yet" with no way back.
  const total = shares?.meta.total ?? 0;
  const redirectPage = shares
    ? pageToCorrect(page, { rows: shares.data.length, total, page: shares.meta.page }, PER_PAGE)
    : null;
  const pastEnd = redirectPage !== null;
  useEffect(() => {
    if (redirectPage !== null) navigateOwn((prev) => ({ ...prev, page: redirectPage > 1 ? redirectPage : undefined }), "keep-draft");
  }, [redirectPage, navigateOwn]);

  // "/" focuses search, as the hint in the box says.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (target.closest("input, textarea, select, [contenteditable=true], .cm-editor")) return;
      if (document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      // The desktop box when it is showing, else the phone one.
      if (searchRef.current?.offsetParent) {
        searchRef.current.focus();
      } else {
        setPhoneSearchOpen(true);
        requestAnimationFrame(() => phoneSearchRef.current?.focus());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const copyUrl = (share: Share) => {
    navigator.clipboard.writeText(`${window.location.origin}/s/${share.slug}`);
    toast("success", share.encrypted ? "Link copied, without the key" : "Link copied");
  };
  const remove = (share: Share) => {
    if (confirm(`Delete “${share.title || share.slug}”? This cannot be undone.`)) {
      deleteShare.mutate(share.id, {
        onSuccess: () => toast("success", "Share deleted"),
        onError: (e) => toast("error", e.message),
      });
    }
  };
  const actions = {
    edit: (s: Share) => setEditingShareId(s.id),
    copy: copyUrl,
    qr: (s: Share) => setQrShare({ slug: s.slug, title: s.title || s.slug }),
    remove,
  };

  const typeMeta = SHARE_TYPES.find((t) => t.type === typeFilter);
  const heading = typeMeta ? typeMeta.plural : "All shares";
  const count = typeFilter ? stats?.byType[typeFilter] ?? 0 : stats?.total ?? 0;
  const setPage = (p: number) => navigate({ search: (prev) => ({ ...prev, page: p > 1 ? p : undefined }) });
  const first = total === 0 ? 0 : (page - 1) * PER_PAGE + 1;
  const last = total === 0 ? 0 : first + (shares?.data.length ?? 0) - 1;

  return (
    <div>
      {/* Desktop heading */}
      <div className="hidden lg:flex items-start justify-between gap-6 mb-5">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] leading-tight">{heading}</h1>
          <p className="text-sm text-muted mt-1">
            {stats ? (
              <>
                {formatCount(count)} {count === 1 ? "share" : "shares"}
                {!typeFilter && <> · {formatCount(stats.totalHits)} views</>}
                {" · drop a file anywhere to share it"}
              </>
            ) : " "}
          </p>
        </div>
        <SearchBox inputRef={searchRef} value={searchInput} onChange={setDraft} className="w-[340px] mt-1" />
      </div>

      {/* Phone heading: counts, search toggle, type chips */}
      <div className="lg:hidden">
        <div className="flex items-center justify-between gap-3 min-h-9">
          <p className="text-sm text-muted">
            {stats ? <>{formatCount(stats.total)} shares · {formatCount(stats.totalHits)} views</> : " "}
          </p>
          <button
            type="button"
            onClick={() => {
              if (phoneSearchShown) {
                // Closing clears the search at once: the field cannot close
                // while the URL still holds a query.
                setPhoneSearchOpen(false);
                setDraft(null);
                if (search) navigateOwn((prev) => ({ ...prev, q: undefined, page: undefined }), { wroteQ: undefined });
              } else {
                setPhoneSearchOpen(true);
                requestAnimationFrame(() => phoneSearchRef.current?.focus());
              }
            }}
            aria-label={phoneSearchShown ? "Close search" : "Search"}
            className="w-9 h-9 -mr-1.5 inline-flex items-center justify-center rounded-lg text-muted hover:text-fg cursor-pointer"
          >
            {phoneSearchShown ? <X size={19} /> : <Search size={19} />}
          </button>
        </div>
        {phoneSearchShown && <SearchBox inputRef={phoneSearchRef} value={searchInput} onChange={editPhoneSearch} className="mt-2" />}
        <div className="scroll-fade-x -mx-4 px-4 mt-3 mb-2 flex gap-2 overflow-x-auto pb-1" aria-label="Filter by type">
          <TypeChip label="All" count={stats?.total} active={!typeFilter} type={undefined} />
          {SHARE_TYPES.map((t) => (
            <TypeChip key={t.type} label={t.plural} count={stats?.byType[t.type] ?? 0} active={typeFilter === t.type} type={t.type} />
          ))}
          <span className="w-6 shrink-0" aria-hidden="true" />
        </div>
      </div>

      {isLoading || pastEnd ? (
        <div className="flex justify-center py-16"><Spinner /></div>
      ) : shares?.data && shares.data.length > 0 ? (
        <>
          {/* Desktop and tablet: dense table */}
          <div className="hidden md:block bg-surface border border-line rounded-xl overflow-hidden" role="table" aria-label="Shares">
            <div role="row" className={`${ROW_GRID} px-4 py-2.5 text-xs font-medium text-muted`}>
              <span role="columnheader" aria-label="Type" />
              <span role="columnheader">Share</span>
              <span role="columnheader" className="hidden xl:block">Notes</span>
              <span role="columnheader">Views</span>
              <span role="columnheader">Expires</span>
              <span role="columnheader" className="hidden xl:block">Created</span>
              <span role="columnheader" className="sr-only">Actions</span>
            </div>
            {shares.data.map((share) => <ShareRow key={share.id} share={share} actions={actions} />)}
          </div>

          {/* Phone: one card per share */}
          <ul className="md:hidden -mx-4 border-t border-line">
            {shares.data.map((share) => <ShareCard key={share.id} share={share} actions={actions} />)}
          </ul>

          <div className="flex items-center justify-between gap-3 mt-4">
            <span className="text-[13px] text-muted">Showing {first}–{last} of {formatCount(total)}</span>
            {total > PER_PAGE && (
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button variant="secondary" size="sm" disabled={page * PER_PAGE >= total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="text-center py-20 px-6 border border-dashed border-line rounded-xl mt-2">
          <Inbox size={36} className="mx-auto mb-4 text-muted" strokeWidth={1.5} />
          <p className="text-base font-medium">{search || typeFilter ? "Nothing matches" : "No shares yet"}</p>
          <p className="text-sm text-muted mt-1 mb-6">
            {search || typeFilter ? "Try another search, or clear the filter." : "Create one, or drop a file anywhere on this page."}
          </p>
          {search || typeFilter ? (
            <Link to="/" search={{}} className="text-sm text-accent hover:underline">Show all shares</Link>
          ) : (
            <Button onClick={() => openNewShare()}><Plus size={16} /> New share</Button>
          )}
        </div>
      )}

      {/* Phone: floating New share */}
      <button
        type="button"
        onClick={() => openNewShare()}
        className="lg:hidden fixed right-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 h-14 px-6 rounded-2xl bg-accent text-accent-ink font-semibold text-[15px] inline-flex items-center gap-2 shadow-[0_12px_32px_rgba(0,0,0,0.35)] cursor-pointer"
      >
        <Plus size={19} strokeWidth={2.2} /> New share
      </button>

      <EditShareModal open={!!editingShareId} onClose={() => setEditingShareId(null)} shareId={editingShareId} />
      <QrCodeModal
        open={!!qrShare}
        onClose={() => setQrShare(null)}
        url={qrShare ? `${window.location.origin}/s/${qrShare.slug}` : ""}
        title={qrShare?.title}
      />
    </div>
  );
}

const ROW_GRID =
  "grid items-center gap-4 grid-cols-[36px_minmax(0,1fr)_92px_112px_176px] xl:grid-cols-[36px_minmax(0,2.2fr)_minmax(0,1.4fr)_104px_118px_84px_176px]";

type Actions = {
  edit: (s: Share) => void;
  copy: (s: Share) => void;
  qr: (s: Share) => void;
  remove: (s: Share) => void;
};

function SearchBox({ value, onChange, className = "", inputRef }: { value: string; onChange: (v: string) => void; className?: string; inputRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <label className={`relative flex items-center ${className}`}>
      <span className="sr-only">Search title or slug</span>
      <Search size={15} className="absolute left-3.5 text-muted pointer-events-none" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") { onChange(""); (e.target as HTMLInputElement).blur(); } }}
        placeholder="Search title or slug"
        className="w-full h-10 pl-10 pr-10 bg-surface border border-line rounded-[10px] text-sm text-fg placeholder:text-muted outline-none focus:border-accent [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="hidden lg:inline-flex absolute right-3 items-center justify-center min-w-5 h-5 px-1 rounded-[5px] bg-surface-2 border border-line text-[11px] font-mono text-muted" aria-hidden="true">/</kbd>
    </label>
  );
}

function TypeChip({ label, count, active, type }: { label: string; count?: number; active: boolean; type?: ShareType }) {
  return (
    <Link
      to="/"
      search={type ? { type } : {}}
      aria-current={active ? "true" : undefined}
      className={`shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full border text-sm transition-colors ${
        active ? "border-accent bg-surface-2 text-fg" : "border-line text-fg/90 hover:bg-surface-2"
      }`}
    >
      {label}
      {count !== undefined && <span className="text-xs text-muted tabular-nums">{formatCount(count)}</span>}
    </Link>
  );
}

function TypeTile({ type, size = 30 }: { type: string; size?: number }) {
  const meta = { icon: shareTypeIcon(type) };
  return (
    <span
      className="inline-flex items-center justify-center rounded-lg bg-surface-2 text-muted shrink-0"
      style={{ width: size, height: size }}
      title={SHARE_TYPES.find((t) => t.type === type)?.label}
    >
      <meta.icon size={size > 32 ? 18 : 16} strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

function Views({ share, compact = false }: { share: Share; compact?: boolean }) {
  if (!share.max_hits) return <span className="font-mono text-[13px] tabular-nums">{formatCount(share.hits)}</span>;
  const reached = share.hits >= share.max_hits;
  const pct = Math.min(100, (share.hits / share.max_hits) * 100);
  return (
    <div className={reached ? "text-danger" : undefined}>
      <span className="font-mono text-[13px] tabular-nums whitespace-nowrap">{share.hits} / {share.max_hits}</span>
      {!compact && (
        <>
          <div className="mt-1.5 h-[3px] w-[72px] rounded-full bg-surface-2 overflow-hidden" aria-hidden="true">
            <div className={`h-full rounded-full ${reached ? "bg-danger" : "bg-accent"}`} style={{ width: `${pct}%` }} />
          </div>
          {reached && <div className="text-[11px] mt-1">Limit reached</div>}
        </>
      )}
    </div>
  );
}

function Expiry({ expiresAt }: { expiresAt: string | null }) {
  const e = describeExpiry(expiresAt);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap ${e.expired ? "text-danger" : e.soon ? "text-fg" : "text-muted"}`}>
      {e.soon && <span className="w-1.5 h-1.5 rounded-full bg-enc" aria-hidden="true" />}
      {e.label}
    </span>
  );
}

function ShareRow({ share, actions }: { share: Share; actions: Actions }) {
  return (
    <div role="row" className={`${ROW_GRID} px-4 py-3 border-t border-line hover:bg-surface-2/50 transition-colors`}>
      <span role="cell"><TypeTile type={share.type} /></span>
      <div role="cell" className="min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium truncate">{share.title || share.slug}</span>
          {!!share.encrypted && <E2EBadge />}
        </div>
        <div className="font-mono text-xs text-muted truncate mt-0.5">/s/{share.slug}</div>
      </div>
      <div role="cell" className="hidden xl:block text-[13px] text-muted truncate">{share.comment || "—"}</div>
      <div role="cell"><Views share={share} /></div>
      <div role="cell"><Expiry expiresAt={share.expires_at} /></div>
      <div role="cell" className="hidden xl:block text-[13px] text-muted whitespace-nowrap">{formatShortDate(share.created_at)}</div>
      <div role="cell" className="flex justify-end gap-0.5">
        <IconButton label="Edit" onClick={() => actions.edit(share)}><Pencil size={15} /></IconButton>
        <IconButton label="Copy link" onClick={() => actions.copy(share)}><Copy size={15} /></IconButton>
        <IconButton label="QR code" onClick={() => actions.qr(share)}><QrCode size={15} /></IconButton>
        <a
          href={`/s/${share.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Open"
          aria-label="Open"
          className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-muted hover:text-fg hover:bg-surface-2"
        >
          <ExternalLink size={15} />
        </a>
        <IconButton label="Delete" tone="danger" onClick={() => actions.remove(share)}><Trash2 size={15} /></IconButton>
      </div>
    </div>
  );
}

function ShareCard({ share, actions }: { share: Share; actions: Actions }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menu]);

  const run = (fn: (s: Share) => void) => () => { setMenu(false); fn(share); };

  return (
    <li ref={ref} className="relative flex gap-3.5 px-4 py-4 border-b border-line">
      <TypeTile type={share.type} size={36} />
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-3">
          <a href={`/s/${share.slug}`} target="_blank" rel="noopener noreferrer" className="flex-1 min-w-0 text-[15px] font-semibold truncate">
            {share.title || share.slug}
          </a>
          <Views share={share} compact />
        </div>
        <div className="font-mono text-xs text-muted truncate mt-0.5">/s/{share.slug}</div>
        <div className="flex items-center gap-2.5 mt-2">
          {!!share.encrypted && <E2EBadge />}
          <Expiry expiresAt={share.expires_at} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => setMenu((m) => !m)}
        aria-label={`Actions for ${share.title || share.slug}`}
        aria-haspopup="menu"
        aria-expanded={menu}
        className="self-center -mr-1.5 w-9 h-9 inline-flex items-center justify-center rounded-lg text-muted hover:text-fg cursor-pointer"
      >
        <MoreHorizontal size={18} />
      </button>
      {menu && (
        <div role="menu" className="absolute right-4 top-14 z-20 w-48 bg-surface border border-line rounded-xl shadow-[0_16px_48px_rgba(0,0,0,0.35)] p-1.5">
          <MenuItem onClick={run(actions.edit)} icon={Pencil}>Edit</MenuItem>
          <MenuItem onClick={run(actions.copy)} icon={Copy}>Copy link</MenuItem>
          <MenuItem onClick={run(actions.qr)} icon={QrCode}>QR code</MenuItem>
          <a role="menuitem" href={`/s/${share.slug}`} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(false)} className="flex items-center gap-2.5 px-2.5 h-10 rounded-lg text-sm hover:bg-surface-2">
            <ExternalLink size={15} className="text-muted" /> Open
          </a>
          <MenuItem onClick={run(actions.remove)} icon={Trash2} danger>Delete</MenuItem>
        </div>
      )}
    </li>
  );
}

function MenuItem({ onClick, icon: Icon, children, danger }: { onClick: () => void; icon: typeof Pencil; children: React.ReactNode; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} className={`w-full flex items-center gap-2.5 px-2.5 h-10 rounded-lg text-sm hover:bg-surface-2 cursor-pointer ${danger ? "text-danger" : ""}`}>
      <Icon size={15} className={danger ? "" : "text-muted"} /> {children}
    </button>
  );
}
