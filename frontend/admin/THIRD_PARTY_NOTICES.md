# Third party notices

This interface incorporates selected UI components from [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin), inspected at commit `0b401cae16ef309cf79a1fe1638f46c4778f06fa` (2026-11-29). The original MIT license and Sat Naing copyright notice are retained verbatim in `LICENSE`.

Retained components include the responsive Sidebar, Dialog/Sheet, Table, Card, Input, Tabs, Button and related Radix-based primitives. The business data, authentication, API client, domain adapters and XBoard screens are implemented separately. Upstream demo authentication, generated data, demo routes, fake users and mock actions are excluded.

The UI components were originally adapted in part from shadcn/ui examples, as documented by the upstream author. Third party npm packages retain their respective licenses in their distributed packages. Dependencies are recorded in `package-lock.json`.

The `mydss-dev/dujiao-admin` repository was inspected as a visual/structural reference. Its root license identifies GPL-3.0. No source from that repository is copied into this frontend. No source from the prior `codex/admin-reconstruction` branch is reused.

Content preview uses [DOMPurify](https://github.com/cure53/DOMPurify) 3.5.0, copyright Cure53 and other contributors, under the Apache-2.0 option of its `(MPL-2.0 OR Apache-2.0)` license. The package's unmodified license text is distributed in `public/licenses/DOMPurify.txt` (also available as `licenses/DOMPurify.txt` in the build). Its bundled regenerator-runtime helper retains the Facebook MIT notice in `public/licenses/DOMPurify-runtime-MIT.txt`.

Markdown editing and preview use [markdown-it](https://github.com/markdown-it/markdown-it) 15.0.3 (MIT). Unmodified license notices for markdown-it and its dependencies mdurl, entities, uc.micro, linkify-it, punycode.js, and argparse are distributed in `public/licenses/` and the build's `licenses/` directory. Source text is stored without Markdown-to-HTML conversion; rendered preview is sanitized by DOMPurify.
