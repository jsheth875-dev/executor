# Deployment

This project is configured for Vercel static hosting.

Vercel settings:

- Build command: `npm run build`
- Output directory: `dist/client`

The app builds a SPA fallback at `dist/client/index.html`, and `vercel.json` rewrites all routes to that file. This prevents Vercel's `404: NOT_FOUND` error when opening `/`, `/login`, `/tracker`, or any other client route directly.

## Vercel UI deployment agent

A manual GitHub Actions deployment workflow is available at:

- `.github/workflows/deploy-ui-vercel.yml`

Use this workflow when you want CI to build and deploy only the UI to Vercel. It runs:

1. `npm install`
2. `npm run build`
3. `npm install --global vercel@latest`
4. `vercel pull`
5. `vercel build`
6. `vercel deploy --prebuilt`

### GitHub repository secrets

Add these secrets in GitHub repository settings before running the workflow:

- `VERCEL_TOKEN`
- `VERCEL_ORG_ID`
- `VERCEL_PROJECT_ID`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Do not add `SUPABASE_SERVICE_ROLE_KEY` as a frontend/Vercel public variable.

### Supabase Edge Function secret

The CIBIL/KYC scanner calls the Supabase Edge Function `scan-kyc`. Set the AI key in Supabase, not in Vercel:

```bash
supabase secrets set LOVABLE_API_KEY=your_key_here
supabase functions deploy scan-kyc
```

### Manual Vercel deployment

If deploying from a local machine instead of GitHub Actions:

```bash
npm install
npm run build
npm install --global vercel@latest
vercel pull --yes --environment=production
vercel build --prod
vercel deploy --prebuilt --prod
```

### Deployment safety

- Keep `.env` files local only. Use `.env.example` as the template.
- Configure Vercel project env vars for production and preview separately.
- Configure Supabase Auth redirect URLs for the deployed domain, including `/reset-password`.
