"use strict";
const byId = (id) => document.getElementById(id);
const key = byId("key");
const call = byId("call");
const statusText = byId("message");
const start = byId("start");
const form = byId("connect");
const actions = byId("actions");
const report = byId("report");
const withdraw = byId("withdraw");
// The optional developer check stays outside of the consumer call and report.
const deliveryCheck = location.hash === "#delivery";
let fieldReady = false;
if (deliveryCheck) byId("intro").textContent = "本页仅核对本次报告，不保存报告内容。";
const again = byId("again");
const reset = byId("reset");
const clear = byId("clear");
const sdkUrl = "https://open.wuwangwo.top/sdk/h5/1.0.3/sdk.js";
// Website key stays in memory only. A new visit always needs a fresh key.
let reconnect;
let client,
  busy = false,
  leaving = false;
byId("origin").textContent = location.host;
for (let index = 0; index < 67; index++) {
  const bar = document.createElementNS("http://www.w3.org/2000/svg", "path");
  const x = index - 33;
  const a = Math.exp(-Math.pow(x / 17, 2));
  const h = 1 + a * (10 + 29 * Math.cos(x / 3) ** 2);
  bar.setAttribute("d", "M" + (200 + 6 * x) + " " + (46 - h) + "v" + 2 * h);
  bar.setAttribute("opacity", String(0.14 + 0.83 * a));
  byId("bars").append(bar);
}
const messages = {
  KEY_DISABLED: "网页 Key 已停用，请检查开放平台设置。",
  H5_DISABLED: "该账号尚未开通 H5 通话。",
  ORIGIN_DENIED: "授权被拒绝。请检查账号准入、网页 Key 和页面底部的来源。",
  CAPABILITY_DENIED: "当前 Key 未开通此项能力。",
  SESSION_EXPIRED: "本次授权已过期，请重新连接。",
  UNSUPPORTED_ENV: "请使用浏览器打开独立的 HTTPS 页面。",
  MIC_DENIED: "请在浏览器中允许麦克风权限，再重新进入。",
  LIMIT_REACHED: "已达到使用上限，请稍后再试。",
  NETWORK: "连接未完成，请检查网络及平台对当前来源的放行状态。",
  REPORT_ACCESS_REVOKED: "本次报告的授权已撤回。",
  BUSY: "上一项操作仍在处理中，请稍后再试。",
};
function say(message, error = false) {
  statusText.textContent = message;
  statusText.classList.toggle("error", error);
}
function sync() {
  key.disabled =
    clear.disabled =
    again.disabled =
    report.disabled =
    withdraw.disabled =
    reset.disabled =
      busy;
  start.disabled = busy || !key.value.trim();
  start.textContent = busy ? "正在连接…" : deliveryCheck ? "连接" : "进入语音通话";
  again.textContent = fieldReady ? "进入语音通话" : "再次进入通话";
  clear.hidden = !key.value.length;
  form.hidden = Boolean(client || reconnect);
  actions.hidden = !form.hidden;
}
function showHost() {
  document.body.classList.remove("in-call");
  call.classList.remove("field");
  fieldReady = false;
  call.hidden = true;
  busy = false;
  sync();
}
function explain(error) {
  say(
    messages[error?.code] || "本次操作未完成，请核对网页 Key 和通话设置。",
    true,
  );
}
function loadSdk() {
  if (window.Shouyi) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = sdkUrl;
    script.crossOrigin = "anonymous";
    script.referrerPolicy = "no-referrer";
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject({ code: "NETWORK" });
    };
    document.head.append(script);
  });
}
async function disconnect() {
  reconnect = undefined;
  const old = client;
  client = undefined;
  clearReceipt();
  key.value = "";
  report.hidden = true;
  again.hidden = false;
  await old?.destroy().catch(() => {});
  if (!leaving) {
    showHost();
    say("");
    key.focus();
  }
}
function clearReceipt() {
  withdraw.hidden = true;
  withdraw.onclick = null;
  byId("receipt").hidden = true;
  for (const name of ["summary", "delivery", "comparison"])
    byId(name).textContent = "";
}
function bindReceipt(instance) {
  let callId,
    grant,
    count = 0;
  const current = () => !leaving && instance === client;
  const show = (id, text) => {
    if (current()) byId(id).textContent = text;
  };
  instance.on("callCreated", (event) => {
    if (!current()) return;
    clearReceipt();
    callId = event.callId;
    grant = undefined;
    count = 0;
    byId("receipt").hidden = false;
    show("summary", "已创建通话");
    show("delivery", "未收到报告副本");
  });
  instance.on("reportState", (event) => {
    if (!current() || !callId) return;
    const labels = {
      AVAILABLE: "报告已生成",
      PROCESSING: "报告正在生成",
      UNAVAILABLE: "本次未生成报告",
    };
    show("summary", labels[event.state] || "正在核对报告状态");
  });
  instance.on("archiveAccess", (event) => {
    if (!current() || event.callId !== callId) return;
    if (grant && event.accessEpoch <= grant.accessEpoch) return;
    grant = event;
    count = 0;
    withdraw.hidden = !event.granted;
    withdraw.onclick = async () => {
      if (!current() || busy || grant !== event || !event.granted) return;
      busy = true;
      sync();
      try {
        await instance.revokeConsent({ callId, purpose: "ARCHIVE" });
        if (current()) say("已停止分享本次报告。");
      } catch (error) {
        if (current()) explain(error);
      } finally {
        busy = false;
        sync();
      }
    };
    show(
      "delivery",
      event.granted ? "已授权，等待结果回传" : "当前无副本交付授权",
    );
    show("comparison", "");
  });
  instance.on("reportResult", async (snapshot) => {
    if (
      !current() ||
      !grant?.granted ||
      snapshot.callId !== callId ||
      grant.accessEpoch !== snapshot.accessEpoch ||
      grant.version !== snapshot.archiveConsentVersion
    )
      return;
    const accepted = grant;
    count += 1;
    show("delivery", "已收到报告副本 · 回传 " + count + " 次");
    if (count > 1) {
      show("comparison", "同一授权下收到重复回传，请核对。");
      return;
    }
    show("comparison", "正在按通话 ID 核对…");
    try {
      const read = await instance.getReportResult({ callId });
      if (!current() || accepted !== grant || count !== 1) return;
      const same =
        read.status === "AVAILABLE" &&
        read.callId === callId &&
        read.archiveConsentVersion === accepted.version &&
        read.accessEpoch === accepted.accessEpoch &&
        snapshot.report &&
        JSON.stringify(read) === JSON.stringify(snapshot);
      show(
        "comparison",
        same ? "按通话 ID 查询与回传内容一致" : "本次查询与回传内容不一致",
      );
    } catch {
      if (current() && accepted === grant && count === 1)
        show("comparison", "未能完成本次查询核对");
    }
  });
  instance.on("closed", (event) => {
    if (!current() || event.reason !== "EXPIRED") return;
    grant = undefined;
    callId = undefined;
    clearReceipt();
  });
}
function bind(instance) {
  bindReceipt(instance);
  let ready = false;
  instance.on("callState", ({ state }) => {
    ready = state === "READY";
  });
  instance.on("closed", (event) => {
    if (instance !== client || leaving) return;
    const expired = event.reason === "EXPIRED";
    if (expired) {
      if (busy) return; // The caller handles an expiry during openCall.
      if (ready && !document.hidden) {
        void openView("call", true);
        return;
      }
      client = undefined;
      void instance.destroy().catch(() => {});
    }
    ready = false;
    report.hidden = !event.canOpenReport || !(event.replayUntilMs > Date.now());
    again.hidden = event.reason === "RECOVERY_REQUIRED";
    showHost();
    say(again.hidden ? "请断开连接并重新验证。" : "已返回测试页。");
  });
  instance.on("error", (error) => {
    if (instance !== client || leaving) return;
    if (["KEY_DISABLED", "H5_DISABLED", "ORIGIN_DENIED"].includes(error.code)) {
      void disconnect().then(() => explain(error));
      return;
    }
    // Older cached frames may still signal that a fresh handoff is required.
    if (ready && error.code === "SESSION_WINDOW_TOO_SHORT") {
      void openView("call", true);
      return;
    }
    explain(error);
  });
}
async function mount() {
  const old = client;
  client = undefined;
  if (old) {
    clearReceipt();
    report.hidden = true;
    call.hidden = true;
    document.body.classList.remove("in-call");
    await old.destroy();
  }
  if (leaving) return;
  await loadSdk();
  if (leaving) return;
  const apiKey = key.value.trim();
  const create = reconnect || (() => window.Shouyi.init({ apiKey, container: call }));
  const instance = await create();
  if (leaving) {
    await instance.destroy();
    return;
  }
  reconnect = create;
  key.value = "";
  client = instance;
  bind(instance);
}
async function openView(view, renew = false) {
  if (busy || leaving) return;
  busy = true;
  sync();
  say("正在初始化语音服务…");
  try {
    const reused = Boolean(client) && !renew;
    if (!client || renew) await mount();
    if (leaving) return;
    if (view === "call" && deliveryCheck && !fieldReady &&
        client.capabilities.includes("report.result") && client.capabilities.includes("report.view")) {
      await client.prepareReportSharing();
      if (leaving) return;
      fieldReady = true;
      call.classList.add("field");
      call.hidden = false;
      busy = false;
      sync();
      say("");
      return;
    }
    if (view === "report") await client.openReport();
    else {
      report.hidden = true;
      try {
        await client.openCall();
      } catch (error) {
        if (
          !reused ||
          !["SESSION_WINDOW_TOO_SHORT", "SESSION_EXPIRED"].includes(error?.code)
        ) throw error;
        // Only reopen the consent screen. Never redial or replay a report request.
        await mount();
        if (!leaving) await client.openCall();
      }
    }
    if (leaving || !busy) return;
    fieldReady = false;
    call.classList.remove("field");
    document.body.classList.add("in-call");
    call.hidden = false;
    busy = false;
  } catch (error) {
    if (leaving) return;
    if (
      ["SESSION_EXPIRED", "KEY_DISABLED", "H5_DISABLED", "ORIGIN_DENIED"].includes(error?.code)
    )
      await disconnect();
    showHost();
    explain(error);
  }
}
key.addEventListener("input", () => {
  sync();
  say("");
});
clear.onclick = () => {
  key.value = "";
  sync();
  say("");
  key.focus();
};
form.onsubmit = (event) => {
  event.preventDefault();
  if (!/^oph5_[a-f0-9]{32}$/.test(key.value.trim())) {
    key.value = "";
    sync();
    say("请从「网站设置」复制网页端 Key。此处不能使用服务端 Key。", true);
    return;
  }
  void openView("call");
};
again.onclick = () => void openView("call");
report.onclick = () => void openView("report");
reset.onclick = () => void disconnect();
window.addEventListener("pagehide", () => {
  leaving = true;
  void disconnect();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
key.value = "";
sync();
