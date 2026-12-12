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

## Batch image cleaning

1. Add JPEG, PNG or WebP files. Supported files are automatically selected as scans finish; use checkboxes or Select all supported to change the batch.
2. Click **Clean selected**. Recognised metadata carriers, including EXIF personal fields, XMP, text/comments and provenance carriers, are removed. Minimal EXIF orientation and colour profiles are retained by default; ICC removal is optional and may affect colours.
3. Click **Prepare ZIP**, then **Download ZIP**. The archive contains all successfully cleaned copies still in the workspace, not originals or failed files. Individual cleaned downloads are available in each file's details.

The output budget is 128 MiB per session. Cleaning uses a separate worker, with a structural second pass and CRC calculation. ZIP32 uses stored entries (no recompression), UTF-8 filenames and duplicate-safe names. Original files are never overwritten. Encoded image payloads are copied without recompression, but rendering can vary when auxiliary metadata is removed. The structural check is not a full image decoder or forensic verification. Invisible/visible watermarks, filename details, retained colour profiles and other undiscovered information may remain. Do not represent cleaned files as proof of human authorship or authenticity.

The full original field-level editor, full C2PA/JUMBF claim decoding or signature validation, detailed IPTC extraction, complete HEIF/QuickTime metadata and some specialist parser features are not yet included. Other formats remain inspection-only.

## Development

Serve the repository with any local static HTTP server (e.g. `python3 -m http.server 8000`), then open localhost:8000. No package installation is needed.
