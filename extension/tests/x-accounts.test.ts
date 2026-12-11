// Barrage désactivé pour un compte X : rien ne part vers X, rien n'est masqué
// ni notifié, et le choix ne se perd pas.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, mock, test } from "node:test";
import { BLOCK_DELAY_MS, STATE_COALESCE_MS } from "../src/core/config.ts";
import { formatAgoLong } from "../src/core/intl.ts";
import { getState, isAccountOff, readState, resultKey } from "../src/core/state.ts";
import { write } from "../src/core/write.ts";
import { serveWrites } from "../src/core/writer.ts";
import { syncStatus } from "../src/features/accounts/sync-status.ts";
import { toggle } from "../src/features/accounts/actions.ts";
import { checkBackup, createBackup, mergeBackup } from "../src/features/backup/backup.ts";
import { refreshBadge } from "../src/features/blocking/action-badge.ts";
import { nextAction } from "../src/features/blocking/plan.ts";
import { useAccount } from "../src/features/blocking/store.ts";
import { officialList } from "../src/features/lists/lists.ts";
import { createAnnouncer } from "../src/features/notifications/announce.ts";
import { HIDDEN_ATTR } from "../src/features/x/selectors.ts";
import { xAccountRows } from "../src/features/x-accounts/rows.ts";
import { setAccountEnabled } from "../src/features/x-accounts/store.ts";
import { WRITES } from "../src/features/writes.ts";
import { installChrome, X_TAB } from "./helpers/chrome.ts";
import { FakeElement, fixture, installDom } from "./helpers/dom.ts";
import { BLOCK, installX, LOOKUP, UNBLOCK, type FakeX } from "./helpers/x.ts";

const T0 = Date.UTC(2026, 10, 7);
const realSetTimeout = globalThis.setTimeout;
const manifest = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8"));

let store: Record<string, unknown>;
let x: FakeX;
let tabs = 0;
let shown: { text?: string; title?: string };

const accounts = () => store.accounts as Record<string, { handle?: string; disabled?: boolean; lastSeen?: number }>;

/** Faux chrome vu d'un onglet x.com, ou de la page d'options. */
function install(sender?: typeof X_TAB) {
  installChrome(() => store, {
    ...(sender ? { sender } : {}),
    action: {
      setBadgeTextColor: async () => {},
      setBadgeBackgroundColor: async () => {},
      setBadgeText: async ({ text }: { text: string }) => void (shown.text = text),
      setTitle: async ({ title }: { title: string }) => void (shown.title = title),
    },
    runtime: { getManifest: () => manifest },
    tabs: {
      query: async () => {
        throw new Error("aucun onglet ne devrait être cherché");
      },
    },
  });
  serveWrites(WRITES);
}

beforeEach(() => {
  store = {
    remote: ["a", "b", "c"],
    lists: [officialList(true)],
    onboarded: true,
    account: "1",
    legacy: "1",
    accounts: { "1": { handle: "moi", disabled: true } },
  };
  shown = {};
  install(X_TAB);
  x = installX();
});

afterEach(() => {
  mock.timers.reset();
});

