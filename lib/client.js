/**
 * dsh-archivum —— Archivum 工作台（右侧栏客户端）
 * ════════════════════════════════════════════════════════════════════════
 * v1.3.0 把原来四个各自为政的裸面板收成一个「工作台」：
 *
 *   · 总览：记忆 / 会话 / 群消息 / 任务 / 协议 / 待批申请 的实时读数，
 *     以及「整理语义」「新建协议」等一键入口；
 *   · 记忆：两层记忆（语义事实 / 逐轮片段）的搜索、筛选、编辑、删除、整理；
 *   · 微聊群：同目录会话共享的房间消息流，可发言、看意图板；
 *   · 任务方案：每会话三份方案、投票、用户指令；
 *   · 秘密协议：受保护条目的新建、编辑、展开、删除，以及读取申请的批准/拒绝。
 *
 * 数据仍走宿主插件的 HTTP 接口（/dsh-archivum/*），请求要带 x-sm-token；
 * 宿主的 HTTP 服务不可达时（例如只提供 dsh-app:// 的嵌入宿主），面板给出
 * 可读的说明而不是白屏。
 */

window.__ModuleLoader__.load({
  id: "dsh-archivum",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const react = require("react");
    const h = react.createElement;

    // 排查探针：bundle 一被页面执行就上报（无敏感数据，宿主侧只记时间戳）。
    try { void fetch("/dsh-archivum/boot-probe?stage=factory").catch(() => {}); } catch {}

    const PKG = "dsh-archivum";
    const KIND = "sharedmemory";
    const VERSION = "1.4.0";
    /** 群聊、方案、协议都挂在宿主 HTTP 的同级路径上。 */
    const GROUP_PATH = "/dsh-archivum/groups";
    const VAULT_PATH = "/dsh-archivum/vault";

    const NAV = [
      { id: "overview", label: "总览" },
      { id: "sessions", label: "会话" },
      { id: "memory", label: "记忆" },
      { id: "groups", label: "微聊群" },
      { id: "tasks", label: "任务方案" },
      { id: "vault", label: "秘密协议" },
    ];

    let cachedBridge = null;
    /** 已经找到的宿主服务地址；"" 表示同源相对地址就够。 */
    let cachedOrigin = null;
    /** 取令牌失败时记下尝试过什么，方便用户把错误原文发回来。 */
    let bridgeDiagnostics = "";

    function errorText(error) {
      return error && error.message ? error.message : String(error);
    }

    function isHttpPage() {
      return typeof location !== "undefined" && /^https?:$/.test(location.protocol);
    }

    /**
     * 桌面外壳（dsh-app://app/）把页面和宿主 HTTP 服务分开放，端口每次启动可能不同。
     * 主进程的 dshDesktopBoot.ready() 会返回真实服务地址（streamBaseUrl），优先用它。
     */
    async function desktopOrigin() {
      try {
        const bridge = globalThis.dshDesktopBoot;
        if (bridge && typeof bridge.ready === "function") {
          const info = await bridge.ready();
          const raw = info && (info.streamBaseUrl || info.origin);
          if (typeof raw === "string" && /^https?:\/\//.test(raw)) return raw.replace(/\/$/, "");
        }
      } catch (error) {
        // 壳不存在或还没就绪，继续试别的
      }
      try {
        const boot = globalThis.__DSH_BOOT__;
        const candidate = boot && (boot.streamBaseUrl || boot.origin || boot.serverOrigin || boot.url);
        if (typeof candidate === "string" && /^https?:\/\//.test(candidate)) return candidate.replace(/\/$/, "");
      } catch (error) {}
      try {
        const stored = localStorage.getItem("archivum-api-origin");
        if (stored && /^https?:\/\//.test(stored)) return stored.replace(/\/$/, "");
      } catch (error) {}
      return "";
    }

    /**
     * 候选地址按可靠性排序：
     *   1. 桌面外壳给出的真实 origin（不猜端口）；
     *   2. 同源相对地址（dsh-app://app/ 会把 /dsh-archivum/* 转发给宿主）；
     *   3. 3080 兜底（老版本 dsh web 的默认端口）。
     */
    async function originCandidates() {
      if (isHttpPage()) return [""];
      const candidates = [];
      const desktop = await desktopOrigin();
      if (desktop !== "") candidates.push(desktop);
      candidates.push("");
      candidates.push("http://127.0.0.1:3080");
      return [...new Set(candidates)];
    }

    function absoluteUrl(origin, path) {
      if (origin !== "") return new URL(origin + path);
      const base =
        typeof location !== "undefined" && location.href && !location.href.startsWith("about:")
          ? location.href
          : "http://127.0.0.1";
      return new URL(path, base);
    }

    function readBridge(raw) {
      if (!raw || typeof raw.base !== "string" || typeof raw.token !== "string") return null;
      return raw;
    }

    /** 从一个地址拿令牌：先试 token 接口，再试 whitebox 页面里内嵌的令牌。 */
    async function fetchBridgeAt(origin) {
      try {
        const url = absoluteUrl(origin, "/dsh-archivum/token");
        url.searchParams.set("ts", String(Date.now()));
        const response = await fetch(url, { cache: "no-store" });
        if (response.ok) {
          const body = await response.json();
          const parsed = readBridge({ base: body.base, token: body.token });
          if (parsed !== null) return parsed;
        }
      } catch (error) {
        // 这个地址不通，换下一个
      }
      try {
        const response = await fetch(absoluteUrl(origin, "/dsh-archivum/whitebox"), { cache: "no-store" });
        if (response.ok) {
          const html = await response.text();
          const match = html.match(/const token = ("(?:[^"\\]|\\.)*")/);
          if (match) {
            const token = JSON.parse(match[1]);
            if (typeof token === "string" && token !== "") return { base: "/dsh-archivum/api", token };
          }
        }
      } catch (error) {}
      return null;
    }

    /** 最后一个办法：重新拉一次首页，从宿主注入的脚本里抠令牌（需要页面能拿到首页 HTML）。 */
    async function fetchBridgeFromIndex() {
      try {
        const url = absoluteUrl("", "/");
        url.searchParams.set("_sm", String(Date.now()));
        const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) return null;
        const html = await response.text();
        const match = html.match(/__ARCHIVUM__=(\{.*?\})<\/script>/);
        if (match) return readBridge(JSON.parse(match[1]));
      } catch (error) {}
      return null;
    }

    /**
     * 拿宿主接口令牌。桌面端优先问外壳要真实地址；页面比插件先打开时，
     * 再退到同源相对地址和首页注入。插件刚启用时第一次可能赶不上，短重试一次。
     */
    let bridgePromise = null;

    function resolveBridge() {
      if (cachedBridge !== null) return Promise.resolve(cachedBridge);
      if (bridgePromise === null) {
        bridgePromise = resolveBridgeOnce().finally(() => {
          bridgePromise = null;
        });
      }
      return bridgePromise;
    }

    async function resolveBridgeOnce() {
      const injected = readBridge(globalThis.__ARCHIVUM__);
      if (injected !== null) {
        cachedBridge = injected;
        if (cachedOrigin === null) cachedOrigin = "";
        return cachedBridge;
      }
      const origins = await originCandidates();
      bridgeDiagnostics =
        "页面 " +
        (typeof location !== "undefined" ? location.protocol : "?") +
        "；候选 " +
        origins.map((origin) => (origin === "" ? "同源" : origin)).join(" / ") +
        (globalThis.dshDesktopBoot ? "；桌面桥可用" : "");
      for (let attempt = 0; attempt < 2; attempt += 1) {
        // archivum 修复：优先走同源的宿主首页注入（tapIndex），token/whitebox 兜底路由
        // 放到最后——它们现在带同源闸门，跨域场景下本就拿不到。
        const fromIndex = await fetchBridgeFromIndex();
        if (fromIndex !== null) {
          cachedBridge = fromIndex;
          cachedOrigin = "";
          globalThis.__ARCHIVUM__ = fromIndex;
          return cachedBridge;
        }
        for (const origin of origins) {
          const parsed = await fetchBridgeAt(origin);
          if (parsed !== null) {
            cachedBridge = parsed;
            cachedOrigin = origin;
            globalThis.__ARCHIVUM__ = parsed;
            return cachedBridge;
          }
        }
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
      }
      return null;
    }

    /**
     * 统一请求入口：所有视图共用；遇到 403 说明插件重启后令牌变了，
     * 清掉缓存重新取一次令牌再重试，避免用户手动刷新页面。
     */
    async function requestJson(path, action, params, body, retried = false) {
      const bridgeInfo = await resolveBridge();
      if (bridgeInfo === null) {
        throw new Error(
          "还没拿到本地接口令牌：插件可能刚启用或宿主刚重启。请重试一次；仍然失败就重启 DSH。" +
            (bridgeDiagnostics === "" ? "" : "（诊断：" + bridgeDiagnostics + "）"),
        );
      }
      if (cachedOrigin === null) cachedOrigin = "";
      let url;
      try {
        url = absoluteUrl(cachedOrigin, path);
      } catch (error) {
        throw new Error("当前页面地址无法解析，请用 DSH Web 页面（http://127.0.0.1:…）打开这个面板。");
      }
      url.searchParams.set("action", action);
      for (const [key, value] of Object.entries(params || {})) {
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
      }
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller === null ? null : setTimeout(() => controller.abort(), 8000);
      let response;
      try {
        response = await fetch(url, {
          method: body === undefined ? "GET" : "POST",
          credentials: "same-origin",
          headers: Object.assign({ "x-sm-token": bridgeInfo.token }, body === undefined ? {} : { "content-type": "application/json" }),
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller === null ? undefined : controller.signal,
        });
      } catch (error) {
        if (error && error.name === "AbortError") throw new Error("宿主接口 8 秒没有响应，请稍后重试。");
        throw new Error("连不上宿主接口：当前页面不在 DSH 的 HTTP 服务上（例如 dsh-app:// 嵌入宿主）。请在 DSH Web 页面使用，或让宿主把 /dsh-archivum 代理到 DSH 端口。");
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
      if (response.status === 403 && !retried) {
        cachedBridge = null;
        delete globalThis.__ARCHIVUM__; // 旧注入不清掉，resolveBridge 会原样返回同一个旧 token，重试必然再 403
        return requestJson(path, action, params, body, true);
      }
      const data = await response.json().catch(() => ({}));
      if (response.status === 404) {
        // 记录不存在也会是 404（宿主回 ok:false），别把「已被删掉」说成「插件没装」
        if (data && (data.error !== undefined || data.ok === false)) {
          throw new Error(data.error || "这条记录已经不存在了（可能已被删除）。");
        }
        throw new Error("接口没有响应：Archivum 插件可能没装好或没启用，装好后重启 DSH 再试。");
      }
      if (!response.ok || data.error !== undefined) throw new Error(data.error || ("HTTP " + response.status));
      return data;
    }

    const callApi = (action, params, body) => requestJson("/dsh-archivum/api", action, params, body);
    const callGroups = (action, params, body) => requestJson(GROUP_PATH, action, params, body);
    const callVault = (action, params, body) => requestJson(VAULT_PATH, action, params, body);

    // ── 样式 ────────────────────────────────────────────────────────────
    // 只用宿主主题 token 上色，浅色/深色自动跟随；圆角、间距、字号是工作台自己的尺度。
    const STYLE_ID = "dsh-archivum-workbench-style";
    const CSS_TEXT = `
.nau-root{display:flex;flex-direction:column;height:100%;min-height:0;position:relative;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary);font-family:inherit}
.nau-head{display:flex;align-items:center;gap:9px;padding:10px 12px 7px;flex:none}
.nau-logo{width:28px;height:28px;border-radius:9px;display:flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1)}
.nau-name{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;letter-spacing:.01em;min-width:0}
.nau-ver{font-size:10.5px;line-height:15px;padding:0 5px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-weight:500}
.nau-sub{font-size:10.5px;line-height:1.35;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nau-live{display:none}
.nau-local{font-size:10px;line-height:16px;padding:0 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap;flex:none}
.nau-nav{display:flex;gap:3px;padding:0 10px 8px;flex-wrap:wrap;flex:none}
.nau-tab{appearance:none;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:3px 9px;font-size:11.5px;line-height:17px;cursor:pointer;white-space:nowrap;font-family:inherit;transition:background .15s,color .15s,border-color .15s}
.nau-tab:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.nau-tab.on{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1);color:var(--dsw-alias-label-primary);font-weight:600}
.nau-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.nau-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:0 10px 10px}
.nau-view{flex:1;min-height:0;display:flex;flex-direction:column}
.nau-toolbar{display:flex;gap:6px;align-items:center;padding:1px 0 7px;flex:none}
.nau-toolbar-wrap{flex-wrap:wrap}
.nau-spacer{flex:1}
.nau-search{position:relative;display:flex;align-items:center;flex:1;min-width:0}
.nau-search .nau-input{padding-left:28px}
.nau-search-ico{position:absolute;left:9px;display:flex;color:var(--dsw-alias-label-secondary);pointer-events:none}
.nau-input{width:100%;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:inherit;border-radius:8px;padding:6px 9px;font-size:12px;line-height:1.45;font-family:inherit;outline:none;transition:border-color .15s,box-shadow .15s}
.nau-input:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent)}
.nau-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.8}
textarea.nau-input{min-height:82px;resize:vertical}
.nau-chips{display:flex;gap:5px;align-items:center;flex-wrap:wrap;min-width:0}
.nau-chips.nowrap{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding-bottom:1px}
.nau-chips.nowrap::-webkit-scrollbar{display:none}
.nau-chip{appearance:none;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:999px;padding:1px 9px;font-size:11px;line-height:18px;cursor:pointer;font-family:inherit;white-space:nowrap;transition:background .15s,color .15s,border-color .15s}
.nau-chip:hover{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.nau-chip.on{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}
.nau-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.nau-meta{flex:none;font-size:10.5px;color:var(--dsw-alias-label-secondary);padding:0 2px 7px}
.nau-scroll{flex:1;min-height:0;overflow-y:auto;padding-right:2px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l2) transparent}
.nau-scroll::-webkit-scrollbar{width:6px}
.nau-scroll::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:999px}
.nau-scroll::-webkit-scrollbar-track{background:transparent}
.nau-card{border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:11px;padding:8px 10px;margin-bottom:7px}
.nau-card.flat{background:transparent}
.nau-card-h{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:4px;font-size:10.5px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.nau-text{white-space:pre-wrap;word-break:break-word;line-height:1.6}
.nau-clamp2{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.nau-actions{display:flex;gap:5px;align-items:center;justify-content:flex-end;margin-top:7px}
.nau-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:5px}
.nau-tag{font-size:10.5px;line-height:15px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:0 6px;white-space:nowrap}
.nau-badge{display:inline-flex;align-items:center;gap:3px;font-size:10.5px;line-height:16px;padding:0 6px;border-radius:999px;border:1px solid transparent;white-space:nowrap;font-weight:500}
.nau-badge.semantic{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}
.nau-badge.episodic{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l1)}
.nau-badge.warn{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 9%,transparent)}
.nau-badge.err{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent)}
.nau-badge.ok{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent)}
.nau-badge.muted{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l1)}
.nau-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;padding:4px 10px;font-size:11.5px;line-height:18px;font-family:inherit;cursor:pointer;white-space:nowrap;transition:background .15s,opacity .15s,border-color .15s}
.nau-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.nau-btn:disabled{opacity:.45;cursor:default}
.nau-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.nau-btn.primary{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}
.nau-btn.primary:hover{background:var(--dsw-alias-brand-primary);filter:brightness(1.06)}
.nau-btn.ghost{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.nau-btn.ghost:hover{color:var(--dsw-alias-label-primary)}
.nau-btn.danger{color:var(--dsw-alias-state-error-primary)}
.nau-btn.danger:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.nau-btn.sm{padding:2px 8px;font-size:11px;line-height:17px;border-radius:7px}
.nau-ico{width:27px;height:27px;padding:0;border-radius:7px;flex:none}
.nau-empty{display:flex;flex-direction:column;align-items:center;text-align:center;gap:5px;padding:30px 18px;color:var(--dsw-alias-label-secondary)}
.nau-empty .nau-empty-ico{opacity:.45;margin-bottom:2px}
.nau-empty b{color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600}
.nau-empty span{font-size:11.5px;line-height:1.65;max-width:250px}
.nau-alert{border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 38%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);color:var(--dsw-alias-state-error-primary);border-radius:10px;padding:9px 10px;font-size:11.5px;line-height:1.6;margin-bottom:8px}
.nau-skel{border-radius:10px;height:54px;margin-bottom:7px;background:linear-gradient(90deg,var(--dsw-alias-bg-layer-1),var(--dsw-alias-bg-layer-2),var(--dsw-alias-bg-layer-1));background-size:200% 100%;animation:nauShim 1.3s linear infinite}
.nau-hero{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:11px 12px;margin-bottom:4px;background:linear-gradient(180deg,var(--dsw-alias-bg-layer-1),var(--dsw-alias-bg-layer-2))}
.nau-hero-title{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600}
.nau-hero-sub{font-size:11px;line-height:1.6;color:var(--dsw-alias-label-secondary);margin-top:3px}
.nau-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.nau-stat{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:8px 9px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.nau-stat.warn{border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,transparent)}
.nau-stat-v{font-size:19px;line-height:1.15;font-weight:650;letter-spacing:-.02em}
.nau-stat-l{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nau-stat-s{font-size:10.5px;color:var(--dsw-alias-label-secondary);opacity:.85;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nau-sec{display:flex;align-items:center;gap:6px;margin:13px 2px 6px;font-size:10.5px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-secondary)}
.nau-sec-line{flex:1;height:1px;background:var(--dsw-alias-border-l1)}
.nau-msgs{display:flex;flex-direction:column;gap:6px;padding-bottom:2px}
.nau-msg{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:6px 9px;background:var(--dsw-alias-bg-layer-1)}
.nau-msg.mine{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 38%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,var(--dsw-alias-bg-layer-1))}
.nau-msg-meta{display:flex;gap:5px;align-items:center;font-size:10.5px;color:var(--dsw-alias-label-secondary);margin-bottom:2px}
.nau-composer{flex:none;display:flex;gap:6px;align-items:center;padding-top:8px;margin-top:6px;border-top:1px solid var(--dsw-alias-border-l1)}
.nau-intents{flex:none;display:flex;gap:5px;align-items:flex-start;font-size:10.5px;color:var(--dsw-alias-label-secondary);padding:0 2px 6px;line-height:1.5}
.nau-intents b{font-weight:600;color:var(--dsw-alias-label-primary)}
.nau-secure{display:flex;gap:6px;align-items:center;flex:none;border:1px dashed color-mix(in srgb,var(--dsw-alias-state-warn-primary) 45%,transparent);border-radius:9px;padding:5px 8px;font-size:10.5px;line-height:1.5;color:var(--dsw-alias-label-secondary);margin-bottom:8px}
.nau-req{border:1px dashed color-mix(in srgb,var(--dsw-alias-state-warn-primary) 50%,transparent);border-radius:10px;padding:8px 10px;margin-bottom:7px;background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 6%,transparent)}
.nau-req-t{font-size:11.5px;font-weight:600}
.nau-token{border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent);border-radius:10px;padding:8px 10px;margin-bottom:7px;font-size:11px;line-height:1.55}
.nau-code{display:block;margin-top:4px;padding:5px 7px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10.5px;word-break:break-all;color:var(--dsw-alias-label-primary)}
.nau-toast{position:absolute;left:10px;right:10px;top:78px;z-index:6;display:flex;gap:6px;align-items:flex-start;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);border-radius:10px;padding:7px 10px;font-size:11.5px;line-height:1.5;box-shadow:0 8px 24px rgba(0,0,0,.16);animation:nauUp .18s ease}
.nau-toast-x{appearance:none;border:none;background:transparent;color:inherit;padding:0;margin-left:auto;cursor:pointer;display:flex;opacity:.65;flex:none}
.nau-toast-x:hover{opacity:1}
.nau-toast.err{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);color:var(--dsw-alias-state-error-primary)}
.nau-toast.ok{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 45%,transparent);color:var(--dsw-alias-state-success-primary)}
.nau-dot{width:5px;height:5px;border-radius:50%;background:var(--dsw-alias-state-success-primary);flex:none}
.nau-ellipsis{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.nau-plan-tag{font-size:10.5px;line-height:16px;border-radius:999px;padding:0 7px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}
.nau-plan-tag.recommend{background:var(--dsw-alias-brand-primary);border-color:transparent;color:#fff}
.nau-plan-tag.aggressive{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.nau-plan-tag.safe{color:var(--dsw-alias-state-success-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 40%,transparent)}
.nau-plan-tag.cheap{color:var(--dsw-alias-state-warn-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 40%,transparent)}
.nau-plan-more{appearance:none;border:none;background:transparent;color:var(--dsw-alias-brand-primary);font:inherit;font-size:10.5px;padding:0;margin-top:4px;cursor:pointer}
.nau-plan-detail{margin-top:6px;padding-top:6px;border-top:1px dashed var(--dsw-alias-border-l1);font-size:11.5px;line-height:1.65}
.nau-plan-detail strong{font-weight:600}
.nau-launch{flex:1;min-height:0;overflow-y:auto;padding:2px}
.nau-launch-hero{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;padding:18px 16px;background:linear-gradient(180deg,var(--dsw-alias-bg-layer-1),var(--dsw-alias-bg-layer-2));text-align:center}
.nau-launch-logo{width:46px;height:46px;margin:0 auto 10px;border-radius:14px;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}
.nau-launch-title{font-size:15px;font-weight:650;letter-spacing:.01em}
.nau-launch-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:5px;line-height:1.65}
.nau-launch-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:14px 0 4px}
.nau-launch-open{display:flex;justify-content:center;margin-top:12px}
.nau-launch-foot{font-size:10.5px;color:var(--dsw-alias-label-secondary);text-align:center;margin-top:8px;line-height:1.6}
.nau-win{position:fixed;z-index:60;display:flex;flex-direction:column;width:min(1080px,94vw);height:min(740px,88vh);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:16px;box-shadow:0 28px 90px rgba(0,0,0,.4);overflow:hidden;pointer-events:auto}
.nau-win.centered{left:50%;top:50%;transform:translate(-50%,-50%)}
.nau-win.dragged{transform:none}
.nau-win.maxed{left:2vw!important;top:4vh!important;width:96vw;height:92vh;transform:none}
.nau-win-bar{display:flex;align-items:center;gap:8px;padding:9px 10px 9px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);cursor:grab;flex:none;user-select:none}
.nau-win-bar:active{cursor:grabbing}
.nau-win-title{font-size:12.5px;font-weight:600;line-height:1.2}
.nau-win-sub{font-size:10px;color:var(--dsw-alias-label-secondary);line-height:1.3}
.nau-win-body{flex:1;min-height:0;display:flex;flex-direction:column;padding:10px 12px 12px}
.nau-sess{display:flex;align-items:center;gap:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);border-radius:10px;padding:8px 10px;margin-bottom:6px}
.nau-sess-main{min-width:0;flex:1}
.nau-sess-title{font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nau-sess-id{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:9.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@keyframes nauShim{0%{background-position:200% 0}100%{background-position:-200% 0}}
@keyframes nauUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.nau-root *{animation:none!important;transition:none!important}}
`;

    // ── 小图标 ──────────────────────────────────────────────────────────
    const ICONS = {
      refresh: [h("path", { key: "a", d: "M13.4 8a5.4 5.4 0 1 1-1.6-3.8" }), h("path", { key: "b", d: "M13.4 2.6v3.2h-3.2" })],
      search: [h("circle", { key: "a", cx: 7, cy: 7, r: 4.2 }), h("path", { key: "b", d: "m10.2 10.2 3.2 3.2" })],
      plus: [h("path", { key: "a", d: "M8 3.2v9.6M3.2 8h9.6" })],
      edit: [h("path", { key: "a", d: "M11.2 2.6 13.4 4.8 6.2 12H4v-2.2z" }), h("path", { key: "b", d: "m9.6 4.2 2.2 2.2" })],
      trash: [h("path", { key: "a", d: "M2.8 4.2h10.4M6 4.2V2.6h4v1.6M4.4 4.2l.5 9h6.2l.5-9" })],
      undo: [h("path", { key: "a", d: "M3.4 6.6A4.7 4.7 0 1 1 4.6 10" }), h("path", { key: "b", d: "M3.2 2.8v3.9h3.9" })],
      send: [h("path", { key: "a", d: "M14 2 7.2 8.8M14 2l-4.4 12L7.2 8.8 2 6.6 14 2" })],
      chevron: [h("path", { key: "a", d: "m4.5 6.2 3.5 3.4 3.5-3.4" })],
      lock: [h("rect", { key: "a", x: 3.2, y: 7, width: 9.6, height: 6.4, rx: 1.6 }), h("path", { key: "b", d: "M5.6 7V5.2a2.4 2.4 0 0 1 4.8 0V7" })],
      users: [h("circle", { key: "a", cx: 6, cy: 6, r: 2.3 }), h("path", { key: "b", d: "M2.4 13.2c0-2 1.6-3.4 3.6-3.4s3.6 1.4 3.6 3.4" }), h("path", { key: "c", d: "M10.4 4.1a2.2 2.2 0 0 1 0 4.2M11.6 9.9c1.3.4 2.2 1.6 2.2 3.1" })],
      layers: [h("path", { key: "a", d: "M8 2.4 14 5.6 8 8.8 2 5.6 8 2.4" }), h("path", { key: "b", d: "m2 8.4 6 3.2 6-3.2M2 11.2l6 3.2 6-3.2" })],
      target: [h("circle", { key: "a", cx: 8, cy: 8, r: 5.2 }), h("circle", { key: "b", cx: 8, cy: 8, r: 2.2 }), h("path", { key: "c", d: "M13.2 2.8 15 1M13.2 2.8h2.2v2.2" })],
      shield: [h("path", { key: "a", d: "M8 1.8 13.2 3.8v4.4c0 2.6-2.1 4.6-5.2 5.8-3.1-1.2-5.2-3.2-5.2-5.8V3.8z" })],
      copy: [h("rect", { key: "a", x: 5.4, y: 5.4, width: 8, height: 8, rx: 1.4 }), h("path", { key: "b", d: "M3.4 10.2V4.2c0-.9.7-1.6 1.6-1.6h5.6" })],
      check: [h("path", { key: "a", d: "m3 8.4 3.2 3.2L13 4.8" })],
      x: [h("path", { key: "a", d: "M4 4l8 8M12 4l-8 8" })],
      alert: [h("path", { key: "a", d: "M8 2.2 14.4 13H1.6z" }), h("path", { key: "b", d: "M8 6.2v3M8 11.2v.2" })],
      info: [h("circle", { key: "a", cx: 8, cy: 8, r: 6.2 }), h("path", { key: "b", d: "M8 7.2v4M8 4.8v.2" })],
      sparkle: [h("path", { key: "a", d: "M8 1.8 9.6 6 13.8 7.6 9.6 9.2 8 13.4 6.4 9.2 2.2 7.6 6.4 6z" }), h("path", { key: "b", d: "M12.6 10.8l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z" })],
      home: [h("path", { key: "a", d: "M2.2 7 8 2.2 13.8 7M3.8 6.2v7.2h8.4V6.2" })],
      minus: [h("path", { key: "a", d: "M3.2 8h9.6" })],
      expand: [h("path", { key: "a", d: "M6 2.6H2.6V6M10 2.6h3.4V6M6 13.4H2.6V10M10 13.4h3.4V10" })],
      inbox: [h("path", { key: "a", d: "M2.2 8.6 4.4 3h7.2l2.2 5.6v3.6H2.2z" }), h("path", { key: "b", d: "M2.2 9.4h3.2l.8 1.4h3.6l.8-1.4h3.2" })],
    };

    function Icon({ name, size = 14 }) {
      return h(
        "svg",
        {
          width: size,
          height: size,
          viewBox: "0 0 16 16",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.5,
          strokeLinecap: "round",
          strokeLinejoin: "round",
          "aria-hidden": "true",
          style: { display: "block", flex: "none" },
        },
        ICONS[name] || ICONS.info,
      );
    }

    /** 鹦鹉螺的螺旋：工作台自己的标识，跟随 currentColor。 */
    function Spiral({ size = 18 }) {
      return h(
        "svg",
        { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true", style: { display: "block" } },
        h("path", {
          d: "M11.4 13.2a1.6 1.6 0 1 1 1.6 1.6 4.6 4.6 0 1 1-4.6-4.6 7.6 7.6 0 1 1 7.6 7.6",
          stroke: "currentColor",
          strokeWidth: 1.6,
          strokeLinecap: "round",
          opacity: 0.95,
        }),
        h("circle", { cx: 13, cy: 11.8, r: 1.1, fill: "currentColor" }),
      );
    }

    // ── 基础组件 ────────────────────────────────────────────────────────
    function Btn(props) {
      const cls = ["nau-btn", props.tone || "", props.size === "sm" ? "sm" : "", props.iconOnly ? "nau-ico" : ""]
        .filter(Boolean)
        .join(" ");
      return h(
        "button",
        {
          type: props.type || "button",
          className: cls,
          onClick: props.onClick,
          disabled: props.disabled,
          title: props.title,
          "aria-label": props.iconOnly ? props.title : undefined,
        },
        props.icon ? h(Icon, { name: props.icon, size: props.size === "sm" ? 12 : 13 }) : null,
        props.iconOnly || props.label === undefined ? null : h("span", null, props.label),
      );
    }

    function Badge({ tone, children }) {
      return h("span", { className: "nau-badge" + (tone ? " " + tone : "") }, children);
    }

    function Chip({ on, children, onClick, title }) {
      return h("button", { type: "button", className: "nau-chip" + (on ? " on" : ""), onClick, title }, children);
    }

    function Section({ title, right, children }) {
      return h(
        "div",
        null,
        h("div", { className: "nau-sec" }, h("span", null, title), h("span", { className: "nau-sec-line" }), right || null),
        children,
      );
    }

    function Empty({ icon, title, hint, action }) {
      return h(
        "div",
        { className: "nau-empty" },
        h("div", { className: "nau-empty-ico" }, icon === "spiral" ? h(Spiral, { size: 34 }) : h(Icon, { name: icon || "info", size: 28 })),
        h("b", null, title),
        hint ? h("span", null, hint) : null,
        action ? h("div", { style: { marginTop: 6 } }, action) : null,
      );
    }

    function Skeleton({ rows = 3 }) {
      const out = [];
      for (let index = 0; index < rows; index += 1) out.push(h("div", { key: index, className: "nau-skel" }));
      return h("div", null, out);
    }

    function fmtAgo(value) {
      const time = new Date(value || Date.now()).getTime();
      if (!Number.isFinite(time)) return "";
      const diff = Date.now() - time;
      if (diff < 60e3) return "刚刚";
      if (diff < 3600e3) return Math.floor(diff / 60e3) + " 分钟前";
      if (diff < 86400e3) return Math.floor(diff / 3600e3) + " 小时前";
      if (diff < 7 * 86400e3) return Math.floor(diff / 86400e3) + " 天前";
      return new Date(time).toLocaleDateString();
    }

    async function copyText(text) {
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (error) {
        // 非安全上下文会拒绝 clipboard API，走下面的兜底
      }
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "true");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        return ok;
      } catch (error) {
        return false;
      }
    }

    const PLAN_TAG_CLASS = {
      "推荐": "recommend",
      "激进": "aggressive",
      "稳妥": "safe",
      "省钱": "cheap",
      "备选": "",
      "折中": "",
    };

    // ── 总览 ────────────────────────────────────────────────────────────
    function OverviewView({ notify, go }) {
      const [state, setState] = react.useState({
        loading: true,
        error: "",
        stats: null,
        rooms: [],
        tasks: [],
        entries: 0,
        pending: 0,
        recent: [],
        failed: {},
      });
      const [working, setWorking] = react.useState(false);
      const [refreshKey, setRefreshKey] = react.useState(0);

      react.useEffect(() => {
        let alive = true;
        (async () => {
          setState((current) => Object.assign({}, current, { loading: true, error: "" }));
          const results = await Promise.allSettled([
            callApi("list", { layer: "all" }),
            callGroups("rooms"),
            callGroups("tasks"),
            callVault("list"),
            callVault("requests"),
          ]);
          if (!alive) return;
          const value = (index) => (results[index].status === "fulfilled" ? results[index].value : null);
          const failures = results.filter((item) => item.status === "rejected");
          const memory = value(0);
          const rooms = value(1);
          const tasks = value(2);
          const vaultList = value(3);
          const requests = value(4);
          const failed = {
            memory: results[0].status === "rejected",
            rooms: results[1].status === "rejected",
            tasks: results[2].status === "rejected",
            vault: results[3].status === "rejected",
            requests: results[4].status === "rejected",
          };
          setState({
            loading: false,
            error: failures.length === results.length ? errorText(failures[0].reason) : "",
            stats: memory ? memory.stats || null : null,
            rooms: rooms && Array.isArray(rooms.rooms) ? rooms.rooms : [],
            tasks: tasks && Array.isArray(tasks.tasks) ? tasks.tasks : [],
            entries: vaultList && Array.isArray(vaultList.entries) ? vaultList.entries.length : 0,
            pending: requests && Array.isArray(requests.requests) ? requests.requests.filter((item) => item.status === "pending").length : 0,
            recent: memory && Array.isArray(memory.items) ? memory.items.slice(0, 3) : [],
            failed,
          });
        })();
        return () => {
          alive = false;
        };
      }, [refreshKey]);

      const consolidate = async () => {
        setWorking(true);
        try {
          const data = await callApi("encode", {}, {});
          notify(`整理完成：新增 ${data.added} 条语义事实，合并 ${data.merged} 条。`, "ok");
          setRefreshKey((key) => key + 1);
        } catch (error) {
          notify("整理失败：" + errorText(error), "err");
        } finally {
          setWorking(false);
        }
      };

      const stats = state.stats;
      const failed = state.failed || {};
      const messageCount = state.rooms.reduce((sum, room) => sum + (Number(room.count) || 0), 0);
      const planSets = state.tasks.reduce((sum, task) => sum + (Number(task.planSets) || 0), 0);

      const tiles = state.loading
        ? null
        : [
            {
              label: "记忆",
              value: failed.memory ? "—" : stats ? stats.total : "—",
              sub: failed.memory ? "读取失败，点刷新重试" : stats ? `语义 ${stats.semantic} · 片段 ${stats.episodic}` : "暂无数据",
            },
            {
              label: "覆盖会话",
              value: failed.memory ? "—" : stats ? stats.sessions : "—",
              sub: failed.memory ? "读取失败" : "跨会话共享同一份记忆",
            },
            {
              label: "群消息",
              value: failed.rooms ? "—" : messageCount,
              sub: failed.rooms ? "读取失败" : `${state.rooms.length} 个房间`,
            },
            {
              label: "任务方案",
              value: failed.tasks ? "—" : planSets,
              sub: failed.tasks ? "读取失败" : `${state.tasks.length} 个任务`,
            },
            {
              label: "协议条目",
              value: failed.vault ? "—" : state.entries,
              sub: failed.vault ? "读取失败" : "AI 读取需要你批准",
            },
            {
              label: "待批申请",
              value: failed.requests ? "—" : state.pending,
              sub: failed.requests ? "读取失败，点刷新重试" : state.pending > 0 ? "点「去处理」批准或拒绝" : "没有挂起的申请",
              warn: !failed.requests && state.pending > 0,
            },
          ];

      return h(
        "div",
        { className: "nau-view" },
        h(
          "div",
          { className: "nau-scroll" },
          h(
            "div",
            { className: "nau-hero" },
            h(
              "div",
              { className: "nau-hero-title" },
              h(Spiral, { size: 15 }),
              "Archivum 工作台",
              h("span", { className: "nau-spacer" }),
              h("span", { className: "nau-local", title: "数据保存在本机 ~/.dsh/archivum" }, "本地数据"),
            ),
            h("div", { className: "nau-hero-sub" }, "跨会话记忆、微聊群、任务方案与秘密协议，都收在这一侧栏里。"),
          ),
          state.error === "" ? null : h("div", { className: "nau-alert" }, state.error),
          state.loading
            ? h("div", { style: { marginTop: 8 } }, h(Skeleton, { rows: 4 }))
            : h("div", { className: "nau-grid", style: { marginTop: 8 } },
                tiles.map((tile) =>
                  h(
                    "div",
                    { key: tile.label, className: "nau-stat" + (tile.warn ? " warn" : "") },
                    h("div", { className: "nau-stat-v" }, tile.value),
                    h("div", { className: "nau-stat-l" }, tile.label),
                    h("div", { className: "nau-stat-s" }, tile.sub),
                  ),
                ),
              ),
          state.loading
            ? null
            : h(Section, {
                title: "快捷操作",
                children: h(
                  "div",
                  { className: "nau-chips" },
                  h(Btn, { icon: "refresh", label: "刷新", size: "sm", onClick: () => setRefreshKey((key) => key + 1) }),
                  h(Btn, { icon: "sparkle", label: "整理语义", size: "sm", tone: "primary", disabled: working, onClick: consolidate }),
                  h(Btn, { icon: "plus", label: "新建协议", size: "sm", onClick: () => go("vault", { openForm: true }) }),
                  h(Btn, { icon: "users", label: "打开微聊群", size: "sm", onClick: () => go("groups") }),
                ),
              }),
          state.pending > 0 && !failed.requests
            ? h(Section, {
                title: "待处理",
                children: h(
                  "div",
                  { className: "nau-req" },
                  h("div", { className: "nau-req-t" }, `${state.pending} 条协议读取申请等你批准`),
                  h("div", { style: { fontSize: 10.5, color: "var(--dsw-alias-label-secondary)", marginTop: 2 } }, "批准后生成 5 分钟有效的一次性令牌。"),
                  h(
                    "div",
                    { className: "nau-actions" },
                    h(Btn, { icon: "shield", label: "去处理", size: "sm", tone: "primary", onClick: () => go("vault") }),
                  ),
                ),
              })
            : null,
          state.loading || state.recent.length === 0
            ? null
            : h(Section, {
                title: "最近记忆",
                right: h(Btn, { label: "查看全部", size: "sm", tone: "ghost", icon: "chevron", onClick: () => go("memory") }),
                children: state.recent.map((item) =>
                  h(
                    "div",
                    { key: item.id, className: "nau-card" },
                    h(
                      "div",
                      { className: "nau-card-h" },
                      h(Badge, { tone: item.layer === "semantic" ? "semantic" : "episodic" }, item.layer === "semantic" ? "语义" : "片段"),
                      h("span", { className: "nau-ellipsis" }, item.kind || "note"),
                      h("span", { className: "nau-spacer" }),
                      h("span", null, fmtAgo(item.updatedAt || item.createdAt)),
                    ),
                    h("div", { className: "nau-text nau-clamp2" }, item.text),
                  ),
                ),
              }),
        ),
      );
    }

    // ── 记忆 ────────────────────────────────────────────────────────────
    function MemoryView({ notify, go }) {
      const [items, setItems] = react.useState([]);
      const [stats, setStats] = react.useState(null);
      const [layer, setLayer] = react.useState("all");
      const [query, setQuery] = react.useState("");
      const [busy, setBusy] = react.useState(true);
      const [error, setError] = react.useState("");
      const [editing, setEditing] = react.useState("");
      const [draft, setDraft] = react.useState("");
      const [confirmId, setConfirmId] = react.useState("");

      const load = react.useCallback(async (nextLayer, nextQuery) => {
        setBusy(true);
        setError("");
        try {
          const data = await callApi("list", { layer: nextLayer, q: nextQuery });
          setItems(Array.isArray(data.items) ? data.items : []);
          setStats(data.stats || null);
        } catch (failure) {
          setError(errorText(failure));
          setItems([]);
        } finally {
          setBusy(false);
        }
      }, []);

      react.useEffect(() => {
        load("all", "");
      }, [load]);

      const applyLayer = (next) => {
        setLayer(next);
        setEditing("");
        load(next, query);
      };

      const submitSearch = (event) => {
        if (event && event.preventDefault) event.preventDefault();
        setEditing("");
        load(layer, query);
      };

      const saveEdit = async (item) => {
        setBusy(true);
        try {
          await callApi("update", {}, { id: item.id, text: draft, tags: item.tags, entities: item.entities });
          setEditing("");
          notify("已保存", "ok");
          await load(layer, query);
        } catch (failure) {
          notify("保存失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const removeItem = async (item) => {
        setBusy(true);
        try {
          await callApi("delete", {}, { id: item.id });
          setConfirmId("");
          notify("已删除", "ok");
          await load(layer, query);
        } catch (failure) {
          notify("删除失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const restoreItem = async (item) => {
        setBusy(true);
        try {
          await callApi("update", {}, { id: item.id, supersede: false });
          notify("已恢复这条记忆", "ok");
          await load(layer, query);
        } catch (failure) {
          notify("恢复失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const consolidate = async () => {
        setBusy(true);
        notify("正在整理最近的片段……");
        try {
          const data = await callApi("encode", {}, {});
          notify(`整理完成：新增 ${data.added} 条语义事实，合并 ${data.merged} 条。`, "ok");
          await load(layer, query);
        } catch (failure) {
          notify("整理失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      let body;
      if (error !== "") {
        body = h(
          "div",
          null,
          h("div", { className: "nau-alert" }, error),
          h("div", { style: { display: "flex", justifyContent: "center" } }, h(Btn, { icon: "refresh", label: "重试", onClick: () => load(layer, query) })),
        );
      } else if (busy && items.length === 0) {
        body = h(Skeleton, { rows: 4 });
      } else if (items.length === 0) {
        body = h(Empty, {
          icon: "spiral",
          title: query === "" ? "还没有记忆" : "没有匹配的记忆",
          hint: query === "" ? "随便聊几句，或让模型调用 memory_save，这里会自动出现。" : "换个关键词，或切回「全部」再看看。",
          action:
            query === ""
              ? h(Btn, { icon: "sparkle", label: "整理最近的片段", size: "sm", disabled: busy, onClick: consolidate })
              : h(Btn, {
                  icon: "x",
                  label: "清空搜索",
                  size: "sm",
                  onClick: () => {
                    setQuery("");
                    load(layer, "");
                  },
                }),
        });
      } else {
        body = items.map((item) => {
          const isEditing = editing === item.id;
          const tags = item.tags || [];
          const entities = item.entities || [];
          return h(
            "div",
            { key: item.id, className: "nau-card" },
            h(
              "div",
              { className: "nau-card-h" },
              h(Badge, { tone: item.layer === "semantic" ? "semantic" : "episodic" }, item.layer === "semantic" ? "语义" : "片段"),
              h("span", { className: "nau-ellipsis" }, item.kind || "note"),
              item.supersededBy ? h(Badge, { tone: "warn" }, "已过时") : null,
              h("span", { className: "nau-spacer" }),
              h("span", { style: { whiteSpace: "nowrap" } }, fmtAgo(item.updatedAt || item.createdAt)),
            ),
            isEditing
              ? h("textarea", { className: "nau-input", value: draft, onChange: (event) => setDraft(event.target.value) })
              : h("div", { className: "nau-text" }, item.text),
            tags.length || entities.length
              ? h(
                  "div",
                  { className: "nau-tags" },
                  tags.map((tag) => h("span", { key: "t-" + tag, className: "nau-tag" }, "#" + tag)),
                  entities.map((entity) => h("span", { key: "e-" + entity, className: "nau-tag" }, "@" + entity)),
                )
              : null,
            h(
              "div",
              { className: "nau-actions" },
              isEditing
                ? [
                    h(Btn, { key: "save", icon: "check", label: "保存", size: "sm", tone: "primary", disabled: busy, onClick: () => saveEdit(item) }),
                    h(Btn, { key: "cancel", label: "取消", size: "sm", onClick: () => setEditing("") }),
                  ]
                : confirmId === item.id
                  ? [
                      h("span", { key: "ask", style: { fontSize: 10.5, color: "var(--dsw-alias-label-secondary)" } }, "确认删除这条记忆？"),
                      h(Btn, { key: "del2", icon: "trash", label: "删除", size: "sm", tone: "danger", disabled: busy, onClick: () => removeItem(item) }),
                      h(Btn, { key: "cancel2", label: "取消", size: "sm", onClick: () => setConfirmId("") }),
                    ]
                  : [
                      h(Btn, {
                        key: "edit",
                        icon: "edit",
                        label: "编辑",
                        size: "sm",
                        onClick: () => {
                          setEditing(item.id);
                          setDraft(item.text);
                        },
                      }),
                      item.supersededBy
                        ? h(Btn, { key: "restore", icon: "undo", label: "恢复", size: "sm", disabled: busy, onClick: () => restoreItem(item) })
                        : null,
                      h(Btn, { key: "del", icon: "trash", label: "删除", size: "sm", tone: "danger", disabled: busy, onClick: () => setConfirmId(item.id) }),
                    ],
            ),
          );
        });
      }

      return h(
        "div",
        { className: "nau-view" },
        h(
          "form",
          { className: "nau-toolbar", onSubmit: submitSearch, role: "search" },
          h(
            "div",
            { className: "nau-search" },
            h("span", { className: "nau-search-ico" }, h(Icon, { name: "search", size: 13 })),
            h("input", {
              className: "nau-input",
              value: query,
              placeholder: "搜索记忆……",
              "aria-label": "搜索记忆",
              onChange: (event) => setQuery(event.target.value),
              onKeyDown: (event) => {
                // 中文输入法选词时的回车不要触发搜索
                if (event.nativeEvent && event.nativeEvent.isComposing) event.preventDefault();
              },
            }),
          ),
          h(Btn, { icon: "refresh", iconOnly: true, title: "刷新", disabled: busy, onClick: () => load(layer, query) }),
        ),
        h(
          "div",
          { className: "nau-toolbar nau-toolbar-wrap" },
          h(
            "div",
            { className: "nau-chips" },
            [
              ["all", "全部"],
              ["semantic", "语义"],
              ["episodic", "片段"],
            ].map(([value, label]) =>
              h(Chip, { key: value, on: layer === value, onClick: () => applyLayer(value) }, label),
            ),
          ),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "sparkle", label: "整理语义", size: "sm", disabled: busy, onClick: consolidate }),
        ),
        h(
          "div",
          { className: "nau-meta" },
          busy
            ? "读取中…"
            : stats === null
              ? ""
              : `共 ${stats.total} 条 · 语义 ${stats.semantic} · 片段 ${stats.episodic} · 覆盖 ${stats.sessions} 个会话`,
        ),
        h("div", { className: "nau-scroll" }, body),
      );
    }

    // ── 微聊群 ──────────────────────────────────────────────────────────
    function GroupsView({ notify }) {
      const [rooms, setRooms] = react.useState([]);
      const [room, setRoom] = react.useState("");
      const [messages, setMessages] = react.useState([]);
      const [intents, setIntents] = react.useState([]);
      const [draft, setDraft] = react.useState("");
      const [busy, setBusy] = react.useState(false);
      const [loading, setLoading] = react.useState(true);
      const [error, setError] = react.useState("");
      const scroller = react.useRef(null);
      const stick = react.useRef(true);
      const activeRoom = react.useRef("");
      const failedOnce = react.useRef(false);

      const loadRooms = react.useCallback(async () => {
        try {
          const data = await callGroups("rooms");
          const next = Array.isArray(data.rooms) ? data.rooms : [];
          setRooms(next);
          setRoom((current) => (current === "" ? (next[0] && next[0].room) || "" : current));
          setError("");
          failedOnce.current = false;
        } catch (error) {
          setError(errorText(error));
          if (!failedOnce.current) {
            failedOnce.current = true;
            notify(errorText(error), "err");
          }
        } finally {
          setLoading(false);
        }
      }, [notify]);

      const loadRoomData = react.useCallback(async (target) => {
        if (!target) return;
        try {
          const [list, board] = await Promise.all([
            callGroups("messages", { room: target }),
            callGroups("intents", { room: target }),
          ]);
          if (activeRoom.current !== target) return;
          setMessages(Array.isArray(list.items) ? list.items : []);
          setIntents(Array.isArray(board.items) ? board.items : []);
          setError("");
        } catch (error) {
          if (activeRoom.current === target) setError(errorText(error));
        }
      }, []);

      react.useEffect(() => {
        loadRooms();
      }, [loadRooms]);

      react.useEffect(() => {
        if (!room) return undefined;
        activeRoom.current = room;
        loadRoomData(room);
        // 房间列表也一起刷新：别的会话新建的房间不用手动刷新就能出现
        const timer = setInterval(() => {
          loadRoomData(room);
          loadRooms();
        }, 3000);
        return () => clearInterval(timer);
      }, [room, loadRoomData, loadRooms]);

      react.useEffect(() => {
        const node = scroller.current;
        if (node && stick.current) node.scrollTop = node.scrollHeight;
      }, [messages]);

      const onScroll = () => {
        const node = scroller.current;
        if (!node) return;
        stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
      };

      const send = async () => {
        const text = draft.trim();
        if (busy || text === "" || room === "") return;
        setBusy(true);
        try {
          await callGroups("send", {}, { room, text });
          setDraft("");
          stick.current = true;
          await loadRoomData(room);
          await loadRooms();
        } catch (error) {
          notify("发送失败：" + errorText(error), "err");
        } finally {
          setBusy(false);
        }
      };

      const rows = messages.map((message) =>
        h(
          "div",
          { key: message.id, className: "nau-msg" + (message.role === "user" ? " mine" : "") },
          h(
            "div",
            { className: "nau-msg-meta" },
            h("span", { style: { fontWeight: 600, color: "var(--dsw-alias-label-primary)" } }, message.author),
            message.kind && message.kind !== "message" ? h("span", null, "· " + message.kind) : null,
            h("span", null, "· " + new Date(message.createdAt || Date.now()).toLocaleTimeString()),
          ),
          h("div", { className: "nau-text" }, message.text),
        ),
      );

      return h(
        "div",
        { className: "nau-view" },
        h(
          "div",
          { className: "nau-toolbar" },
          rooms.length === 0
            ? h("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, "还没有房间：让任意会话调用 group_post 就会出现")
            : h(
                "div",
                { className: "nau-chips nowrap" },
                rooms.map((entry) =>
                  h(
                    Chip,
                    {
                      key: entry.room,
                      on: room === entry.room,
                      onClick: () => {
                        setRoom(entry.room);
                        setMessages([]);
                        stick.current = true;
                      },
                      title: entry.room,
                    },
                    `${entry.room} · ${entry.count}`,
                  ),
                ),
              ),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "refresh", iconOnly: true, title: "刷新", onClick: () => { loadRooms(); loadRoomData(room); } }),
        ),
        intents.length === 0
          ? null
          : h(
              "div",
              { className: "nau-intents" },
              h(Icon, { name: "target", size: 12 }),
              h(
                "div",
                null,
                "在做的：",
                intents.map((item, index) => [
                  index > 0 ? "；" : "",
                  h("b", { key: item.id }, item.author),
                  "：" + item.action + (item.ageMs > 600000 ? "（超时未心跳）" : ""),
                ]),
              ),
            ),
        h(
          "div",
          { className: "nau-scroll nau-msgs", ref: scroller, onScroll },
          error === "" ? null : h("div", { className: "nau-alert" }, error),
          loading
            ? h(Skeleton, { rows: 3 })
            : rows.length === 0
              ? error === ""
                ? h(Empty, {
                    icon: "users",
                    title: room === "" ? "还没有房间" : "这个房间还没有消息",
                    hint: "在同一个工作目录里的会话会自动进同一个房间。",
                    action: h(Btn, { icon: "refresh", label: "刷新房间", size: "sm", onClick: loadRooms }),
                  })
                : null
              : rows,
        ),
        h(
          "div",
          { className: "nau-composer" },
          h("input", {
            className: "nau-input",
            value: draft,
            placeholder: room === "" ? "先选一个房间" : "在群里说点什么……（Enter 发送）",
            "aria-label": "群消息",
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              // 输入法选词时的回车只是上屏，不要当成发送
              if (event.nativeEvent && event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            },
          }),
          h(Btn, { icon: "send", label: "发送", tone: "primary", size: "sm", disabled: busy || room === "", onClick: send }),
        ),
      );
    }

    // ── 任务方案 ────────────────────────────────────────────────────────
    function TasksView({ notify }) {
      const [tasks, setTasks] = react.useState([]);
      const [task, setTask] = react.useState("");
      const [view, setView] = react.useState(null);
      const [open, setOpen] = react.useState(() => new Set());
      const [draft, setDraft] = react.useState("");
      const [busy, setBusy] = react.useState(false);
      const [loading, setLoading] = react.useState(true);
      const [error, setError] = react.useState("");
      const activeTask = react.useRef("");
      const failedOnce = react.useRef(false);

      const loadTasks = react.useCallback(async () => {
        try {
          const data = await callGroups("tasks");
          const next = Array.isArray(data.tasks) ? data.tasks : [];
          setTasks(next);
          setTask((current) => (current === "" ? (next[0] && next[0].task) || "" : current));
          setError("");
          failedOnce.current = false;
        } catch (error) {
          setError(errorText(error));
          if (!failedOnce.current) {
            failedOnce.current = true;
            notify(errorText(error), "err");
          }
        } finally {
          setLoading(false);
        }
      }, [notify]);

      const loadTask = react.useCallback(async (target) => {
        if (!target) return;
        try {
          const data = await callGroups("task", { task: target });
          if (activeTask.current !== target) return;
          setView(data);
          setError("");
        } catch (error) {
          if (activeTask.current === target) setError(errorText(error));
        }
      }, []);

      react.useEffect(() => {
        loadTasks();
      }, [loadTasks]);

      react.useEffect(() => {
        if (!task) return undefined;
        activeTask.current = task;
        loadTask(task);
        const timer = setInterval(() => loadTask(task), 5000);
        return () => clearInterval(timer);
      }, [task, loadTask]);

      const toggle = (key) => {
        setOpen((previous) => {
          const next = new Set(previous);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      };

      const sendDirective = async () => {
        const text = draft.trim();
        if (busy || text === "" || task === "") return;
        setBusy(true);
        try {
          await callGroups("directive", {}, { task, text });
          setDraft("");
          notify("指令已下发，参与的会话会在下一次阅读时看到。", "ok");
          await loadTask(task);
        } catch (error) {
          notify("下发失败：" + errorText(error), "err");
        } finally {
          setBusy(false);
        }
      };

      const body = [];
      for (const verdict of (view && view.verdicts) || []) {
        body.push(
          h(
            "div",
            { key: "verdict-" + verdict.id, className: "nau-card", style: { borderColor: "color-mix(in srgb,var(--dsw-alias-brand-primary) 45%,transparent)" } },
            h("div", { className: "nau-card-h" }, h(Badge, { tone: "semantic" }, "聚合建议")),
            h("div", { className: "nau-text" }, verdict.text),
          ),
        );
      }
      if (!view || (view.plans || []).length === 0) {
        if (error === "") {
          body.push(
            h(Empty, {
              key: "empty",
              icon: "target",
              title: task === "" ? "还没有任务方案" : "这个任务还没有方案",
              hint: "让会话调用 plan_submit 提交恰好三份方案（推荐 / 备选 / 激进 / 稳妥 / 省钱 / 折中）。",
              action: h(Btn, { icon: "refresh", label: "刷新任务", size: "sm", onClick: loadTasks }),
            }),
          );
        }
      } else {
        for (const message of view.plans) {
          body.push(h("div", { key: "author-" + message.id, className: "nau-sec" }, h("span", null, message.author + " 的方案"), h("span", { className: "nau-sec-line" })));
          for (const plan of (message.payload && message.payload.plans) || []) {
            const key = message.id + ":" + plan.index;
            const votes = (view.votes || []).filter(
              (vote) => vote.payload && vote.payload.target === message.author && vote.payload.index === plan.index,
            );
            const expanded = open.has(key);
            body.push(
              h(
                "div",
                { key, className: "nau-card" },
                h(
                  "div",
                  { className: "nau-card-h" },
                  h("span", { className: "nau-plan-tag " + (PLAN_TAG_CLASS[plan.tag] || "") }, plan.tag),
                  h("span", { style: { fontSize: 11.5, fontWeight: 600, color: "var(--dsw-alias-label-primary)" } }, `${plan.index}. ${plan.title}`),
                ),
                h("div", { className: "nau-text" }, plan.summary),
                h(
                  "button",
                  { type: "button", className: "nau-plan-more", "aria-expanded": expanded, onClick: () => toggle(key) },
                  expanded ? "收起 ▲" : "展开 ▼",
                ),
                expanded
                  ? h(
                      "div",
                      { className: "nau-plan-detail" },
                      plan.reason ? h("div", null, h("strong", null, "推荐理由："), plan.reason) : null,
                      (plan.pros || []).length ? h("div", null, h("strong", null, "好处："), plan.pros.join("；")) : null,
                      (plan.cons || []).length ? h("div", null, h("strong", null, "代价："), plan.cons.join("；")) : null,
                      votes.length
                        ? h(
                            "div",
                            null,
                            h("strong", null, "投票："),
                            votes.map((vote) =>
                              h(
                                "div",
                                { key: vote.id, style: { marginTop: 2 } },
                                `${vote.payload && vote.payload.verdict === "oppose" ? "翘板" : "支持"} · ${vote.author}` +
                                  (vote.payload && vote.payload.reason ? `：${vote.payload.reason}` : ""),
                              ),
                            ),
                          )
                        : null,
                    )
                  : null,
              ),
            );
          }
        }
      }
      // 指令区必须独立渲染：给一个还没有方案的任务下达指令时，也要能看到刚下的指令
      if (view && (view.directives || []).length) {
        body.push(h("div", { key: "directives", className: "nau-sec" }, h("span", null, "用户指令"), h("span", { className: "nau-sec-line" })));
        for (const directive of view.directives) {
          body.push(h("div", { key: directive.id, className: "nau-card" }, h("div", { className: "nau-text" }, directive.text)));
        }
      }

      return h(
        "div",
        { className: "nau-view" },
        h(
          "div",
          { className: "nau-toolbar" },
          tasks.length === 0
            ? h("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, "暂无任务")
            : h(
                "div",
                { className: "nau-chips nowrap" },
                tasks.map((entry) =>
                  h(
                    Chip,
                    {
                      key: entry.task,
                      on: task === entry.task,
                      title: entry.task,
                      onClick: () => {
                        setTask(entry.task);
                        setView(null);
                        setOpen(new Set());
                      },
                    },
                    `${entry.task} · ${entry.planSets}`,
                  ),
                ),
              ),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "refresh", iconOnly: true, title: "刷新", onClick: () => { loadTasks(); loadTask(task); } }),
        ),
        h(
          "div",
          { className: "nau-scroll" },
          error === "" ? null : h("div", { className: "nau-alert" }, error),
          loading ? h(Skeleton, { rows: 3 }) : body,
        ),
        h(
          "div",
          { className: "nau-composer" },
          h("input", {
            className: "nau-input",
            value: draft,
            placeholder: task === "" ? "先选一个任务" : "给这个任务下达指令……",
            "aria-label": "任务指令",
            onChange: (event) => setDraft(event.target.value),
            onKeyDown: (event) => {
              if (event.nativeEvent && event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendDirective();
              }
            },
          }),
          h(Btn, { icon: "send", label: "下达指令", tone: "primary", size: "sm", disabled: busy || task === "", onClick: sendDirective }),
        ),
      );
    }

    // ── 秘密协议 ────────────────────────────────────────────────────────
    function VaultView({ notify, intent }) {
      const blankForm = () => ({ id: "", title: "", keys: "", tags: "", summary: "", body: "" });
      const [entries, setEntries] = react.useState([]);
      const [requests, setRequests] = react.useState([]);
      const [openId, setOpenId] = react.useState("");
      const [openBody, setOpenBody] = react.useState("");
      const [form, setForm] = react.useState(intent && intent.openForm ? blankForm() : null);
      const [granted, setGranted] = react.useState(null);
      const [busy, setBusy] = react.useState(false);
      const [loading, setLoading] = react.useState(true);
      const [error, setError] = react.useState("");
      const [confirmId, setConfirmId] = react.useState("");
      const scroller = react.useRef(null);
      const failedOnce = react.useRef(false);

      const load = react.useCallback(async () => {
        try {
          const [list, wanted] = await Promise.all([callVault("list"), callVault("requests")]);
          setEntries(Array.isArray(list.entries) ? list.entries : []);
          setRequests((Array.isArray(wanted.requests) ? wanted.requests : []).filter((item) => item.status === "pending"));
          setError("");
          failedOnce.current = false;
        } catch (failure) {
          setError(errorText(failure));
          // 轮询失败只在第一次提示，避免每 5 秒弹一次
          if (!failedOnce.current) {
            failedOnce.current = true;
            notify(errorText(failure), "err");
          }
        } finally {
          setLoading(false);
        }
      }, [notify]);

      react.useEffect(() => {
        load();
        const timer = setInterval(load, 5000);
        return () => clearInterval(timer);
      }, [load]);

      const toggleOpen = async (entry) => {
        if (openId === entry.id) {
          setOpenId("");
          setOpenBody("");
          return;
        }
        try {
          const data = await callVault("read", { id: entry.id });
          setOpenId(entry.id);
          setOpenBody(data.body || "");
        } catch (failure) {
          notify("读取失败：" + errorText(failure), "err");
        }
      };

      const startEdit = async (entry) => {
        try {
          const data = await callVault("read", { id: entry.id });
          setForm({
            id: entry.id,
            title: entry.title,
            summary: entry.summary || "",
            keys: (entry.keys || []).join(", "),
            tags: (entry.tags || []).join(", "),
            body: data.body || "",
          });
          setConfirmId("");
          // 表单在列表上方，滚回去让用户看到
          if (scroller.current) scroller.current.scrollTop = 0;
        } catch (failure) {
          notify("读取失败：" + errorText(failure), "err");
        }
      };

      const saveForm = async () => {
        if (!form) return;
        if (String(form.title || "").trim() === "") {
          notify("标题不能为空", "err");
          return;
        }
        if (!form.id && String(form.body || "").trim() === "") {
          notify("新建协议需要正文；只存标题的话没法给 AI 读。", "err");
          return;
        }
        setBusy(true);
        try {
          await callVault("save", {}, {
            id: form.id || undefined,
            title: form.title,
            summary: form.summary,
            tags: String(form.tags || "").split(/[,，\s]+/).filter(Boolean),
            keys: String(form.keys || "").split(/[,，\s]+/).filter(Boolean),
            body: form.body,
          });
          setForm(null);
          notify("已保存", "ok");
          await load();
        } catch (failure) {
          notify("保存失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const removeEntry = async (entry) => {
        setBusy(true);
        try {
          await callVault("delete", {}, { id: entry.id });
          setOpenId("");
          setConfirmId("");
          notify("已删除", "ok");
          await load();
        } catch (failure) {
          notify("删除失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const decide = async (request, approve) => {
        setBusy(true);
        try {
          const data = await callVault(approve ? "approve" : "deny", {}, { requestId: request.id });
          if (approve) {
            setGranted({ title: request.title, token: data.token });
            notify("已批准，记得把一次性令牌给会话。", "ok");
          } else {
            notify("已拒绝该申请", "ok");
          }
          await load();
        } catch (failure) {
          notify("处理失败：" + errorText(failure), "err");
        } finally {
          setBusy(false);
        }
      };

      const copyToken = async () => {
        if (!granted) return;
        const ok = await copyText(granted.token);
        notify(ok ? "令牌已复制" : "复制失败，请手动选中令牌文本", ok ? "ok" : "err");
      };

      const parts = [];
      parts.push(
        h(
          "div",
          { key: "secure", className: "nau-secure" },
          h(Icon, { name: "lock", size: 12 }),
          h("span", null, "本机未加密：正文靠权限闸门保护，同机其他程序仍可能读到。"),
        ),
      );

      if (error !== "") {
        parts.push(
          h(
            "div",
            { key: "err", className: "nau-alert" },
            error,
          ),
        );
      }

      if (form) {
        parts.push(
          h(
            "div",
            { key: "form", className: "nau-card" },
            h("div", { className: "nau-card-h" }, h(Badge, { tone: "semantic" }, form.id ? "编辑协议" : "新建协议")),
            h("input", {
              className: "nau-input",
              placeholder: "标题",
              "aria-label": "协议标题",
              value: form.title,
              onChange: (event) => setForm(Object.assign({}, form, { title: event.target.value })),
            }),
            h("input", {
              className: "nau-input",
              style: { marginTop: 4 },
              placeholder: "提醒关键词（逗号分隔）",
              "aria-label": "提醒关键词",
              value: form.keys,
              onChange: (event) => setForm(Object.assign({}, form, { keys: event.target.value })),
            }),
            h("input", {
              className: "nau-input",
              style: { marginTop: 4 },
              placeholder: "标签（逗号分隔，可留空）",
              "aria-label": "标签",
              value: form.tags,
              onChange: (event) => setForm(Object.assign({}, form, { tags: event.target.value })),
            }),
            h("input", {
              className: "nau-input",
              style: { marginTop: 4 },
              placeholder: "摘要（会显示在索引里）",
              "aria-label": "摘要",
              value: form.summary,
              onChange: (event) => setForm(Object.assign({}, form, { summary: event.target.value })),
            }),
            h("textarea", {
              className: "nau-input",
              style: { marginTop: 4 },
              placeholder: "正文（AI 只有在你批准后才能看到）",
              "aria-label": "协议正文",
              value: form.body,
              onChange: (event) => setForm(Object.assign({}, form, { body: event.target.value })),
            }),
            h(
              "div",
              { className: "nau-actions" },
              h(Btn, { icon: "check", label: "保存", size: "sm", tone: "primary", disabled: busy, onClick: saveForm }),
              h(Btn, { label: "取消", size: "sm", onClick: () => setForm(null) }),
            ),
          ),
        );
      }

      if (granted) {
        parts.push(
          h(
            "div",
            { key: "granted", className: "nau-token" },
            h("div", { style: { fontWeight: 600 } }, `一次性令牌 · ${granted.title}`),
            h("div", { style: { color: "var(--dsw-alias-label-secondary)", marginTop: 1 } }, "5 分钟内有效，只能用一次。"),
            h("code", { className: "nau-code" }, granted.token),
            h(
              "div",
              { className: "nau-actions" },
              h(Btn, { icon: "copy", label: "复制令牌", size: "sm", tone: "primary", onClick: copyToken }),
              h(Btn, { icon: "x", label: "收起", size: "sm", onClick: () => setGranted(null) }),
            ),
          ),
        );
      }

      for (const request of requests) {
        parts.push(
          h(
            "div",
            { key: "req-" + request.id, className: "nau-req" },
            h("div", { className: "nau-req-t" }, `申请读取：${request.title}`),
            h("div", { style: { fontSize: 10.5, color: "var(--dsw-alias-label-secondary)", marginTop: 2 } }, `${request.author}：${request.reason || "（未写理由）"}`),
            h(
              "div",
              { className: "nau-actions" },
              h(Btn, { icon: "check", label: "批准", size: "sm", tone: "primary", disabled: busy, onClick: () => decide(request, true) }),
              h(Btn, { icon: "x", label: "拒绝", size: "sm", disabled: busy, onClick: () => decide(request, false) }),
            ),
          ),
        );
      }

      if (loading) {
        parts.push(h(Skeleton, { key: "skel", rows: 3 }));
      } else if (entries.length === 0 && error === "") {
        parts.push(
          h(Empty, {
            key: "empty",
            icon: "lock",
            title: "还没有协议",
            hint: "把重要结论存进来：AI 只能看到索引，读取正文必须先向你申请。",
            action: h(Btn, { icon: "plus", label: "新建协议", size: "sm", tone: "primary", onClick: () => setForm(blankForm()) }),
          }),
        );
      } else {
        for (const entry of entries) {
          const confirming = confirmId === entry.id;
          parts.push(
            h(
              "div",
              { key: entry.id, className: "nau-card" },
              h(
                "div",
                { className: "nau-card-h" },
                h("span", { style: { fontSize: 11.5, fontWeight: 600, color: "var(--dsw-alias-label-primary)", overflowWrap: "anywhere" } }, entry.title),
                h("span", { className: "nau-spacer" }),
                h("span", { style: { fontSize: 10, opacity: 0.55 } }, entry.id),
              ),
              entry.summary ? h("div", { className: "nau-text", style: { color: "var(--dsw-alias-label-secondary)", fontSize: 11.5 } }, entry.summary) : null,
              (entry.keys || []).length || (entry.tags || []).length
                ? h(
                    "div",
                    { className: "nau-tags" },
                    (entry.keys || []).map((key) => h("span", { key: "k-" + key, className: "nau-tag" }, "🔑 " + key)),
                    (entry.tags || []).map((tag) => h("span", { key: "t-" + tag, className: "nau-tag" }, "#" + tag)),
                  )
                : null,
              openId === entry.id ? h("div", { className: "nau-card flat", style: { marginTop: 6, marginBottom: 0 } }, h("div", { className: "nau-text" }, openBody)) : null,
              confirming
                ? h(
                    "div",
                    { className: "nau-actions" },
                    h("span", { style: { fontSize: 10.5, color: "var(--dsw-alias-label-secondary)" } }, "确认删除这条协议？"),
                    h(Btn, { icon: "trash", label: "删除", size: "sm", tone: "danger", disabled: busy, onClick: () => removeEntry(entry) }),
                    h(Btn, { label: "取消", size: "sm", onClick: () => setConfirmId("") }),
                  )
                : h(
                    "div",
                    { className: "nau-actions" },
                    h(Btn, { icon: "chevron", label: openId === entry.id ? "收起" : "展开正文", size: "sm", onClick: () => toggleOpen(entry) }),
                    h(Btn, { icon: "edit", label: "编辑", size: "sm", onClick: () => startEdit(entry) }),
                    h(Btn, { icon: "trash", label: "删除", size: "sm", tone: "danger", disabled: busy, onClick: () => setConfirmId(entry.id) }),
                  ),
            ),
          );
        }
      }

      return h(
        "div",
        { className: "nau-view" },
        h(
          "div",
          { className: "nau-toolbar" },
          h("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, requests.length > 0 ? `${requests.length} 条申请待处理` : "只有你能写，AI 读前需批准"),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "refresh", iconOnly: true, title: "刷新", onClick: load }),
          h(Btn, { icon: "plus", label: "新建协议", size: "sm", tone: "primary", onClick: () => setForm(blankForm()) }),
        ),
        h("div", { className: "nau-scroll", ref: scroller }, parts),
      );
    }

    // ── 工作台 ──────────────────────────────────────────────────────────
    const VIEWS = {
      overview: OverviewView,
      memory: MemoryView,
      groups: GroupsView,
      tasks: TasksView,
      vault: VaultView,
    };

    function Head() {
      return h(
        "div",
        { className: "nau-head" },
        h("div", { className: "nau-logo" }, h(Spiral, { size: 17 })),
        h(
          "div",
          { style: { minWidth: 0, flex: 1 } },
          h("div", { className: "nau-name" }, "Archivum", h("span", { className: "nau-ver" }, "v" + VERSION)),
          h("div", { className: "nau-sub" }, "DSH 学习层 · 越用越熟练"),
        ),
        h("span", { className: "nau-local", title: "数据保存在本机 ~/.dsh/archivum" }, "本机"),
      );
    }

    function Workbench({ initialView, inWindow, useSessions }) {
      const [route, setRoute] = react.useState({ view: initialView || "overview", intent: null, nonce: 0 });
      const [toast, setToast] = react.useState(null);
      const timer = react.useRef(null);

      const notify = react.useCallback((text, tone) => {
        setToast({ text: String(text), tone: tone || "info" });
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setToast(null), 4200);
      }, []);

      react.useEffect(
        () => () => {
          if (timer.current) clearTimeout(timer.current);
        },
        [],
      );

      const go = react.useCallback((view, intent) => {
        setRoute((current) => ({ view, intent: intent || null, nonce: current.nonce + 1 }));
      }, []);

      const View = route.view === "sessions" ? SessionsHost : VIEWS[route.view] || OverviewView;

      return h(
        "div",
        { className: "nau-root" },
        inWindow ? null : h(Head, null),
        h(
          "nav",
          { className: "nau-nav", "aria-label": "Archivum 视图" },
          NAV.map((item) =>
            h(
              "button",
              {
                key: item.id,
                type: "button",
                className: "nau-tab" + (route.view === item.id ? " on" : ""),
                "aria-current": route.view === item.id ? "page" : undefined,
                onClick: () => go(item.id),
              },
              item.label,
            ),
          ),
        ),
        h("div", { className: "nau-body" }, h(View, { key: route.view + ":" + route.nonce, notify, go, intent: route.intent, useSessions })),
        toast
          ? h(
              "div",
              {
                className: "nau-toast" + (toast.tone === "err" ? " err" : toast.tone === "ok" ? " ok" : ""),
                role: toast.tone === "err" ? "alert" : "status",
              },
              h(Icon, { name: toast.tone === "err" ? "alert" : toast.tone === "ok" ? "check" : "info", size: 13 }),
              h("span", null, toast.text),
              h(
                "button",
                { className: "nau-toast-x", type: "button", title: "关闭提示", "aria-label": "关闭提示", onClick: () => setToast(null) },
                h(Icon, { name: "x", size: 12 }),
              ),
            )
          : null,
      );
    }

    // ── 工作台浮窗的开关状态 ────────────────────────────────────────────
    // 侧栏只留一个「打开」按钮；窗口本体注册在根级 shell.overlay 上，
    // 打开状态用这个很小的订阅表在两个组件之间同步。
    const winState = { open: false, listeners: new Set() };

    function setWinOpen(value) {
      if (winState.open === value) return;
      winState.open = value;
      winState.listeners.forEach((listener) => {
        try {
          listener();
        } catch (error) {}
      });
    }

    function useWinOpen() {
      const [open, setOpen] = react.useState(winState.open);
      react.useEffect(() => {
        const listener = () => setOpen(winState.open);
        winState.listeners.add(listener);
        listener();
        return () => {
          winState.listeners.delete(listener);
        };
      }, []);
      return open;
    }

    /** 由 apply 注入，会话视图用它把会话切到主窗口。 */
    let workspaceApi = null;

    // ── 侧栏入口 ────────────────────────────────────────────────────────
    function Launcher() {
      const open = useWinOpen();
      const [stats, setStats] = react.useState(null);

      react.useEffect(() => {
        let alive = true;
        (async () => {
          const results = await Promise.allSettled([callApi("list", { layer: "all" }), callGroups("rooms"), callVault("requests")]);
          if (!alive) return;
          const memory = results[0].status === "fulfilled" ? results[0].value : null;
          const rooms = results[1].status === "fulfilled" ? results[1].value : null;
          const requests = results[2].status === "fulfilled" ? results[2].value : null;
          setStats({
            total: memory && memory.stats ? memory.stats.total : "—",
            sessions: memory && memory.stats ? memory.stats.sessions : "—",
            rooms: rooms && Array.isArray(rooms.rooms) ? rooms.rooms.length : "—",
            pending: requests && Array.isArray(requests.requests) ? requests.requests.filter((item) => item.status === "pending").length : "—",
          });
        })();
        return () => {
          alive = false;
        };
      }, []);

      const tiles = stats || { total: "…", sessions: "…", rooms: "…", pending: "…" };

      return h(
        "div",
        { className: "nau-launch" },
        h(
          "div",
          { className: "nau-launch-hero" },
          h("div", { className: "nau-launch-logo" }, h(Spiral, { size: 26 })),
          h("div", { className: "nau-launch-title" }, "Archivum 工作台"),
          h("div", { className: "nau-launch-sub" }, "记忆、会话、微聊群、任务方案与秘密协议，收在一个独立窗口里。"),
          h(
            "div",
            { className: "nau-launch-stats" },
            h("div", { className: "nau-stat" }, h("div", { className: "nau-stat-v" }, tiles.total), h("div", { className: "nau-stat-l" }, "记忆")),
            h("div", { className: "nau-stat" }, h("div", { className: "nau-stat-v" }, tiles.sessions), h("div", { className: "nau-stat-l" }, "覆盖会话")),
            h("div", { className: "nau-stat" }, h("div", { className: "nau-stat-v" }, tiles.pending), h("div", { className: "nau-stat-l" }, "待批申请")),
          ),
          h(
            "div",
            { className: "nau-launch-open" },
            h(Btn, {
              icon: open ? "check" : "expand",
              label: open ? "工作台已打开" : "打开工作台",
              tone: "primary",
              onClick: () => setWinOpen(true),
            }),
          ),
          h("div", { className: "nau-launch-foot" }, "窗口浮在 DSH 上方、不占满屏；拖动标题栏可移动，关闭后从这里再打开。"),
        ),
      );
    }

    // ── 会话（取宿主会话快照）─────────────────────────────────────────
    function SessionsView({ snapshot, go }) {
      const byId = (snapshot && snapshot.byId) || {};
      const order = snapshot && (Array.isArray(snapshot.order) ? snapshot.order : Array.isArray(snapshot.ids) ? snapshot.ids : null);
      const ids = order || Object.keys(byId);
      const rows = ids
        .map((id) => byId[id] || { id })
        .filter((row) => row && (row.id || row.sessionId))
        .sort((left, right) => (Number(right.updatedAt) || 0) - (Number(left.updatedAt) || 0));

      const list =
        rows.length === 0
          ? h(Empty, {
              icon: "inbox",
              title: "还没有会话",
              hint: "这里列出 DSH 当前的会话；新建一个会话后会自动出现。",
              action: h(Btn, { icon: "plus", label: "去总览", size: "sm", onClick: () => go("overview") }),
            })
          : rows.map((row) => {
              const id = String(row.id || row.sessionId || "");
              const title = row.title || row.name || "会话 " + id.slice(-8);
              const origin = row.origin === "subagent" ? "子代理" : "主会话";
              return h(
                "div",
                { key: id, className: "nau-sess" },
                h(
                  "div",
                  { className: "nau-sess-main" },
                  h("div", { className: "nau-sess-title" }, title),
                  h("div", { className: "nau-sess-id" }, origin + " · " + id),
                ),
                h(Btn, {
                  label: "打开",
                  size: "sm",
                  disabled: workspaceApi === null,
                  onClick: () => {
                    try {
                      if (workspaceApi !== null) workspaceApi.openSession(id);
                    } catch (error) {
                      // 会话已经归档或不可打开时保持窗口不动
                    }
                  },
                }),
              );
            });

      return h(
        "div",
        { className: "nau-view" },
        h(
          "div",
          { className: "nau-toolbar" },
          h("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, `共 ${rows.length} 个会话 · 点「打开」切到主窗口`),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "home", label: "回总览", size: "sm", onClick: () => go("overview") }),
        ),
        h("div", { className: "nau-scroll" }, list),
      );
    }

    function SessionsGate(props) {
      const snapshot = props.useSessions((state) => state);
      return h(SessionsView, { snapshot, go: props.go });
    }

    function SessionsHost(props) {
      if (typeof props.useSessions !== "function") {
        return h(Empty, { icon: "inbox", title: "会话列表只在工作台窗口里可用", hint: "从侧栏点「打开工作台」，在窗口里切到「会话」。" });
      }
      return h(SessionsGate, props);
    }

    // ── 工作台窗口 ──────────────────────────────────────────────────────
    function WorkbenchWindow({ useSessions }) {
      const open = useWinOpen();
      const [pos, setPos] = react.useState(null);
      const [maxed, setMaxed] = react.useState(false);
      const drag = react.useRef(null);
      const panel = react.useRef(null);

      react.useEffect(() => {
        if (!open) return undefined;
        const onKey = (event) => {
          if (event.key !== "Escape") return;
          const target = event.target;
          if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
          setWinOpen(false);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, [open]);

      if (!open) return null;

      const startDrag = (event) => {
        if (event.button !== 0 || maxed) return;
        // 标题栏上的按钮不触发拖动，否则指针捕获会吞掉点击
        if (event.target && typeof event.target.closest === "function" && event.target.closest("button") !== null) return;
        const box = panel.current ? panel.current.getBoundingClientRect() : null;
        if (box === null) return;
        drag.current = { dx: event.clientX - box.left, dy: event.clientY - box.top };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch (error) {}
      };

      const moveDrag = (event) => {
        if (drag.current === null) return;
        const left = Math.max(8, Math.min(event.clientX - drag.current.dx, window.innerWidth - 120));
        const top = Math.max(8, Math.min(event.clientY - drag.current.dy, window.innerHeight - 48));
        setPos({ left, top });
      };

      const endDrag = () => {
        drag.current = null;
      };

      const className = "nau-win" + (maxed ? " maxed" : pos === null ? " centered" : " dragged");
      const style = !maxed && pos !== null ? { left: pos.left, top: pos.top } : undefined;

      return h(
        "div",
        { className, style, ref: panel, role: "dialog", "aria-label": "Archivum 工作台" },
        h(
          "div",
          {
            className: "nau-win-bar",
            onPointerDown: startDrag,
            onPointerMove: moveDrag,
            onPointerUp: endDrag,
            onPointerCancel: endDrag,
          },
          h("div", { className: "nau-logo" }, h(Spiral, { size: 16 })),
          h(
            "div",
            { style: { minWidth: 0 } },
            h("div", { className: "nau-win-title" }, "Archivum 工作台"),
            h("div", { className: "nau-win-sub" }, "记忆 · 会话 · 群聊 · 方案 · 协议"),
          ),
          h("span", { className: "nau-spacer" }),
          h(Btn, { icon: "expand", iconOnly: true, title: maxed ? "还原窗口" : "最大化", onClick: () => setMaxed(!maxed) }),
          h(Btn, { icon: "minus", iconOnly: true, title: "收起（侧栏按钮可再打开）", onClick: () => setWinOpen(false) }),
          h(Btn, { icon: "x", iconOnly: true, title: "关闭", onClick: () => setWinOpen(false) }),
        ),
        h("div", { className: "nau-win-body" }, h(Workbench, { initialView: "overview", inWindow: true, useSessions })),
      );
    }

    function MemoryBody() {
      return h(Launcher, null);
    }

    function GroupBody() {
      return h(Launcher, null);
    }

    function TaskBody() {
      return h(Launcher, null);
    }

    function VaultBody() {
      return h(Launcher, null);
    }

    function MemoryTitle() {
      return "Archivum";
    }

    function GroupTitle() {
      return "Archivum";
    }

    function TaskTitle() {
      return "Archivum";
    }

    function VaultTitle() {
      return "Archivum";
    }

    const PKG2 = "dsh-archivum/groups";
    const KIND2 = "sharedgroups";
    const PKG3 = "dsh-archivum/tasks";
    const KIND3 = "sharedtasks";
    const PKG4 = "dsh-archivum/vault";
    const KIND4 = "sharedvault";
    /** 把工作台的样式表挂到页面，插件卸载时一起摘掉。 */
    function installStyle() {
      if (typeof document === "undefined") return () => {};
      const head = document.head || document.documentElement;
      // 热更新时旧样式可能还在页面上：先摘掉旧的，再由本次注册独占新节点，
      // 这样旧实例稍后的清理只会移除它自己那个已摘下的节点。
      const existing = document.getElementById(STYLE_ID);
      if (existing !== null && existing.parentNode) existing.parentNode.removeChild(existing);
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS_TEXT;
      head.appendChild(style);
      return () => {
        if (style.parentNode) style.parentNode.removeChild(style);
      };
    }

    function apply(ctx) {
      try { void fetch("/dsh-archivum/boot-probe?stage=apply").catch(() => {}); } catch {}
      workspaceApi = ctx.uiWorkspace || null;
      ctx.effect(installStyle, "archivum: 工作台样式");

      const registerTab = (id, kind, guide) =>
        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register(
              guide === null
                ? { id, kind, priority: "builtin", title: () => "Archivum" }
                : {
                    id,
                    kind,
                    priority: "builtin",
                    title: () => "Archivum",
                    guide: [
                      {
                        order: 70,
                        title: () => "Archivum",
                        description: () => "打开 Archivum 工作台窗口：记忆、会话、群聊、方案、协议",
                      },
                    ],
                  },
            ),
          "archivum: 标签类型 " + id,
        );

      const registerBody = (id, body) => {
        ctx.effect(
          () => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: id }, body)),
          "archivum: 面板内容 " + id,
        );
        ctx.effect(
          () =>
            ctx.slots.inject("sidebar.right.pane.tab.title", () =>
              ctx.slots.register({ name: "sidebar.right.pane.tab.title", key: id }, () => "Archivum"),
            ),
          "archivum: 面板标题 " + id,
        );
      };

      // 只保留一个入口：点侧栏的 Archivum，看到的是「打开工作台」开关。
      // 旧的三个 kind 仍然注册（内容也是同一个开关），避免升级后旧标签页变成空面板。
      registerTab(PKG, KIND, true);
      registerBody(PKG, MemoryBody);
      registerTab(PKG2, KIND2, null);
      registerBody(PKG2, GroupBody);
      registerTab(PKG3, KIND3, null);
      registerBody(PKG3, TaskBody);
      registerTab(PKG4, KIND4, null);
      registerBody(PKG4, VaultBody);

      // 真正的「新页面」：根级浮层里的工作台窗口，不占满屏、可拖动。
      ctx.effect(
        () =>
          ctx.slots.inject("shell.overlay", () =>
            ctx.slots.register({ name: "shell.overlay", id: "archivum.workbench", order: 40 }, WorkbenchWindow),
          ),
        "archivum: 工作台窗口",
      );
    }

    exports.apply = apply;
    exports.inject = ["slots", "sidebarRightTabs", "uiWorkspace"];
    return module.exports;
  },
});
