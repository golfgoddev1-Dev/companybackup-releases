// Mock Supabase for the backup page (test/backup-harness-driver.js). Loaded as a classic script BEFORE
// backup.js, so the real page runs against fake rows instead of the live project. No account, no network.
// It holds only the rows the checks below reach: one healthy PC with a running backup, and one machine
// the enroll dialog can pick. Every RPC call is kept in window.__rpc, so a check can see what the page
// sent — or that a cancelled dialog sent nothing.
(function () {
  const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();

  const pcs = [
    { id: "pc1", name: "สมชาย ใจดี", group_name: "ฝ่ายบัญชี", agent_version: "1.3.0", online: true, last_seen_at: ago(0), revoked_at: null,
      low_space: false, free_space_bytes: 50 * 1024 ** 3, total_space_bytes: 200 * 1024 ** 3,
      last_backup_at: ago(1), last_backup_outcome: "Done", last_external_copy_at: ago(1),
      last_restore_check_at: null, last_restore_check_outcome: null, last_restore_check_problems: null, last_restore_check_checked: null,
      config_snapshot: { enabled: true, frequency: "daily", time_of_day_minutes: 120, history_retention_days: 90, vss_enabled: true } },
  ];
  const commands = [
    { id: "c1", batch_id: "b1", pc_id: "pc1", type: "backup", status: "running", progress: 40, result: null, created_at: ago(0), finished_at: null, payload: {} },
  ];

  // Two log rows with a detail payload, so the activity table has real cells at phone width.
  const audit = [
    { id: "a1", at: ago(0), actor: "admin@example.com", actor_pc: null, action: "batch_created", pc_id: "pc1", detail: { type: "backup", count: 2, note: "สำรองข้อมูลเครื่องที่เลือกจากหน้าเว็บ" } },
    { id: "a2", at: ago(1), actor: null, actor_pc: null, action: "command_failed", pc_id: "pc1", detail: { error: "timeout waiting for agent", code: 504 } },
  ];

  // Tables the page reads. A table that is not listed answers with no rows, which every screen shows as empty.
  const rowsFor = (table) => ({
    pc_status: pcs,
    commands,
    audit_log: audit,
    usbguard_machines: [{ machine_id: "SN-1", hostname: "PC-ACCOUNT-01" }],
    machine_info: [{ machine_id: "SN-1", owner_name: "สมชาย ใจดี" }],
  }[table] || []);

  // Every call the page makes, in order.
  window.__rpc = [];

  // Answers shaped like the admin_* functions in the database (see backup.js for what each call expects).
  const answers = {
    cb_is_admin: () => true,
    admin_create_batch: (a) => ({ created: a.p_pc_ids.length, skipped: [] }),
    admin_create_enroll_code: () => ({ code: "ABC-123" }),
  };

  window.supabase = {
    createClient: () => ({
      // Filtered reads fail unless the table is commands: the history card filters by PC and type.
      // A read that starts to filter elsewhere still fails here, which is the point.
      from: (table) => {
        const q = { select: () => q, order: () => q, limit: () => q, then: (resolve) => resolve({ data: rowsFor(table), error: null }) };
        if (table === "commands") { q.eq = () => q; q.neq = () => q; }
        return q;
      },
      rpc: async (fn, args) => {
        window.__rpc.push({ fn, args });
        return { data: answers[fn] ? answers[fn](args) : null, error: null };
      },
      channel: () => ({ on() { return this; }, subscribe() { return this; }, send() {}, unsubscribe() {} }),
      removeChannel: () => {},
      realtime: { setAuth: async () => {} },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: "u1", email: "admin@example.com" } } }, error: null }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2", nextLevel: "aal2" }, error: null }) },
      },
    }),
  };
})();
