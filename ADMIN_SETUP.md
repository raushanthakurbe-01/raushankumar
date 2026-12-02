# Portfolio admin setup

The admin dashboard is available at `/admin.html`. It stores portfolio content and uploaded assets in this GitHub repository. A commit to the production branch triggers the connected Vercel deployment.

## One-time setup

1. In GitHub, create a **fine-grained personal access token** limited to the `raushanportfolio` repository. Grant **Contents: Read and write**. Keep the token private.
2. In the Vercel project, open **Settings → Environment Variables** and add these values for Production:

   - `ADMIN_PASSWORD`: a strong password used only for this dashboard.
   - `ADMIN_SESSION_SECRET`: a random secret with at least 32 characters. Generate one locally with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
   - `GITHUB_TOKEN`: the fine-grained GitHub token from step 1.
   - `GITHUB_OWNER`: `raushanthakurbe-01`
   - `GITHUB_REPO`: `raushanportfolio`
   - `GITHUB_BRANCH`: `main`

3. Push/deploy the admin files and `content.json` to `main`, then redeploy the Vercel project so it receives the environment variables.
4. Open `https://raushanportfolio-delta.vercel.app/admin.html` and sign in with `ADMIN_PASSWORD`.

## Editing and publishing

Choose a section, edit its fields, then select **Save changes**. The server writes the update to `content.json` through GitHub's API. Vercel deploys the new commit automatically. Uploaded profile photos and resumes are added under `assets/`; save the section after uploading to publish the new path.

The admin session expires after eight hours. The GitHub token and session secret stay on the server and are never sent to the browser.
