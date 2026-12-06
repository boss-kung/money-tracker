# pdf.js 4.10.38 (legacy build)

Unmodified copies of `pdfjs-dist@4.10.38/legacy/build/pdf.min.mjs` and
`pdf.worker.min.mjs` (Apache License 2.0, see `LICENSE`), renamed to `.js`
so every static host serves them with a JavaScript MIME type.

Used only by `statement_import.js`, which imports them on demand when the
user picks a statement PDF. They are not precached: the Service Worker keeps
them after first use. The folder name carries the version, so upgrading means
a new folder, never an edit in place.
