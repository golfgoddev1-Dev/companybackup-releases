// One place for the Supabase project and the passphrase KDF constants.
// Read by both pages (index.html -> app.js, backup.html -> backup.js) and by import.js.
//
// Safe to keep public: this key can only call the report_* / admin_* functions (see the database
// RLS); reading data needs the admin login. The inventory passphrase never leaves the browser.
//
// Changing the project? Edit SUPABASE_URL here, then the connect-src host in the Content-Security-Policy
// of index.html and backup.html (a meta tag cannot import a module), and the sample URLs in SETUP.md.
export const SUPABASE_URL = "https://ukcoazbbhuvvdmvoigmf.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_SZbV44TuCOg8Op467zCDlg_Oaepg-U2";

// Must match SupabaseExporter.cs / the C# agent exactly, or old passphrase rows stop decrypting.
export const PBKDF2_SALT = "UsbGuardFleet-2026-v1";
export const PBKDF2_ITERATIONS = 100_000;

// Admin account names IT allows in Administrators (case-insensitive). Anyone else in that group is flagged.
// Empty = that one check is skipped. Fill in before relying on the "admin นอกรายการ" alert.
export const APPROVED_ADMINS = ["itadmin"];

// Admin login on the backup page (backup.html) is signed out after this much idle time.
export const IDLE_LOGOUT_MS = 30 * 60 * 1000;
