"use strict";
(() => {

  function loaderOf(target) {
    const loader2 = target.__ModuleLoader__;
    if (loader2 === void 0) throw new Error("ModuleLoader is not available");
    return loader2;
  }

  function isReactApiShape(value) {
    if (typeof value !== "object" || value === null) return false;
    return "createElement" in value && "useState" in value && "useEffect" in value && "useRef" in value;
  }
  function requireReact(hostRequire) {
    const loaded = hostRequire("react");
    if (!isReactApiShape(loaded)) throw new TypeError("react module is not available");
    return loaded;
  }

  var bound = null;
  function bindReactApi(next) {
    bound = next;
  }
  function useReact() {
    if (bound === null) throw new Error("react runtime is not bound");
    return bound;
  }

  function QuotaIcon(props = {}) {
    const react = useReact();
    const size = props.size ?? 18;
    const active = props.active === true;
    return react.createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.6,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        style: { opacity: active ? 1 : 0.78 }
      },
      react.createElement("path", { d: "M3.2 7.6A2.6 2.6 0 0 1 5.8 5h10.4A2.6 2.6 0 0 1 18.8 7.6" }),
      react.createElement("rect", { x: 3.2, y: 7.6, width: 17.6, height: 11.6, rx: 2.6 }),
      react.createElement("circle", { cx: 16.3, cy: 13.4, r: 1.5 }),
      react.createElement("path", { d: "M7 13.4h5.4" })
    );
  }

  var API_BASE = "/plugins/cysuo-quota/api";
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  function readNumber(source, key) {
    const raw = source[key];
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
    return null;
  }
  function readString(source, key) {
    const raw = source[key];
    return typeof raw === "string" ? raw : "";
  }
  function readBoolean(source, key) {
    return source[key] === true;
  }
  function readIsoMs(source, key) {
    const raw = source[key];
    if (typeof raw !== "string" || raw === "") return null;
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  async function getJson(path, init) {
    const response = await fetch(`${API_BASE}${path}`, {
      cache: "no-store",
      headers: { accept: "application/json" },
      ...init
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, json };
  }
  async function postJson(path, body) {
    return await getJson(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  }

  var fallback = {
    now: () => Date.now()
  };
  var systemClock = {
    now: () => (globalThis.__cysuoClock__ ?? fallback).now()
  };
  function startTicker(stepMs, listener) {
    const handle = globalThis.setInterval(listener, stepMs);
    return () => {
      globalThis.clearInterval(handle);
    };
  }

  var MIN_INTERVAL_MS = 15e3;
  var MAX_INTERVAL_MS = 18e5;
  var DEFAULT_INTERVAL_MS = 6e4;
  var EMPTY_SNAPSHOT = {
    phase: "boot",
    available: null,
    cash: null,
    gift: null,
    pending: null,
    debt: null,
    arrears: false,
    currency: "CNY",
    fetchedAtMs: null,
    source: null,
    message: null,
    intervalMs: DEFAULT_INTERVAL_MS,
    configured: false,
    hasSnapshot: false,
    cookieHint: "",
    host: ""
  };
  function clampInterval(value, fallback2 = DEFAULT_INTERVAL_MS) {
    if (!Number.isFinite(value)) return fallback2;
    return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.round(value)));
  }
  function parseMeta(json) {
    if (!isRecord(json)) return null;
    if (!readBoolean(json, "ok")) return null;
    const state = json["state"];
    if (!isRecord(state)) return null;
    return {
      intervalMs: clampInterval(readNumber(state, "intervalMs") ?? DEFAULT_INTERVAL_MS),
      configured: readBoolean(state, "configured"),
      hasSnapshot: readBoolean(state, "hasSnapshot"),
      cookieHint: readString(state, "cookieHint"),
      host: readString(state, "host")
    };
  }
  function parseBalance(json) {
    return {
      available: readNumber(json, "available"),
      cash: readNumber(json, "cash"),
      gift: readNumber(json, "gift"),
      pending: readNumber(json, "pending"),
      debt: readNumber(json, "debt"),
      arrears: readBoolean(json, "arrears"),
      currency: readString(json, "currency") || "CNY",
      fetchedAtMs: readIsoMs(json, "fetchedAt"),
      source: readString(json, "source") === "snapshot" ? "snapshot" : "live"
    };
  }
  function browserVisibility() {
    return {
      isVisible: () => document.visibilityState === "visible",
      onChange: (listener) => {
        const handler = () => {
          listener();
        };
        document.addEventListener("visibilitychange", handler);
        return () => {
          document.removeEventListener("visibilitychange", handler);
        };
      }
    };
  }
  function createQuotaStore(visibility) {
    let snapshot = EMPTY_SNAPSHOT;
    const listeners = new Set();
    let ticker = null;
    let inFlight = false;
    let booted = false;
    let refCount = 0;
    let stopVisibility = null;
    const notify = () => {
      for (const listener of listeners) listener();
    };
    const patch = (next) => {
      snapshot = { ...snapshot, ...next };
      notify();
    };
    const stopTimer = () => {
      if (ticker !== null) {
        ticker();
        ticker = null;
      }
    };
    const refresh = (force) => {
      if (inFlight) return;
      inFlight = true;
      if (!force && snapshot.phase !== "ready") patch({ phase: "loading", message: null });
      getJson("/balance").then((response) => {
        const json = response.json;
        if (!isRecord(json)) {
          patch({ phase: "error", message: `宿主代理没有返回 JSON（${response.status}）。插件宿主半可能未加载，重启 DSH 后重试。` });
          return;
        }
        if (!readBoolean(json, "ok")) {
          const code = readString(json, "code");
          patch({
            phase: code === "not-configured" ? "unconfigured" : "error",
            message: readString(json, "message") || "取数失败"
          });
          return;
        }
        const fields = parseBalance(json);
        if (fields.available === null) {
          patch({
            phase: "error",
            ...fields,
            message: "上游返回里没有可用余额字段，可能是账号未开通服务。"
          });
          return;
        }
        patch({ phase: "ready", ...fields, message: null });
      }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        patch({ phase: "error", message: `请求宿主代理失败：${message}` });
      }).finally(() => {
        inFlight = false;
      });
    };
    const boot = () => {
      if (booted) return;
      booted = true;
      patch({ phase: "loading", message: null });
      getJson("/state").then((response) => {
        const meta = parseMeta(response.json);
        if (meta === null) {
          patch({ phase: "error", message: `读不到插件状态（HTTP ${response.status}）。宿主半可能未加载，重启 DSH 后重试。` });
          return;
        }
        const usable = meta.configured || meta.hasSnapshot;
        patch({ ...meta, phase: usable ? "loading" : "unconfigured", message: null });
        if (usable) refresh(true);
        armTimer();
      }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        patch({ phase: "error", message: `连不上宿主代理：${message}` });
      });
    };
    const armTimer = () => {
      stopTimer();
      if (refCount === 0) return;
      ticker = startTicker(snapshot.intervalMs, () => {
        if (visibility.isVisible()) refresh(true);
      });
    };
    const start = () => {
      refCount += 1;
      if (refCount === 1) {
        stopVisibility = visibility.onChange(() => {
          if (visibility.isVisible()) refresh(true);
        });
      }
      boot();
      armTimer();
    };
    const stop = () => {
      refCount = Math.max(0, refCount - 1);
      if (refCount > 0) return;
      stopTimer();
      if (stopVisibility !== null) {
        stopVisibility();
        stopVisibility = null;
      }
    };
    return {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener);
        start();
        return () => {
          listeners.delete(listener);
          stop();
        };
      },
      refresh,
      saveConfig: async (input) => {
        const response = await postJson("/config", {
          cookie: input.cookie,
          host: input.host,
          intervalMs: clampInterval(input.intervalMs)
        });
        const meta = parseMeta(response.json);
        if (meta !== null) {
          patch(meta);
          armTimer();
          refresh(true);
        }
        return response;
      },
      dispose: () => {
        listeners.clear();
        refCount = 0;
        stopTimer();
        if (stopVisibility !== null) {
          stopVisibility();
          stopVisibility = null;
        }
      }
    };
  }
  function sharedStore(visibility) {
    const existing = globalThis.__cysuoQuotaStore__;
    if (existing !== void 0) return existing;
    const created = createQuotaStore(visibility);
    globalThis.__cysuoQuotaStore__ = created;
    return created;
  }
  var quotaStore = sharedStore(browserVisibility());

  function formatMoney(value) {
    if (value === null || !Number.isFinite(value)) return "—";
    const absolute = Math.abs(value);
    const text = absolute >= 1e3 ? absolute.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",") : absolute.toFixed(2);
    return `${value < 0 ? "-" : ""}¥${text}`;
  }
  function formatBalanceText(value) {
    if (value === null) return "—";
    return formatMoney(value);
  }
  function formatAmountForSpeech(value) {
    if (value === null) return "暂无数值";
    return `${value.toFixed(2)} 元`;
  }

  var BEIJING_OFFSET_MS = 288e5;
  var DAY_MS = 864e5;
  var PEAK_WINDOWS = [
    { startMinute: 540, endMinute: 720 },
    { startMinute: 840, endMinute: 1080 }
  ];
  var BOUNDARY_MINUTES = [540, 720, 840, 1080];
  var SATURDAY = 6;
  var SUNDAY = 0;
  function beijingParts(nowMs) {
    const shifted = nowMs + BEIJING_OFFSET_MS;
    const date = new Date(shifted);
    return {
      weekday: date.getUTCDay(),
      minuteOfDay: date.getUTCHours() * 60 + date.getUTCMinutes(),
      dayIndex: Math.floor(shifted / DAY_MS)
    };
  }
  function isWeekend(weekday) {
    return weekday === SUNDAY || weekday === SATURDAY;
  }
  function periodAt(nowMs) {
    const parts = beijingParts(nowMs);
    if (isWeekend(parts.weekday)) return "offpeak";
    const inWindow = PEAK_WINDOWS.some((window2) => parts.minuteOfDay >= window2.startMinute && parts.minuteOfDay < window2.endMinute);
    return inWindow ? "peak" : "offpeak";
  }
  function nextTransition(nowMs) {
    const anchor = beijingParts(nowMs);
    const dayStartMs = anchor.dayIndex * DAY_MS - BEIJING_OFFSET_MS;
    for (let offset = 0; offset <= 8; offset += 1) {
      const startOfDay = dayStartMs + offset * DAY_MS;
      const weekday = new Date(startOfDay + BEIJING_OFFSET_MS).getUTCDay();
      if (isWeekend(weekday)) continue;
      for (const minute of BOUNDARY_MINUTES) {
        const atMs = startOfDay + minute * 6e4;
        if (atMs <= nowMs) continue;
        const opensPeak = minute === 540 || minute === 840;
        return { atMs, nextPeriod: opensPeak ? "peak" : "offpeak" };
      }
    }
    throw new RangeError("nextTransition: no boundary within nine days");
  }
  function periodState(nowMs) {
    const parts = beijingParts(nowMs);
    const transition = nextTransition(nowMs);
    return {
      period: periodAt(nowMs),
      isWeekend: isWeekend(parts.weekday),
      nextChangeAtMs: transition.atMs,
      nextPeriod: transition.nextPeriod,
      remainingMs: transition.atMs - nowMs
    };
  }
  function beijingClock(atMs) {
    const shifted = new Date(atMs + BEIJING_OFFSET_MS);
    const hours = String(shifted.getUTCHours()).padStart(2, "0");
    const minutes = String(shifted.getUTCMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  function QuotaBadge(props) {
    const react = useReact();
    return react.createElement("span", {
      "data-cysuo-badge": props.view.period,
      style: {
        display: "inline-flex",
        alignItems: "center",
        height: "18px",
        padding: props.compact ? "0 5px" : "0 7px",
        borderRadius: "6px",
        fontSize: props.compact ? "10px" : "11px",
        lineHeight: "18px",
        fontWeight: 600,
        whiteSpace: "nowrap",
        color: props.view.accent,
        background: props.view.accentSoft
      }
    }, props.view.badgeText);
  }

  var MINUTE_MS = 6e4;
  function formatDuration(remainingMs) {
    const clamped = remainingMs > 0 ? remainingMs : 0;
    if (clamped < MINUTE_MS) return "不到 1 分";
    const totalMinutes = Math.floor(clamped / MINUTE_MS);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes - hours * 60;
    if (hours === 0) return `${minutes} 分`;
    if (minutes === 0) return `${hours} 小时`;
    return `${hours} 小时 ${minutes} 分`;
  }

  var TONE = {
    peak: "#ef4444",
    peakSoft: "rgba(239,68,68,.12)",
    offpeak: "#10b981",
    offpeakSoft: "rgba(16,185,129,.12)"
  };
  function periodView(nowMs) {
    const state = periodState(nowMs);
    const peak = state.period === "peak";
    const nextIsPeak = state.nextPeriod === "peak";
    return {
      period: state.period,
      badgeText: peak ? "高峰期" : state.isWeekend ? "低谷期 · 周末" : "低谷期",
      accent: peak ? TONE.peak : TONE.offpeak,
      accentSoft: peak ? TONE.peakSoft : TONE.offpeakSoft,
      nextLabel: nextIsPeak ? "距高峰" : "距低谷",
      nextInText: formatDuration(state.remainingMs),
      endsAtText: beijingClock(state.nextChangeAtMs),
      nextAtText: beijingClock(state.nextChangeAtMs)
    };
  }
  function periodAriaText(view) {
    const target = view.nextLabel === "距高峰" ? "高峰" : "低谷";
    return `当前时段 ${view.badgeText}，北京时间 ${view.endsAtText} 进入${target}，还剩 ${view.nextInText}`;
  }

  var DEFAULT_TICK_MS = 15e3;
  function useNowMs(stepMs = DEFAULT_TICK_MS) {
    const react = useReact();
    const initial = react.useState(() => systemClock.now());
    const nowMs = initial[0];
    const setNowMs = initial[1];
    react.useEffect(() => {
      const visibility = browserVisibility();
      const tick = () => {
        setNowMs(systemClock.now());
      };
      const stop = startTicker(stepMs, tick);
      const detach = visibility.onChange(() => {
        if (visibility.isVisible()) tick();
      });
      return () => {
        stop();
        detach();
      };
    }, [stepMs]);
    return nowMs;
  }

  function useQuota() {
    const react = useReact();
    const initial = react.useState(() => quotaStore.getSnapshot());
    const snapshot = initial[0];
    const setSnapshot = initial[1];
    react.useEffect(() => {
      return quotaStore.subscribe(() => {
        setSnapshot(quotaStore.getSnapshot());
      });
    }, []);
    return snapshot;
  }

  var C = {
    line: "rgba(127,127,127,.26)",
    lineSoft: "rgba(127,127,127,.16)",
    fill: "rgba(127,127,127,.07)",
    fillStrong: "rgba(127,127,127,.12)",
    ok: "#10b981",
    warn: "#f59e0b",
    bad: "#ef4444",
    muted: "rgba(127,127,127,.95)"
  };
  var STRIP_HEIGHT = 39;

  var S = {
    root: {
      height: "100%",
      overflowY: "auto",
      boxSizing: "border-box",
      padding: "28px 24px 40px",
      color: "inherit",
      fontFamily: "inherit"
    },
    inner: { maxWidth: "760px", margin: "0 auto" },
    head: { display: "flex", alignItems: "flex-start", gap: "12px", marginBottom: "20px" },
    titleWrap: { display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" },
    title: { fontSize: "18px", fontWeight: 600, lineHeight: "26px", margin: 0 },
    subtitle: { fontSize: "12px", lineHeight: "18px", color: C.muted },
    headActions: { marginLeft: "auto", display: "flex", gap: "8px", flex: "none" },
    btn: {
      appearance: "none",
      cursor: "pointer",
      borderRadius: "8px",
      border: `1px solid ${C.line}`,
      background: C.fill,
      color: "inherit",
      font: "inherit",
      fontSize: "12px",
      lineHeight: "18px",
      padding: "6px 12px"
    },
    btnPrimary: {
      appearance: "none",
      cursor: "pointer",
      borderRadius: "8px",
      border: "1px solid rgba(16,185,129,.45)",
      background: "rgba(16,185,129,.14)",
      color: "inherit",
      font: "inherit",
      fontSize: "12px",
      lineHeight: "18px",
      padding: "6px 12px",
      fontWeight: 500
    },
    card: {
      border: `1px solid ${C.line}`,
      borderRadius: "14px",
      background: C.fill,
      padding: "20px 22px"
    },
    amountLabel: { fontSize: "12px", lineHeight: "18px", color: C.muted, display: "flex", gap: "8px", alignItems: "center" },
    amount: { fontSize: "38px", lineHeight: "46px", fontWeight: 700, letterSpacing: "-.5px", fontVariantNumeric: "tabular-nums" },
    amountUnit: { fontSize: "17px", fontWeight: 500, marginRight: "2px", opacity: 0.8 },
    grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: "10px", marginTop: "18px" },
    cell: { border: `1px solid ${C.lineSoft}`, borderRadius: "10px", padding: "10px 12px", background: "transparent" },
    cellLabel: { fontSize: "11px", lineHeight: "16px", color: C.muted, marginBottom: "2px" },
    cellValue: { fontSize: "15px", lineHeight: "22px", fontWeight: 600, fontVariantNumeric: "tabular-nums" },
    statusRow: { display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", lineHeight: "16px", color: C.muted, flexWrap: "wrap" },
    dot: { width: "7px", height: "7px", borderRadius: "50%", flex: "none" },
    err: {
      marginTop: "16px",
      border: "1px solid rgba(239,68,68,.4)",
      background: "rgba(239,68,68,.1)",
      borderRadius: "12px",
      padding: "12px 14px",
      fontSize: "12px",
      lineHeight: "19px"
    },
    hint: { marginTop: "16px", fontSize: "12px", lineHeight: "20px", color: C.muted },
    field: { display: "flex", flexDirection: "column", gap: "6px", marginTop: "14px" },
    label: { fontSize: "12px", fontWeight: 500, lineHeight: "18px" },
    desc: { fontSize: "11px", lineHeight: "17px", color: C.muted },
    input: {
      boxSizing: "border-box",
      width: "100%",
      borderRadius: "8px",
      border: `1px solid ${C.line}`,
      background: C.fillStrong,
      color: "inherit",
      font: "inherit",
      fontSize: "12px",
      lineHeight: "18px",
      padding: "8px 10px",
      outline: "none"
    },
    textarea: {
      boxSizing: "border-box",
      width: "100%",
      minHeight: "76px",
      resize: "vertical",
      borderRadius: "8px",
      border: `1px solid ${C.line}`,
      background: C.fillStrong,
      color: "inherit",
      font: "inherit",
      fontSize: "12px",
      lineHeight: "18px",
      padding: "8px 10px",
      outline: "none"
    },
    settingsFoot: { display: "flex", gap: "8px", alignItems: "center", marginTop: "16px" },
    list: { margin: "6px 0 0", paddingLeft: "18px", fontSize: "12px", lineHeight: "21px", color: C.muted }
  };
  function clockText(atMs) {
    if (atMs === null) return "";
    return beijingClock(atMs);
  }
  function statusOf(snapshot) {
    if (snapshot.phase === "loading" || snapshot.phase === "boot") return { text: "正在同步…", color: C.warn };
    if (snapshot.phase === "ready") {
      if (snapshot.source === "snapshot") return { text: "快照 · 点书签可更新", color: C.warn };
      return { text: `实时 · 每 ${Math.round(snapshot.intervalMs / 1e3)} 秒刷新`, color: C.ok };
    }
    if (snapshot.phase === "unconfigured") return { text: "待配置凭据", color: C.warn };
    return { text: snapshot.configured ? "同步失败" : "待配置凭据", color: C.bad };
  }
  function buildBookmarklet(origin) {
    const target = JSON.stringify(`${origin}/plugins/cysuo-quota/api/ingest`);
    const code = `(async()=>{try{const r=await fetch("/kog/v1/te/wallet/account/balance",{credentials:"include",headers:{accept:"application/json"}});const t=await r.text();if(!r.ok){alert("取余额失败 HTTP "+r.status);return}const b=btoa(unescape(encodeURIComponent(t)));window.open(${target},"_blank","width=420,height=200")}catch(e){alert("同步出错: "+e.message)}})()`;
    return `javascript:${code}`;
  }
  function buildCells(snapshot) {
    const cells = [];
    if (snapshot.cash !== null) cells.push(["现金余额", formatMoney(snapshot.cash)]);
    if (snapshot.gift !== null) cells.push(["赠送 / 返点", formatMoney(snapshot.gift)]);
    if (snapshot.pending !== null) cells.push(["待结算", formatMoney(snapshot.pending)]);
    if (snapshot.debt !== null) cells.push(["欠费", formatMoney(snapshot.debt)]);
    if (snapshot.host !== "") cells.push(["余额接口", snapshot.host.replace(/^https?:\/\//, "")]);
    return cells;
  }
  function settingsView(react, input) {
    const snapshot = input.snapshot;
    return react.createElement(
      "div",
      { style: { ...S.card, marginTop: "16px" } },
      react.createElement("div", { style: { fontSize: "13px", fontWeight: 600 } }, "凭据与刷新"),
      react.createElement(
        "div",
        { style: S.field },
        react.createElement("div", { style: S.label }, "会话 Cookie"),
        react.createElement("textarea", {
          style: S.textarea,
          placeholder: snapshot.cookieHint === "" ? "粘贴形如 SESSION=...; __Host-csrf=... 的整段 Cookie" : `已保存（${snapshot.cookieHint}）；留空则不改动`,
          value: input.draft.cookie,
          onChange: (event) => {
            input.onCookie(event.target.value);
          }
        }),
        react.createElement("div", { style: S.desc }, "获取：浏览器登录 www.cysuo.com → 开发者中心 → F12 打开 Network → 点任意 /kog/ 请求 → 复制请求头里的 Cookie 整行。凭据只写在本机状态文件。")
      ),
      react.createElement(
        "div",
        { style: S.field },
        react.createElement("div", { style: S.label }, "刷新间隔（秒）"),
        react.createElement("input", {
          style: S.input,
          type: "number",
          min: "15",
          max: "1800",
          value: input.draft.intervalMs,
          onChange: (event) => {
            input.onInterval(event.target.value);
          }
        }),
        react.createElement("div", { style: S.desc }, "最短 15 秒，最长 1800 秒。页面不可见时暂停轮询，切回来会立即补一次。")
      ),
      react.createElement(
        "div",
        { style: S.field },
        react.createElement("div", { style: S.label }, "站点地址（高级）"),
        react.createElement("input", {
          style: S.input,
          placeholder: "https://www.cysuo.com",
          value: input.draft.host,
          onChange: (event) => {
            input.onHost(event.target.value);
          }
        })
      ),
      react.createElement(
        "div",
        { style: S.settingsFoot },
        react.createElement("button", { style: S.btnPrimary, onClick: input.onSave, disabled: input.saving }, input.saving ? "保存中…" : "保存并立即同步"),
        input.saveNote === "" ? null : react.createElement("span", { style: { fontSize: "12px", color: input.saveNote === "已保存" ? C.ok : C.bad } }, input.saveNote)
      ),
      react.createElement(
        "div",
        { style: { marginTop: "16px", paddingTop: "16px", borderTop: `1px solid ${C.lineSoft}` } },
        react.createElement("div", { style: { fontSize: "12px", fontWeight: 600, marginBottom: "6px" } }, "连 F12 都免了：拖一个书签"),
        react.createElement("div", { style: S.desc }, "把下面这个按钮拖到浏览器书签栏（或右键「添加到书签」）。之后在已登录的词元所任意页面点它，余额就会同步到这里 —— 不用开 DevTools、不用复制任何东西。"),
        react.createElement(
          "div",
          { style: { display: "flex", gap: "8px", alignItems: "center", marginTop: "10px", flexWrap: "wrap" } },
          react.createElement("a", {
            href: input.bookmarklet,
            draggable: "true",
            onClick: (event) => {
              event.preventDefault();
              input.onCopy();
            },
            style: {
              ...S.btn,
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              textDecoration: "none",
              cursor: "grab",
              borderColor: "rgba(16,185,129,.45)",
              background: "rgba(16,185,129,.14)"
            },
            title: "拖到书签栏，或点击复制"
          }, "一键同步到词元所额度"),
          react.createElement("button", { style: S.btn, onClick: input.onCopy }, input.copied ? "已复制" : "复制脚本")
        ),
        react.createElement("div", { style: { ...S.desc, marginTop: "8px" } }, "同步的是「当下这一刻」的余额快照；要持续实时刷新，仍需上面的会话凭据。两者可共存，有凭据时以实时数据为准。")
      )
    );
  }
  function debtView(react, snapshot) {
    const hasDebt = snapshot.arrears || snapshot.debt !== null && snapshot.debt > 0;
    if (!hasDebt) return null;
    const amount = snapshot.debt === null ? "" : ` ${formatMoney(-Math.abs(snapshot.debt))}`;
    return react.createElement(
      "div",
      { style: { marginTop: "6px", fontSize: "12px", lineHeight: "18px", color: C.bad } },
      `已欠费${amount}，调用前请先充值。`
    );
  }
  function QuotaPanel() {
    const react = useReact();
    const snapshot = useQuota();
    const nowMs = useNowMs();
    const view = periodView(nowMs);
    const settingsState = react.useState(false);
    const showSettings = settingsState[0];
    const setShowSettings = settingsState[1];
    const draftState = react.useState(() => ({
      cookie: "",
      host: snapshot.host,
      intervalMs: String(Math.round(snapshot.intervalMs / 1e3))
    }));
    const draft = draftState[0];
    const setDraft = draftState[1];
    const savingState = react.useState(false);
    const saving = savingState[0];
    const setSaving = savingState[1];
    const noteState = react.useState("");
    const saveNote = noteState[0];
    const setSaveNote = noteState[1];
    const copiedState = react.useState(false);
    const copied = copiedState[0];
    const setCopied = copiedState[1];
    react.useEffect(() => {
      setDraft((previous) => ({
        cookie: previous.cookie,
        host: snapshot.host,
        intervalMs: String(Math.round(snapshot.intervalMs / 1e3))
      }));
    }, [snapshot.host, snapshot.intervalMs]);
    const usableSource = snapshot.configured || snapshot.hasSnapshot;
    const status = statusOf(snapshot);
    const refreshed = clockText(snapshot.fetchedAtMs);
    const hasValue = snapshot.available !== null;
    const bookmarklet = buildBookmarklet(window.location.origin);
    const saveConfig = () => {
      setSaving(true);
      setSaveNote("");
      const seconds = Math.round(Number(draft.intervalMs) || snapshot.intervalMs / 1e3);
      quotaStore.saveConfig({ cookie: draft.cookie.trim(), host: draft.host.trim(), intervalMs: seconds * 1e3 }).then((response) => {
        const body = response.json;
        if (!isRecord(body) || !readBoolean(body, "ok")) {
          setSaveNote("保存失败");
          return;
        }
        setDraft((previous) => ({ ...previous, cookie: "" }));
        setSaveNote("已保存");
        setShowSettings(false);
        quotaStore.refresh(true);
      }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        setSaveNote(`保存失败：${message}`);
      }).finally(() => {
        setSaving(false);
      });
    };
    const copyBookmarklet = () => {
      try {
        navigator.clipboard.writeText(bookmarklet).then(() => {
          setCopied(true);
        }, () => {
          setCopied(false);
        });
      } catch {
        setCopied(false);
      }
    };
    const cells = buildCells(snapshot);
    const header = react.createElement(
      "div",
      { style: S.head },
      react.createElement(
        "div",
        { style: S.titleWrap },
        react.createElement("h1", { style: S.title }, "词元所额度"),
        react.createElement("div", { style: S.subtitle }, "cysuo.com · API 账户剩余额度（宿主侧代理，凭据不出本机）")
      ),
      react.createElement(
        "div",
        { style: S.headActions },
        react.createElement("button", {
          style: S.btn,
          onClick: () => {
            quotaStore.refresh(false);
          },
          disabled: !usableSource && snapshot.phase !== "ready"
        }, "刷新"),
        react.createElement("button", {
          style: S.btn,
          onClick: () => {
            setShowSettings(!showSettings);
            setSaveNote("");
          }
        }, showSettings ? "收起设置" : "设置")
      )
    );
    const bigAmount = react.createElement(
      "div",
      { style: { display: "flex", alignItems: "baseline", gap: "6px" } },
      hasValue ? react.createElement("span", { style: S.amountUnit }, "¥") : null,
      react.createElement("span", { style: S.amount }, hasValue ? formatMoney(snapshot.available).replace("¥", "") : "—")
    );
    const debtLine = debtView(react, snapshot);
    const grid = cells.length === 0 ? null : react.createElement("div", { style: S.grid }, cells.map((pair, index) => react.createElement(
      "div",
      { key: `c${index}`, style: S.cell },
      react.createElement("div", { style: S.cellLabel }, pair[0]),
      react.createElement("div", { style: S.cellValue }, pair[1])
    )));
    const statusRow = react.createElement(
      "div",
      { style: S.statusRow },
      react.createElement("span", { style: { ...S.dot, background: status.color } }),
      react.createElement("span", null, status.text),
      refreshed === "" ? null : react.createElement("span", null, `· 更新于 ${refreshed}`),
      snapshot.cookieHint === "" ? null : react.createElement("span", null, `· Cookie ${snapshot.cookieHint}`),
      react.createElement(
        "span",
        { style: { marginLeft: "auto", display: "inline-flex", gap: "6px", alignItems: "center" } },
        react.createElement(QuotaBadge, { view, compact: true }),
        react.createElement("span", null, `${view.nextLabel} ${view.nextInText}`)
      )
    );
    const card = react.createElement(
      "div",
      { style: S.card },
      react.createElement(
        "div",
        { style: S.amountLabel },
        "可用余额",
        react.createElement("span", { style: { opacity: 0.55 } }, "含现金与返点")
      ),
      bigAmount,
      debtLine,
      grid,
      react.createElement("div", { style: { marginTop: "16px" } }, statusRow)
    );
    const errorBox = snapshot.message === null ? null : react.createElement(
      "div",
      { style: S.err },
      react.createElement("div", null, snapshot.message),
      snapshot.phase === "unconfigured" || /Cookie|凭据|配置/.test(snapshot.message) ? react.createElement("div", { style: { marginTop: "8px", opacity: 0.8 } }, "点右上角「设置」粘贴会话 Cookie 后即可实时同步。") : null
    );
    const emptyHint = snapshot.phase === "unconfigured" && snapshot.message === null ? react.createElement("div", { style: S.hint }, "还没有配置凭据。点右上角「设置」，按说明粘贴 www.cysuo.com 的会话 Cookie。") : null;
    const settings = !showSettings ? null : settingsView(react, {
      snapshot,
      draft,
      saving,
      saveNote,
      copied,
      bookmarklet,
      onCookie: (value) => {
        setDraft({ ...draft, cookie: value });
      },
      onHost: (value) => {
        setDraft({ ...draft, host: value });
      },
      onInterval: (value) => {
        setDraft({ ...draft, intervalMs: value });
      },
      onSave: saveConfig,
      onCopy: copyBookmarklet
    });
    const footer = react.createElement(
      "div",
      { style: { marginTop: "18px" } },
      react.createElement(
        "ul",
        { style: S.list },
        react.createElement("li", null, "余额来源：开发者中心「资金账户」同一接口，与网页显示一致。"),
        react.createElement("li", null, "Cookie 过期后会显示 401，重新粘贴即可；轮询失败不会清空上次数值。"),
        react.createElement("li", null, `时段按北京时间（UTC+8）判定：工作日 09:00-12:00、14:00-18:00 为高峰，其余为低谷。当前 ${view.badgeText}。`)
      )
    );
    return react.createElement(
      "div",
      { style: S.root },
      react.createElement("div", { style: S.inner }, header, card, errorBox, emptyHint, settings, footer)
    );
  }

  var S2 = {
    row: {
      boxSizing: "border-box",
      display: "flex",
      alignItems: "center",
      gap: "6px",
      width: "100%",
      minWidth: 0,
      height: `${STRIP_HEIGHT}px`,
      padding: "0",
      color: "inherit",
      fontFamily: "inherit",
      borderBottom: `1px solid ${C.lineSoft}`
    },
    dot: {
      width: "8px",
      height: "8px",
      borderRadius: "50%",
      flex: "none"
    },
    label: {
      fontSize: "12px",
      lineHeight: "18px",
      fontWeight: 500,
      whiteSpace: "nowrap",
      flex: "none"
    },
    amount: {
      fontSize: "14px",
      lineHeight: "20px",
      fontWeight: 600,
      fontVariantNumeric: "tabular-nums",
      whiteSpace: "nowrap",
      flex: "none"
    },
    spacer: { flex: "1 1 auto", minWidth: "2px" },
    countdown: {
      fontSize: "11px",
      lineHeight: "16px",
      fontVariantNumeric: "tabular-nums",
      color: C.muted,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    },
    rail: {
      appearance: "none",
      cursor: "pointer",
      boxSizing: "border-box",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: "36px",
      height: "36px",
      padding: 0,
      border: "none",
      borderRadius: "8px",
      background: "transparent",
      color: "inherit"
    }
  };
  function dotColor(accent, soft) {
    return { ...S2.dot, background: accent, boxShadow: `0 0 0 3px ${soft}` };
  }
  function QuotaStrip(props = {}) {
    const react = useReact();
    const snapshot = useQuota();
    const nowMs = useNowMs();
    const view = periodView(nowMs);
    const wide = props.wide ?? true;
    const amountText = snapshot.phase === "error" ? "同步失败" : snapshot.phase === "unconfigured" ? "—" : formatBalanceText(snapshot.available);
    const ariaText = `词元所余额 ${formatAmountForSpeech(snapshot.available)}，${periodAriaText(view)}`;
    const openPanel = () => {
      if (props.openPanel !== void 0) props.openPanel();
    };
    if (!wide) {
      return react.createElement("button", {
        "data-cysuo-strip": "rail",
        type: "button",
        title: ariaText,
        "aria-label": ariaText,
        onClick: openPanel,
        style: S2.rail
      }, react.createElement("span", { style: dotColor(view.accent, view.accentSoft), "aria-hidden": "true" }));
    }
    const amountStyle = snapshot.phase === "error" ? { ...S2.amount, color: C.bad } : S2.amount;
    return react.createElement(
      "div",
      {
        "data-cysuo-strip": "wide",
        role: "status",
        "aria-live": "polite",
        "aria-label": ariaText,
        title: ariaText,
        style: S2.row
      },
      react.createElement("span", { "data-cysuo-dot": view.period, style: dotColor(view.accent, view.accentSoft), "aria-hidden": "true" }),
      react.createElement("span", { style: S2.label }, "词元所"),
      react.createElement("span", { "data-cysuo-amount": "", style: amountStyle }, amountText),
      react.createElement(QuotaBadge, { view, compact: false }),
      react.createElement("span", { style: S2.spacer, "aria-hidden": "true" }),
      react.createElement("span", { style: S2.countdown }, `至 ${view.endsAtText}`)
    );
  }

  var PANEL_ID = "cysuo-quota";
  var STRIP_ID = "cysuo-quota-strip";
  var STRIP_SLOT = "sidebar.footer.action";
  var STRIP_ORDER = 10;
  function stripComponent(ctx) {
    return (owner) => QuotaStrip({
      wide: owner.wide === true,
      openPanel: () => {
        ctx.layout.selectPanel(PANEL_ID);
      }
    });
  }
  function createModule() {
    return {
      name: "cysuo-quota",
      inject: ["slots", "layout"],
      apply: (ctx) => {
        ctx.slots.inject("main", () => ctx.slots.register({ name: "main", key: PANEL_ID }, QuotaPanel));
        ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
          name: "sidebar.panellist",
          id: PANEL_ID,
          order: 20,
          label: () => "词元所额度"
        }, QuotaIcon));
        ctx.slots.inject(STRIP_SLOT, () => ctx.slots.register({
          name: STRIP_SLOT,
          id: STRIP_ID,
          order: STRIP_ORDER
        }, stripComponent(ctx)));
      }
    };
  }
  function factoryFor(hostRequire) {
    bindReactApi(requireReact(hostRequire));
    return createModule();
  }
  var loader = loaderOf(window);
  loader.load({
    id: PANEL_ID,
    factory: factoryFor
  });
})();
