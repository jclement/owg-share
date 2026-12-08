// @vitest-environment jsdom
/**
 * The dashboard's search and paging state, driven through a real router
 * (memory history) with the API hooks mocked: the URL is the truth, a draft
 * never outlives a navigation, and the page follows the response.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  createRootRoute, createRouter, createMemoryHistory, Outlet, RouterProvider,
} from "@tanstack/react-router";

const sharesCalls: { page?: number; search?: string; type?: string }[] = [];
const TOTAL = 60;

vi.mock("../api/hooks", () => ({
  useAuthStatus: () => ({ data: { authenticated: true, needsSetup: false } }),
  useShareStats: () => ({ data: { total: TOTAL, totalHits: 0, byType: {} } }),
  useDeleteShare: () => ({ mutate: vi.fn() }),
  // Like the worker: rows for the page asked for, page 1 for one whose
  // offset it cannot use; a search for "deploy" matches 3 shares.
  useShares: (params: { page?: number; perPage?: number; search?: string; type?: string }) => {
    sharesCalls.push(params);
    const perPage = params.perPage ?? 20;
    let page = params.page ?? 1;
    if (!Number.isSafeInteger((page - 1) * perPage)) page = 1;
    const total = params.search ? 3 : TOTAL;
    const start = (page - 1) * perPage;
    const count = Math.max(0, Math.min(perPage, total - start));
    const data = Array.from({ length: count }, (_, i) => ({
      id: `id${start + i}`, slug: `slug${start + i}`, type: "link", title: `Share ${start + i}`,
      hits: 0, max_hits: null, expires_at: null, created_at: "2026-01-01T00:00:00Z", encrypted: 0, comment: null,
    }));
    return { data: { data, meta: { total, page, per_page: perPage } }, isLoading: false };
  },
}));
vi.mock("../components/Shell", () => ({ useShell: () => ({ openNewShare: vi.fn() }) }));
vi.mock("../components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("../components/EditShareModal", () => ({ EditShareModal: () => null }));
vi.mock("../components/QrCodeModal", () => ({ QrCodeModal: () => null }));

const { Route: IndexRoute } = await import("./index");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// The router restores scroll; jsdom has no layout to scroll.
window.scrollTo = () => {};

let container: HTMLDivElement;
let root: Root;

async function mount(entries: string[], index = entries.length - 1) {
  const rootRoute = createRootRoute({ component: Outlet });
  const indexRoute = IndexRoute.update({ id: "/", path: "/", getParentRoute: () => rootRoute } as never);
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history: createMemoryHistory({ initialEntries: entries, initialIndex: index }),
  });
  await router.load();
  await act(async () => { root.render(<RouterProvider router={router} />); });
  await settle();
  return router;
}

async function settle(ms = 0) {
  await act(async () => { await new Promise((r) => setTimeout(r, ms)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
}

const searchBoxes = () => [...container.querySelectorAll<HTMLInputElement>('input[type="search"]')];
const desktopBox = () => searchBoxes()[0];
const phoneToggle = () => container.querySelector<HTMLButtonElement>('button[aria-label="Search"], button[aria-label="Close search"]')!;
const footer = () => [...container.querySelectorAll("span")].find((s) => s.textContent?.startsWith("Showing"))?.textContent;
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(el: HTMLElement) {
  await act(async () => { el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })); });
  await settle();
}

function chip(label: string) {
  return [...container.querySelectorAll<HTMLAnchorElement>('[aria-label="Filter by type"] a')]
    .find((a) => a.textContent?.startsWith(label))!;
}

beforeEach(() => {
  sharesCalls.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  container.remove();
});

describe("dashboard search", () => {
  it("writes typing to the URL after a pause", async () => {
    const router = await mount(["/"]);
    await type(desktopBox(), "deploy");
    expect(router.state.location.search).toEqual({});
    await settle(300);
    expect(router.state.location.search).toMatchObject({ q: "deploy" });
    expect(desktopBox().value).toBe("deploy");
  });

  it("drops a pending search when a link to the same URL is clicked before it is written", async () => {
    const router = await mount(["/"]);
    await type(desktopBox(), "deploy");
    // "All" points at "/", the URL we are already on.
    await click(chip("All"));
    expect(desktopBox().value).toBe("");
    await settle(400);
    expect(router.state.location.search).toEqual({});
    expect(desktopBox().value).toBe("");
    expect(sharesCalls.at(-1)?.search).toBeUndefined();
  });

  it("drops a pending search when Back is pressed before it is written", async () => {
    const router = await mount(["/?type=link", "/"]);
    await type(desktopBox(), "deploy");
    await act(async () => { router.history.back(); });
    await settle(400);
    expect(router.state.location.search).toMatchObject({ type: "link" });
    expect(router.state.location.search).not.toHaveProperty("q");
    expect(desktopBox().value).toBe("");
  });

  it("keeps what was typed after a write that went out", async () => {
    const router = await mount(["/"]);
    await type(desktopBox(), "dep");
    await settle(300);
    expect(router.state.location.search).toMatchObject({ q: "dep" });
    await type(desktopBox(), "deploy");
    await settle(300);
    expect(router.state.location.search).toMatchObject({ q: "deploy" });
    expect(desktopBox().value).toBe("deploy");
  });

  it("shows the phone search field, with the query, when Back restores one", async () => {
    const router = await mount(["/?q=deploy", "/"]);
    // Unfiltered: only the desktop box; the phone field is closed.
    expect(searchBoxes()).toHaveLength(1);
    await act(async () => { router.history.back(); });
    await settle();
    expect(router.state.location.search).toMatchObject({ q: "deploy" });
    expect(searchBoxes()).toHaveLength(2);
    expect(searchBoxes()[1].value).toBe("deploy");
    expect(phoneToggle().getAttribute("aria-label")).toBe("Close search");
  });

  it("keeps the phone field open, and focused, when a restored query is cleared by editing", async () => {
    for (const entries of [["/?q=deploy"], ["/?q=deploy", "/"]]) {
      const router = await mount(entries);
      if (entries.length > 1) {
        await act(async () => { router.history.back(); });
        await settle();
      }
      const phoneBox = searchBoxes()[1];
      expect(phoneBox.value).toBe("deploy");
      await act(async () => { phoneBox.focus(); });
      await type(phoneBox, "");
      await settle(300); // the debounce removes q from the URL
      expect(router.state.location.search).not.toHaveProperty("q");
      expect(searchBoxes()).toHaveLength(2);
      expect(searchBoxes()[1]).toBe(phoneBox);
      expect(document.activeElement).toBe(phoneBox);
      // Its replacement goes on from there.
      await type(phoneBox, "release");
      await settle(300);
      expect(router.state.location.search).toMatchObject({ q: "release" });
      await act(async () => { root.unmount(); });
      root = createRoot(container);
    }
  });

  it("closing the phone field clears the query from the URL", async () => {
    const router = await mount(["/?q=deploy"]);
    expect(searchBoxes()).toHaveLength(2);
    await click(phoneToggle());
    expect(router.state.location.search).not.toHaveProperty("q");
    expect(searchBoxes()).toHaveLength(1);
  });
});

describe("dashboard paging", () => {
  it("treats ?page=1e20 as page 1: rows, footer and Previous all agree", async () => {
    await mount(["/?page=1e20"]);
    expect(sharesCalls.at(-1)?.page).toBe(1);
    expect(footer()).toBe("Showing 1–25 of 60");
    expect(button("Previous").disabled).toBe(true);
    expect(button("Next").disabled).toBe(false);
  });

  it("moves a page past the end to the last page with rows", async () => {
    const router = await mount(["/?page=9"]);
    expect(router.state.location.search).toMatchObject({ page: 3 });
    expect(footer()).toBe("Showing 51–60 of 60");
  });

  it("pages forward and back", async () => {
    const router = await mount(["/"]);
    await click(button("Next"));
    expect(router.state.location.search).toMatchObject({ page: 2 });
    expect(footer()).toBe("Showing 26–50 of 60");
    await click(button("Previous"));
    expect(router.state.location.search).not.toHaveProperty("page");
  });
});
