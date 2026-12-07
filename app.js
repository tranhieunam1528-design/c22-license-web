"use strict";
// Cấp License C22 (schema 8) ngay trên trình duyệt. Định dạng phải khớp
// license_generator_v8.create_license; bản ghi đồng bộ khớp admin_cloud_sync
// (mobile-inbox, tiền tố C22M1).
(() => {
  const VAULT_KEY = "c22-license-web-vault-v1";
  const ITERATIONS = 600000;
  const IDLE_LOCK_MS = 5 * 60 * 1000;
  const DURATIONS = [["Vinh vien", "Vĩnh viễn", 0], ["1 ngay", "1 ngày", 1], ["2 ngay", "2 ngày", 2],
    ["7 ngay", "7 ngày", 7], ["30 ngay", "30 ngày", 30], ["90 ngay", "90 ngày", 90], ["1 nam", "1 năm", 365]];
  const WINDOWS = [["1 phut", "1 phút", 60], ["1 gio", "1 giờ", 3600], ["2 gio", "2 giờ", 7200],
    ["3 gio", "3 giờ", 10800], ["6 gio", "6 giờ", 21600], ["12 gio", "12 giờ", 43200], ["24 gio", "24 giờ", 86400],
    ["48 gio", "48 giờ", 172800], ["72 gio", "72 giờ", 259200], ["7 ngay", "7 ngày", 604800]];

  const $ = (id) => document.getElementById(id);
  const utf8 = (text) => new TextEncoder().encode(text);
  const toB64 = (bytes) => btoa(Array.from(new Uint8Array(bytes), (b) => String.fromCharCode(b)).join(""));
  const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const toB64Url = (bytes) => toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  let session = null; // { aesKey, salt, data: { pem, sync, issued }, signingKey }
  let current = null;
  let hiddenAt = 0;

  function say(text, isError) {
    const box = $("message");
    box.textContent = text || "";
    box.className = isError ? "error" : "";
  }

  function show(name) {
    for (const id of ["setup", "locked", "app"]) $(id).hidden = id !== name;
  }

  async function passwordKey(password, salt) {
    const base = await crypto.subtle.importKey("raw", utf8(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function saveVault() {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, session.aesKey,
      utf8(JSON.stringify(session.data)));
    localStorage.setItem(VAULT_KEY, JSON.stringify({ salt: toB64(session.salt), iv: toB64(iv), data: toB64(sealed) }));
  }

  async function loadSigningKey(pem) {
    const body = pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s/g, "");
    let key;
    try {
      key = await crypto.subtle.importKey("pkcs8", fromB64(body), { name: "Ed25519" }, false, ["sign"]);
    } catch (error) {
      throw new Error("Không đọc được file khoá. Hãy chọn đúng private_key.pem và dùng Chrome bản mới.");
    }
    const probe = utf8("c22-license-web");
    const signature = await crypto.subtle.sign("Ed25519", key, probe);
    const publicKey = await crypto.subtle.importKey("spki", fromB64(window.C22_CONFIG.publicKey),
      { name: "Ed25519" }, false, ["verify"]);
    if (!await crypto.subtle.verify("Ed25519", publicKey, signature, probe)) {
      throw new Error("File khoá này không khớp với C22 đang phát hành.");
    }
    return key;
  }

  async function createVault() {
    const file = $("keyFile").files[0];
    const password = $("newPassword").value;
    if (!file) throw new Error("Chưa chọn file private_key.pem.");
    if (password.length < 10) throw new Error("Mật khẩu phải có ít nhất 10 ký tự.");
    if (password !== $("newPassword2").value) throw new Error("Hai lần nhập mật khẩu không giống nhau.");
    // Giữ nguyên từng byte: Admin suy ra khoá giải mã từ chính nội dung file.
    const pem = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await file.arrayBuffer());
    const signingKey = await loadSigningKey(pem);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    session = { aesKey: await passwordKey(password, salt), salt, signingKey,
      data: { pem, sync: { repository: "", branch: "main", token: "" }, issued: [] } };
    await saveVault();
    for (const id of ["keyFile", "newPassword", "newPassword2"]) $(id).value = "";
    openApp();
    say("Đã lưu khoá. Hãy xoá file private_key.pem khỏi điện thoại.");
  }

  async function unlock() {
    const vault = JSON.parse(localStorage.getItem(VAULT_KEY));
    const salt = fromB64(vault.salt);
    const aesKey = await passwordKey($("password").value, salt);
    let clear;
    try {
      clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(vault.iv) }, aesKey, fromB64(vault.data));
    } catch (error) {
      throw new Error("Sai mật khẩu.");
    }
    const data = JSON.parse(new TextDecoder().decode(clear));
    session = { aesKey, salt, data, signingKey: await loadSigningKey(data.pem) };
    $("password").value = "";
    openApp();
    say("");
  }

  function lock() {
    session = null;
    current = null;
    $("result").hidden = true;
    $("history").replaceChildren();
    for (const id of ["customer", "registration", "token", "repository"]) $(id).value = "";
    show(localStorage.getItem(VAULT_KEY) ? "locked" : "setup");
  }

  function openApp() {
    show("app");
    $("repository").value = session.data.sync.repository;
    $("branch").value = session.data.sync.branch;
    renderHistory();
  }

  function localTime(date) {
    const two = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
      `T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;
  }

  function fileName(registration) {
    return registration.replace(/[^A-Z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "") + ".lic";
  }

  async function generate() {
    const customer = $("customer").value.trim();
    const registration = $("registration").value.replace(/\s/g, "").toUpperCase();
    const match = /^([^|]+)\|(C22-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})$/.exec(registration);
    if (!customer) throw new Error("Chưa nhập tên khách hàng.");
    if (!match) throw new Error("Mã đăng ký phải có dạng MACHINE-ID|C22-XXXX-XXXX.");
    const duration = DURATIONS[$("duration").selectedIndex];
    const activation = WINDOWS[$("window").selectedIndex];
    const features = ["ECG Reader", ...Array.from(document.querySelectorAll("[data-feature]:checked"),
      (box) => box.dataset.feature)];
    const issued = new Date();
    const licenseId = Array.from(crypto.getRandomValues(new Uint8Array(8)),
      (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    // Khoá theo thứ tự chữ cái, giống json.dumps(sort_keys=True) của Admin.
    const payload = {
      activation_deadline: localTime(new Date(issued.getTime() + activation[2] * 1000)),
      activation_window: activation[0],
      customer,
      duration_days: duration[2],
      expires: "",
      features,
      installation_serial: match[2],
      issued_at: localTime(issued),
      license_id: licenseId,
      license_schema: 8,
      machine_id: match[1],
      product: "ECG_AUTO"
    };
    const bytes = utf8(JSON.stringify(payload));
    const signature = await crypto.subtle.sign("Ed25519", session.signingKey, bytes);
    const key = toB64Url(bytes) + "." + toB64Url(signature);
    const record = {
      schema: 1,
      license_id: licenseId,
      row: [payload.issued_at.replace("T", " "), customer, registration, licenseId, duration[0], activation[0],
        payload.activation_deadline.replace("T", " "), features.join(","), key],
      file_name: fileName(registration),
      license_key: key,
      update_max_version: $("update").value
    };
    session.data.issued.unshift({ record, sent: false });
    await saveVault();
    current = record;
    $("resultText").textContent = `Đã tạo License ${licenseId} cho ${customer}. ` +
      `Kích hoạt trước ${payload.activation_deadline.replace("T", " ")}.`;
    $("result").hidden = false;
    renderHistory();
    say("Đã tạo License.");
    if (session.data.sync.token && navigator.onLine) await syncPending();
  }

  function download(record) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([record.license_key], { type: "application/octet-stream" }));
    link.download = record.file_name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  async function copy(record) {
    await navigator.clipboard.writeText(record.license_key);
    say("Đã sao chép mã License.");
  }

  function renderHistory() {
    const items = session.data.issued;
    const waiting = items.filter((item) => !item.sent).length;
    $("syncStatus").textContent = `Chờ đồng bộ: ${waiting}. ` +
      (session.data.sync.token ? "Đã cài token." : "Chưa cài đồng bộ.");
    $("history").replaceChildren(...items.map((item) => {
      const row = document.createElement("li");
      const text = document.createElement("div");
      const r = item.record.row;
      text.textContent = `${r[0]} · ${r[1]} · ${r[2]} · ${item.sent ? "đã đồng bộ" : "chưa đồng bộ"}`;
      const button = document.createElement("button");
      button.textContent = "Tải lại file";
      button.addEventListener("click", () => download(item.record));
      row.append(text, button);
      return row;
    }));
  }

  async function inboxBlob(record) {
    const prefix = utf8("ECG Viewer C22 mobile inbox v1\0");
    const pem = utf8(session.data.pem);
    const material = new Uint8Array(prefix.length + pem.length);
    material.set(prefix);
    material.set(pem, prefix.length);
    const key = await crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", material),
      "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
      utf8(JSON.stringify(record))));
    const blob = new Uint8Array(5 + 12 + sealed.length);
    blob.set(utf8("C22M1"));
    blob.set(iv, 5);
    blob.set(sealed, 17);
    return blob;
  }

  async function upload(record) {
    const { repository, branch, token } = session.data.sync;
    const response = await fetch(
      `https://api.github.com/repos/${repository}/contents/mobile-inbox/${record.license_id}.enc`, {
        method: "PUT",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ message: `Upload C22 web license ${record.license_id}`, branch,
          content: toB64(await inboxBlob(record)) })
      });
    // 422: tệp của License ID này đã có trên kho (lần trước mất phản hồi).
    if (!response.ok && response.status !== 422) throw new Error(`GitHub trả lỗi ${response.status}.`);
  }

  async function syncPending() {
    const { repository, token } = session.data.sync;
    if (!repository || !token) throw new Error("Chưa cài đặt đồng bộ (kho GitHub và token).");
    const waiting = session.data.issued.filter((item) => !item.sent);
    let sent = 0;
    try {
      for (const item of waiting) {
        await upload(item.record);
        item.sent = true;
        sent += 1;
      }
    } finally {
      await saveVault();
      renderHistory();
    }
    say(`Đã đồng bộ ${sent} License. Mở Admin ở nhà để nhận.`);
  }

  async function saveSync() {
    const repository = $("repository").value.trim();
    const branch = $("branch").value.trim();
    const token = $("token").value.trim() || session.data.sync.token;
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error("Kho GitHub phải có dạng chủ-sở-hữu/tên-kho.");
    if (!branch || !token) throw new Error("Nhánh và token không được để trống.");
    session.data.sync = { repository, branch, token };
    await saveVault();
    $("token").value = "";
    renderHistory();
    say("Đã lưu cài đặt đồng bộ.");
  }

  function on(id, action) {
    $(id).addEventListener("click", async () => {
      $(id).disabled = true;
      try {
        await action();
      } catch (error) {
        say(error instanceof TypeError ? "Không có mạng hoặc trình duyệt chưa hỗ trợ." : error.message, true);
      } finally {
        $(id).disabled = false;
      }
    });
  }

  function init() {
    $("version").textContent = window.C22_CONFIG.version;
    if (!window.isSecureContext || !crypto.subtle) {
      $("fatal").textContent = "Trang phải được mở qua địa chỉ https.";
      $("fatal").hidden = false;
      return;
    }
    for (const [list, id] of [[DURATIONS, "duration"], [WINDOWS, "window"]]) {
      $(id).replaceChildren(...list.map(([, label]) => new Option(label)));
    }
    $("window").selectedIndex = 6;
    on("createVault", createVault);
    on("unlock", unlock);
    on("lock", lock);
    on("generate", generate);
    on("download", () => download(current));
    on("copy", () => copy(current));
    on("syncNow", syncPending);
    on("saveSync", saveSync);
    on("forget", () => {
      if (confirm("Xoá khoá và lịch sử trên máy này? License chưa đồng bộ sẽ mất.")) {
        localStorage.removeItem(VAULT_KEY);
        lock();
      }
    });
    // Rời trang lâu hơn 5 phút thì phải nhập lại mật khẩu.
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (session && hiddenAt && Date.now() - hiddenAt > IDLE_LOCK_MS) lock();
    });
    show(localStorage.getItem(VAULT_KEY) ? "locked" : "setup");
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  init();
})();
