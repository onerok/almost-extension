import { ERROR_REPORT_KINDS, ERROR_REPORT_PAGES, type ErrorReport } from "@almost/shared/models/error-report.ts";
import { TRADE2_REQUEST_KINDS } from "@almost/shared/models/trade2-bridge-messages.ts";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_REPORT_MESSAGE } from "../../models/error-report-messages.ts";


// Runs the real background, with only the browser and the network replaced, so a merge from
// upstream that turns the reports back on fails here. It lives in this folder because WXT
// would build a spec beside background.ts into the extension.

type Listener = (message: unknown, sender: { id: string }, sendResponse: (answer: unknown) => void) => boolean;

const OUR_ID = "our-extension";

const held = vi.hoisted(() => ({ listeners: [] as unknown[], registrationFails: false }));

vi.mock("wxt/browser", () => ({
  browser: {
    runtime: {
      id: "our-extension",
      getManifest: () => ({ version: "1.0.0", host_permissions: [] }),
      getURL: (path: string) => `chrome-extension://our-extension${path}`,
      onMessage: { addListener: (listener: unknown) => held.listeners.push(listener) },
    },
    // Granted, so only the fork's own refusal can stop a report.
    permissions: { contains: async () => Promise.resolve(true) },
    scripting: {
      getRegisteredContentScripts: async () => (held.registrationFails ? Promise.reject(new Error("no scripts")) : Promise.resolve([])),
      registerContentScripts: async () => Promise.resolve(),
    },
    action: { onClicked: { addListener: () => null } },
    tabs: { create: async () => Promise.resolve() },
  },
}));

const { default: background } = await import("../../background.ts");

const A_REPORT: ErrorReport = {
  kind: ERROR_REPORT_KINDS.uncaughtError,
  page: ERROR_REPORT_PAGES.guide,
  version: "1.0.0",
  name: "Error",
  message: "it broke",
  frames: [],
};

const LONGER_THAN_THE_REGISTRATION_RETRY_MS = 5000;

const fetcher = vi.fn<typeof fetch>();

const start = (): Listener => {
  void background.main();

  return held.listeners.at(-1) as Listener;
};

const everythingSettles = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(LONGER_THAN_THE_REGISTRATION_RETRY_MS);
};

describe("the background with error reports turned off", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetcher.mockReset();
    fetcher.mockImplementation(async () => Promise.resolve(new Response("{}")));
    vi.stubGlobal("fetch", fetcher);
    held.listeners.length = 0;
    held.registrationFails = false;
  });

  it("posts nothing when a content script hands it a report", async () => {
    start()({ type: ERROR_REPORT_MESSAGE, report: A_REPORT }, { id: OUR_ID }, () => null);
    await everythingSettles();

    expect(fetcher).not.toHaveBeenCalled();
  });

  it("posts nothing when its own work fails", async () => {
    held.registrationFails = true;
    start();
    await everythingSettles();

    expect(fetcher).not.toHaveBeenCalled();
  });

  it("still sends the trade site's requests", async () => {
    const reply = vi.fn<(answer: unknown) => void>();

    expect(start()({ kind: TRADE2_REQUEST_KINDS.static }, { id: OUR_ID }, reply)).toBe(true);
    await everythingSettles();

    expect(fetcher).toHaveBeenCalledExactlyOnceWith("https://pathofexile2.com/api/trade/data/static", expect.anything());
    expect(reply).toHaveBeenCalledOnce();
  });
});