/** Laisse finir ce qui n'attend pas le temps. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => realSetTimeout(resolve, 2));
    mock.timers.tick(0);
  }
}

async function advance(ms: number, stepMs = 1000): Promise<void> {
  for (let done = 0; done < ms; done += stepMs) {
    mock.timers.tick(Math.min(stepMs, ms - done));
    await settle();
  }
}

async function openTab(): Promise<void> {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: T0 });
  const { startRunner } = await import(`../src/features/blocking/runner.ts?off=${++tabs}`);
  startRunner();
  await settle();
}

test("sans compte, ou pour un compte jamais vu, Barrage est actif", () => {
  assert.equal(isAccountOff({ "1": { disabled: true } }, "1"), true);
  assert.equal(isAccountOff({ "1": { disabled: true } }, "2"), false);
  assert.equal(isAccountOff({ "1": { disabled: true } }, null), false);
  assert.equal(isAccountOff({ "1": { disabled: "oui" } }, "1"), false);
  assert.equal(isAccountOff({ "1": null }, "1"), false);
  assert.equal(isAccountOff(undefined, "1"), false);
});

test("déclarer un compte date son utilisation sans le réactiver, même quand son @ est découvert ou change", async () => {
  accounts()["1"] = { disabled: true };
  const before = Date.now();
  await useAccount("1", null);
  assert.equal(accounts()["1"]?.disabled, true);
  assert.ok((accounts()["1"]?.lastSeen ?? 0) >= before);
  await useAccount("1", "moi");
  await useAccount("1", "nouveau_nom");
  assert.deepEqual({ ...accounts()["1"], lastSeen: 0 }, { handle: "nouveau_nom", disabled: true, lastSeen: 0 });
});

test("désactiver puis réactiver un compte ne touche qu'à ce drapeau ; un compte inconnu est ignoré", async () => {
  accounts()["1"] = { handle: "moi", lastSeen: 5 };
  store.seen = ["a"];
  await setAccountEnabled("1", false);
  assert.deepEqual(accounts()["1"], { handle: "moi", lastSeen: 5, disabled: true });
  await setAccountEnabled("1", true);
  assert.deepEqual(accounts()["1"], { handle: "moi", lastSeen: 5 });
  await setAccountEnabled("9", false);
  assert.deepEqual(Object.keys(accounts()), ["1"]);
  assert.deepEqual(store.seen, ["a"]);
});

test("un onglet x.com ne peut ni désactiver ni réactiver un compte", async () => {
  await assert.rejects(write("setAccountEnabled", "1", true), /refusée/);
  assert.equal(accounts()["1"]?.disabled, true);
});

// Sans cet arrêt, rien ne partirait, mais le traitement tournerait à vide.
test("le traitement d'un compte désactivé s'arrête, quoi qu'il ait en file", () => {
  store.seen = ["a"];
  store.audit = ["b"];
  assert.deepEqual(nextAction(readState(store), { now: T0, checked: new Map() }), { kind: "stop" });
});

test("un compte désactivé n'envoie rien à X, quoi qu'il ait en file", async () => {
  store.seen = ["a"];
  store.audit = ["b"];
  store.disabled = ["c"];
  store[resultKey("c")] = { state: "blocked", at: 1 };
  await openTab();
  await advance(10 * 60_000, 10_000);
  assert.deepEqual(x.requests, []);
  assert.deepEqual(store.seen, ["a"]);
  assert.deepEqual(store.audit, ["b"]);
  assert.equal(accounts()["1"]?.disabled, true);
  assert.equal(accounts()["1"]?.lastSeen, T0);
});

test("une erreur de session d'un compte désactivé reste en place au chargement de la page", async () => {
  const error = { code: "session_expired", reason: "auth", staleAt: Number.MAX_SAFE_INTEGER, at: 1, session: "autre" };
  store.error = error;
  store.seen = ["a"];
  await openTab();
  assert.deepEqual(store.error, error);
  assert.deepEqual(x.requests, []);
});

test("réactiver le compte reprend la file sans recharger la page", async () => {
  store.seen = ["a"];
  await openTab();
  store.accounts = { "1": { handle: "moi" } };
  await chrome.storage.local.set({ accounts: { "1": { handle: "moi", lastSeen: 1 } } });
  await advance(STATE_COALESCE_MS + 1000);
  assert.deepEqual(x.posts(BLOCK), ["a"]);
});

test("désactiver le compte entre deux blocages arrête les suivants", async () => {
  accounts()["1"] = { handle: "moi" };
  store.seen = ["a", "b"];
  await openTab();
  assert.deepEqual(x.posts(BLOCK), ["a"]);
  await setAccountEnabled("1", false);
  await advance(BLOCK_DELAY_MS * 4);
  assert.deepEqual(x.posts(BLOCK), ["a"]);
  assert.deepEqual((await getState("1")).seen.includes("b"), true);
});

for (const [path, pending] of [
  [LOOKUP, { seen: ["a"] }],
  [UNBLOCK, { disabled: ["a"], [resultKey("a")]: { state: "blocked", at: 1 } }],
] as const) {
  test(`désactivé juste avant l'envoi, la requête ne part pas : ${path}`, async () => {
    accounts()["1"] = { handle: "moi" };
    Object.assign(store, pending);
    const set = chrome.storage.local.set.bind(chrome.storage.local);
    // La requête vient d'être notée : la désactivation arrive juste après.
    chrome.storage.local.set = (async (values: Record<string, unknown>) => {
      await set(values);
      if ("actions" in values || "lookups" in values) await set({ accounts: { "1": { disabled: true } } });
    }) as typeof chrome.storage.local.set;
    await openTab();
    await advance(BLOCK_DELAY_MS * 2);
    assert.deepEqual(x.requests, []);
  });
}

/** Page x.com dont les passages du fil ont lieu à la suite des lectures. */
async function openFeed() {
  const root = installDom(fixture("tweet"));
  (globalThis as any).location.pathname = "/home";
  const { watchTimeline } = await import(`../src/features/timeline/timeline.ts?off=${++tabs}`);
  watchTimeline();
  const wait = () => new Promise((resolve) => realSetTimeout(resolve, 5));
  await wait();
  const hidden = () => (root.querySelector('[id="listed"]') as FakeElement).hasAttribute(HIDDEN_ATTR);
  return { hidden, wait };
}

test("sur un compte désactivé le fil reste intact, et l'interrupteur agit sur la page ouverte", async () => {
  store.remote = ["liste1", "liste2"];
  const { hidden, wait } = await openFeed();
  assert.equal(hidden(), false);
  assert.deepEqual((await getState("1")).seen, []);

  await setAccountEnabled("1", true);
  await wait();
  assert.equal(hidden(), true);
  assert.deepEqual((await getState("1")).seen, ["liste1"]);

  await setAccountEnabled("1", false);
  await wait();
  assert.equal(hidden(), false);
  // La file reste en l'état.
  assert.deepEqual((await getState("1")).seen, ["liste1"]);
});

