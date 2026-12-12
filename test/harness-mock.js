// Mock Supabase for test/browser-check.mjs. Loaded as a classic script BEFORE app.js, so the real
// page runs against fake rows instead of the live project. No account, no network.
(function () {
  const DAY = 86400000;
  const ago = (d) => new Date(Date.now() - d * DAY).toISOString();

  const usb = [
    { machine_id: "SN-1", hostname: "PC-ACCOUNT-01", enabled: true, blocked_count: 2, last_reason: "ไม่อยู่ในรายการที่อนุญาต", last_seen: ago(0), agent_version: 5, must_offline: false,
      allowed: [{ device_id: "USBSTOR\\DISK&VEN_KINGSTON&PROD_DT&REV_1.0\\A1B2C3D4&0", name: "Kingston DT", kind: "storage", requester: "สมชาย", reason: "สำรองข้อมูล", added: "2026-11-01 09:00", by: "admin", entry: 1 }] },
    { machine_id: "SN-2", hostname: "PC-SALES-02", enabled: true, blocked_count: 0, last_reason: null, last_seen: ago(0), agent_version: 5, must_offline: false, allowed: [] },
    { machine_id: "SN-3", hostname: "PC-FACTORY-03", enabled: false, blocked_count: 0, last_reason: null, last_seen: ago(3), agent_version: 3, must_offline: false, allowed: null },
  ];
  const pcs = [
    { machine_id: "SN-1", hostname: "PC-ACCOUNT-01", last_seen: ago(0), updated_at: "v1" },
    { machine_id: "SN-2", hostname: "PC-SALES-02", last_seen: ago(0), updated_at: "v2" },
    { machine_id: "SN-3", hostname: "PC-FACTORY-03", last_seen: ago(200), updated_at: "v3" },
  ];
  const info = [
    { machine_id: "SN-1", owner_name: "สมชาย ใจดี", first_name: "สมชาย", last_name: "ใจดี", nickname: "ชาย", department: "ฝ่ายบัญชี", job_title: "เจ้าหน้าที่", updated_at: ago(1), updated_by: "admin" },
    { machine_id: "SN-2", owner_name: "ปิยะพร วัฒนกุล", first_name: "ปิยะพร", last_name: "วัฒนกุล", nickname: "", department: "ฝ่ายขาย", job_title: "ผู้จัดการ", updated_at: ago(2), updated_by: "admin" },
    { machine_id: "SN-3", owner_name: null, first_name: null, last_name: null, nickname: null, department: null, job_title: null, updated_at: null, updated_by: null },
  ];
  const blocks = [
    { id: 11, machine_id: "SN-1", device_id: "USB\\VID_1234&PID_5678\\9Z8Y7X", device_name: "SanDisk Cruzer", reason: "ไม่อยู่ในรายการที่อนุญาต",
      blocked_at: ago(0), decision: null, decided_by: null, decided_at: null, applied_at: null, apply_note: null, allow_hours: null },
  ];

  // request_scan() rows land here, so the scan page sees the "waiting" state after a click.
  // window.__claimScans() plays the PC picking the request up.
  const scanRequests = [];
  window.__claimScans = () => scanRequests.forEach((r) => { r.claimed_at = new Date().toISOString(); });

  const rowsFor = (table) => ({
    usbguard_machines: usb,
    computers: pcs,
    machine_info: info,
    usbguard_block_events: blocks,
    usbguard_revocations: [],
    scan_requests: scanRequests,
    scan_agents: [{ machine_id: "SN-1", last_seen: ago(0) }],
    software_licenses: [],
    computers_history: [],
    machine_info_history: [],
  }[table] || []);

  // Counts the writes, so a test can prove that cancelling a confirm() sends nothing to the server,
  // and keeps the last payload, so a test can see what was actually sent.
  window.__writes = 0;
  window.__lastWrite = null;
  // Every rpc() call, and the last auth.updateUser() payload (the check-up settings).
  window.__rpcs = [];
  window.__userUpdate = null;
  function query(table) {
    const write = (op) => (payload) => { window.__writes++; window.__lastWrite = { table, op, payload }; return q; };
    const eqs = []; // eq() narrows the rows, so a lookup for a missing serial finds nothing
    const q = {
      select: () => q, in: () => q, is: () => q, gte: () => q, neq: () => q,
      order: () => q, limit: () => q,
      eq: (key, value) => { eqs.push([key, value]); return q; },
      update: write("update"), insert: write("insert"), upsert: write("upsert"), delete: write("delete"),
      // Set by the error checks (test/harness/errors-checks.js): a failed load, or a project with no rows.
      then: (resolve) => window.__failRead ? resolve({ data: null, error: { message: "network down" } })
        : resolve({ data: window.__empty ? [] : rowsFor(table).filter((r) => eqs.every(([k, v]) => String(r[k]) === String(v))), error: null }),
    };
    return q;
  }

  const channel = {
    on: () => channel,
    subscribe: (cb) => { if (cb) setTimeout(() => cb("SUBSCRIBED"), 0); return channel; },
    send: () => {},
    unsubscribe: () => {},
  };

  window.supabase = {
    createClient: () => ({
      from: query,
      rpc: async (fn, args) => {
        window.__rpcs.push({ fn, args });
        if (fn === "request_scan") scanRequests.push({ machine_id: args.p_machine_id, requested_at: new Date().toISOString(), claimed_at: null });
        return { data: { ok: true, created: 1, skipped: [] }, error: null };
      },
      channel: () => channel,
      removeChannel: () => {},
      realtime: { setAuth: async () => {} },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: "u1", email: "admin@example.com" } } }, error: null }),
        getUser: async () => ({ data: { user: { id: "u1", user_metadata: { checkup: { cycleDays: 90, aheadDays: 30, groupDays: 7, startTime: "09:00", endTime: "16:30", slotMin: 30 } } } }, error: null }),
        signInWithPassword: async () => ({ data: {}, error: null }),
        signOut: async () => ({ error: null }),
        updateUser: async (payload) => { window.__userUpdate = payload; return { data: {}, error: null }; },
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2", nextLevel: "aal2" } }), listFactors: async () => ({ data: { totp: [] } }) },
      },
    }),
  };

  // window.print() would block headless Chrome; count the calls instead.
  window.__printCalls = 0;
  window.print = () => { window.__printCalls++; };

  // The import upload posts to the RPC endpoint; keep the check off the network.
  window.__uploads = 0;
  window.fetch = async () => { window.__uploads++; return { ok: true, status: 201, text: async () => "" }; };

  // A real download leaves headless Chrome waiting for a file; record what the app tries to save.
  window.__downloads = [];
  HTMLAnchorElement.prototype.click = function () {
    window.__downloads.push({ name: this.getAttribute("download"), href: this.getAttribute("href") });
  };

  // Headless Chrome dismisses confirm() dialogs, which the app treats as "cancel". Answer yes and
  // count the calls, so the allow / revoke buttons can be driven; set __confirmAnswer = false to
  // drive the cancel path.
  window.__confirmCalls = 0;
  window.__confirmMsg = "";
  window.__confirmAnswer = true;
  window.confirm = (msg) => { window.__confirmCalls++; window.__confirmMsg = String(msg); return window.__confirmAnswer; };
})();
