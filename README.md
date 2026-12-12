# Latent

A local-first, responsive, multi-file metadata and provenance inspector.

## Hosting

In **Settings → Pages**, choose **Deploy from a branch**, **main**, **/(root)**. No build or packages are required.

## Current release

- Multi-file picker and drag-and-drop, 50 files per session, 64 MiB per file.
- Sequential isolated workers, 25-second timeout, bounded decompression and report size.
- SHA-256, format identification, EXIF and GPS where recognised, PNG text, basic audio/document properties, hex and string previews.
- Individual and batch JSON export. Reports can contain sensitive information.
- No uploads, analytics, external libraries, or persistent storage. The site itself is fetched from GitHub Pages.

This is an inspection-only initial deployment reconstructed from the original pasted source. It does not yet include the original metadata editor, full C2PA/JUMBF claim decoding or signature validation, detailed IPTC extraction, complete HEIF/QuickTime metadata, or every original parser feature. Results are best-effort, not proof of AI generation, authenticity or absence of private data.

## Development

Serve the repository with any local static HTTP server (e.g. `python3 -m http.server 8000`), then open localhost:8000. No package installation is needed.
