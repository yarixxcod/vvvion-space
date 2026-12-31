-- The phone shows what it lets in: "Chrome, Windows". Set when a browser or the desktop program asks for a code.
alter table desktop_qr_challenges add column if not exists device text not null default '';