test("aucun blocage ni déblocage n'est annoncé sur un compte désactivé", async () => {
  const handles: string[] = [];
  const announce = createAnnouncer((handle) => handles.push(handle));
  const change = { [resultKey("a")]: { newValue: { state: "blocked", at: 2 } } };
  await announce(change);
  assert.deepEqual(handles, []);
  accounts()["1"] = { handle: "moi" };
  await announce(change);
  assert.deepEqual(handles, ["a"]);
});

test("la pastille d'un compte désactivé ne signale que la mise à jour de l'extension", async () => {
  store.seen = ["a"];
  store.retired = ["z"];
  store.added = ["b"];
  store[resultKey("z")] = { state: "blocked", at: 1 };
  await refreshBadge();
  assert.deepEqual(shown, { text: "", title: manifest.action.default_title });
  store.latestVersion = "99.0.0";
  await refreshBadge();
  assert.equal(shown.text, "!");
});

test("la synchronisation n'est pas annoncée pour un compte désactivé", async () => {
  store.audit = ["a"];
  assert.equal(syncStatus(await getState(), false, T0), null);
});

test("une demande faite sur un compte désactivé n'ouvre pas d'onglet x.com", async () => {
  install();
  await toggle("a", false);
  assert.deepEqual(store.disabled, ["a"]);
});

test("la sauvegarde garde la désactivation, et sa restauration ne réactive aucun compte", () => {
  store.accounts = { "1": { handle: "moi", disabled: true, lastSeen: 7 }, "2": { handle: "deux" } };
  const check = checkBackup(createBackup(store, "1.4.2", T0));
  assert.ok(check.ok);
  assert.deepEqual(check.data.accounts, store.accounts);

  const merged = mergeBackup(
    { legacy: "1", accounts: { "1": { handle: "ici", lastSeen: 9 }, "2": { disabled: true }, "3": {} } },
    check.data,
  );
  assert.deepEqual(merged?.accounts, {
    "1": { handle: "ici", lastSeen: 9, disabled: true },
    "2": { handle: "deux", disabled: true },
    "3": {},
  });
});

test("une désactivation ou une date abîmée dans une sauvegarde est ignorée", () => {
  const check = checkBackup({
    app: "barrage",
    format: 1,
    data: { accounts: { "1": { disabled: "oui", lastSeen: -3 } } },
  });
  assert.ok(check.ok);
  assert.deepEqual(check.data.accounts, { "1": {} });
});

const DAY = 24 * 60 * 60_000;

test("la carte liste le compte connecté puis les autres du plus récent au plus ancien", () => {
  const stored = {
    account: "1",
    legacy: "1",
    accounts: {
      "2": { handle: "autre_compte", lastSeen: T0 - 14 * DAY },
      "3": { handle: "compte_pro", disabled: true, lastSeen: T0 - 3 * DAY },
      "4": {},
      "1": { handle: "votre_compte", lastSeen: T0 - 60_000 },
    },
    blockCount: 215,
    "acct:2/blockCount": 1,
    "acct:3/blockCount": 9,
  };
  const rows = xAccountRows(readState(stored), true, T0);
  assert.deepEqual(
    rows.map(({ name, initials, connected, off, meta }) => [name, initials, connected, off, meta]),
    [
      ["@votre_compte", "VC", true, false, "215 comptes bloqués · utilisé maintenant"],
      ["@compte_pro", "CP", false, true, "Barrage désactivé · vu il y a 3 jours"],
      ["@autre_compte", "AC", false, false, "1 compte bloqué · vu il y a 2 semaines"],
      ["Compte X 4", null, false, false, "0 compte bloqué"],
    ],
  );
});

test("sans onglet x.com connecté, aucun compte n'est dit connecté", () => {
  const stored = { account: "2", legacy: "1", accounts: { "1": {}, "2": {} } };
  const rows = xAccountRows(readState(stored), false, T0);
  assert.deepEqual(rows.map((row) => [row.id, row.connected, row.meta]), [
    ["2", false, "0 compte bloqué"],
    ["1", false, "0 compte bloqué"],
  ]);
  assert.deepEqual(xAccountRows(readState({}), false, T0), []);
});

test("une durée s'écrit en toutes lettres, jusqu'aux mois", () => {
  assert.deepEqual(
    [30_000, 5 * 60_000, 2 * 60 * 60_000, DAY, 6 * DAY, 7 * DAY, 29 * DAY, 90 * DAY].map(formatAgoLong),
    [
      "à l'instant",
      "il y a 5 minutes",
      "il y a 2 heures",
      "il y a 1 jour",
      "il y a 6 jours",
      "il y a 1 semaine",
      "il y a 4 semaines",
      "il y a 3 mois",
    ],
  );
});
