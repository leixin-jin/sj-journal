// Keeps the browser ledger and the cloud copy in step. The browser copy stays usable offline.
// `base` is the ledger both sides last agreed on; comparing against it shows what each side changed.

const STATE = "sj-journal.sync";
const KEYS = {
  trades: (r) => r.id,
  accounts: (r) => JSON.stringify([r.platform, r.account, r.stage]),
  events: (r) => JSON.stringify([r.date, r.time, r.name]),
};
const empty = () => ({ version: 1, trades: [], accounts: [], events: [] });

const stable = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
export const same = (a, b) =>
  Object.entries(KEYS).every(([list, key]) => {
    if (a[list].length !== b[list].length) return false;
    const rows = new Map(b[list].map((r) => [key(r), stable(r)]));
    return a[list].every((r) => rows.get(key(r)) === stable(r));
  });

// Three-way merge. A record changed on one side only takes that side; when both changed the same
// record differently the cloud one stays and is counted as a conflict.
export function merge(base, local, remote) {
  const result = { version: 1 };
  let conflicts = 0;
  for (const [list, key] of Object.entries(KEYS)) {
    const [was, mine, theirs] = [base, local, remote].map(
      (ledger) => new Map(ledger[list].map((r) => [key(r), r])),
    );
    result[list] = [];
    for (const id of new Set([...theirs.keys(), ...mine.keys()])) {
      const [b, l, r] = [was, mine, theirs].map((map) => map.get(id));
      let keep = r;
      if (stable(l) !== stable(r)) {
        if (stable(r) === stable(b)) keep = l;
        else if (stable(l) !== stable(b)) conflicts++;
      }
      if (keep) result[list].push(keep);
    }
  }
  return { ledger: result, conflicts };
}

export function startSync({ storageKey, apply, notify, button }) {
  let running = false;
  let again = false;
  let timer;

  const read = (key) => JSON.parse(localStorage.getItem(key));
  const show = (text, action) => {
    button.hidden = false;
    button.textContent = text;
    button.onclick = action ?? run;
  };
  // without a stored ledger there is nothing local to protect, whatever the state says
  const load = () => {
    const local = read(storageKey);
    const state = local && read(STATE);
    return {
      local: local ?? empty(),
      version: state?.version ?? 0,
      base: state?.base ?? empty(),
    };
  };
  const agree = (version, base) =>
    localStorage.setItem(STATE, JSON.stringify({ version, base }));

  async function call(options) {
    const response = await fetch("/api/ledger", {
      cache: "no-store",
      redirect: "manual",
      ...options,
    });
    if (response.type === "opaqueredirect" || response.status === 403)
      throw Object.assign(new Error("login"), { login: true });
    return response;
  }

  // take the cloud ledger, keeping what only this browser has changed
  function receive({ version, ledger }) {
    const { local, base } = load();
    const merged = merge(base, local, ledger);
    apply(merged.ledger);
    agree(version, ledger);
    if (merged.conflicts)
      notify(
        `${merged.conflicts} 条记录在另一台设备也改过，已保留云端版本，请核对`,
      );
  }

  async function step() {
    const response = await call();
    if (response.status === 404) return (button.hidden = true); // no cloud here
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    let remote = await response.json();
    for (let attempt = 0; attempt < 3; attempt++) {
      // a newer cloud copy waits while a form is open, so the form is not changed under the user
      if (remote.version !== load().version && remote.ledger) {
        if (document.querySelector("dialog[open]"))
          return show("有新数据 · 关闭窗口后同步");
        receive(remote);
      }
      const { local, base } = load();
      if (remote.version && same(local, base)) return show("已同步");
      if (!remote.version && same(local, empty())) return show("已同步");
      const sent = await call({
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ version: remote.version, ledger: local }),
      });
      if (sent.status === 409) {
        remote = await sent.json();
        continue;
      }
      if (sent.status === 413) return show("账本超出云端上限 · 未同步");
      if (!sent.ok) throw new Error(`HTTP ${sent.status}`);
      const { version } = await sent.json();
      agree(version, local);
      if (same(load().local, local)) return show("已同步");
      remote = { version, ledger: local }; // saved again while uploading
    }
    throw new Error("busy");
  }

  async function run() {
    if (running) return (again = true);
    running = true;
    try {
      do {
        again = false;
        show("同步中…");
        await step();
      } while (again);
    } catch (error) {
      if (error.login)
        show("登录已过期 · 点此重新登录", () => location.reload());
      else show("未同步 · 点此重试");
    } finally {
      running = false;
    }
  }

  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(run, 600);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void run();
  });
  window.addEventListener("online", run);
  setInterval(() => {
    if (document.visibilityState === "visible") void run();
  }, 60_000);
  void run();
  return soon;
}
