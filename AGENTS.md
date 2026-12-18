# Sorèva Store - Agent Operational Guidelines & Rules

## 🌿 Environment & Branching Rules
1. **Primary Working Branch is `development` (Remote Dev Server First)**:
   - ALL code modifications, feature developments, bug fixes, UI enhancements, and script updates MUST be made on the `development` branch and deployed directly to **`https://dev.soreva.in/`** (not left local-only).
   - Never make direct commits or edits to the `production` or `main` branches unless explicitly asked to execute a promotion.
   - Always ensure local work is on `development` (`git checkout development`), commit only clean source files (avoid overwriting live `data/*` or `pb/pb_data/data.db`), and push to `origin/development` (which automatically triggers `.github/workflows/deploy-dev.yml` to sync clean source files to `ubuntu@dev.soreva.in:/var/www/soreva-development` and run `sudo systemctl restart soreva-development`).

2. **Promotion to Production Protocol**:
   - Only promote when the user explicitly requests: *"promote to production"*, *"deploy to production"*, or *"publish live"*.
   - When requested, merge `development` into `production` & `main`, push to `origin/production` and `origin/main`, switch back to `development`, and deploy onto `/var/www/soreva-production` (`sudo systemctl restart soreva-production`) so `https://soreva.in/` updates cleanly.

3. **Security & Secrets**:
   - Never commit `data/razorpay-config.json`, `data/czm-credentials.json`, `server.log`, or `.env`.
   - Maintain `.env.development.example` and `.env.production.example` as clean reference templates.
