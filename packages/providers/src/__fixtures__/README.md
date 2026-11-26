# Provider fixtures — TEST DATA ONLY

Sanitized copies of **real** responses recorded on 2026-11-26 from the public endpoints each adapter uses
(Tehran → Mashhad, mostly 2026-12-08). Result arrays were truncated to ≤ 3 items, long opaque tokens shortened,
and anything personal (e.g. a company phone number) redacted. Each file's `_note` says where it came from.

They are used only by unit tests to pin the parsers to the real response shapes. They are never loaded by
production code and must never be presented as current availability.
