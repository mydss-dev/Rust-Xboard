# Litchi user frontend

React and TypeScript portal from [Xboard 97321b6](https://github.com/mydss-dev/Xboard/tree/97321b66206bbee2a1366d1b84705cea182ce29f/frontend/user), based on Nice-Derrick/DK_Theme (MIT).

## Rust host

Use Node.js 24. From this directory run `npm ci --ignore-scripts`, `node --test scripts/*.test.mjs` and `npm run build`. The Rust API serves the generated `dist` at the site root. Production uses real data. Top-ups go through order creation and checkout. Telegram binding and removal use the configured bot.

## Cloudflare Pages

- Build command: `npm run build:cloudflare`
- Output directory: `dist`
- Node.js: specified in `.node-version`
- Required existing environment variables: `XBOARD_API_BASE`, `XBOARD_SUBSCRIPTION_PATH`
- Optional public frontend configuration: `VITE_APP_NAME`, `VITE_SUPPORT_TELEGRAM_CONTACT_LABEL`, `VITE_SUPPORT_TELEGRAM_CONTACT_URL`, `VITE_SUPPORT_TELEGRAM_GROUP_LABEL`, `VITE_SUPPORT_TELEGRAM_GROUP_URL`

Every supported variable is annotated in [`.env.example`](.env.example). See [中文变量配置表](docs/CF_VARIABLES.md) for required values, optional settings, defaults and deployment behavior. Cloudflare Pages has no separate per-variable notes field; comments belong in these source documents, not in the variable names or values.

The production build always disables demo data and uses same-origin API requests. The Worker reads the existing Cloudflare backend and subscription settings, preserves `/api/v1`, `/api/v2/server`, `/ws` and the configured subscription route, and serves static assets for other requests. Existing `XBOARD_FRONTEND_CONFIG` is retained for compatibility but is no longer used to generate the old theme's `env.js`.

Cloudflare automatically deploys updates pushed to `master`. Credentials, local environment files, `node_modules` and build output are excluded from Git.

## Development and checks

Run `npm ci`. Copy `.env.example` to a local environment file for demo development, then run `npm run dev`.

Run `npm run lint`, `npm run test:account`, `npm run test:navigation`, `npm run test:usability` and `npm run test:deployment` before publishing. For a local production build, provide the two required Cloudflare variables and run `npm run build:cloudflare`.

See `README-IOS.md` for feature details and validation boundaries.
