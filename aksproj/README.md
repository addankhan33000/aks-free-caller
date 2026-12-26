<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in Google AI Studio: https://aistudio.google.com/apps/14333a9b-e63b-4953-a415-d70e03a8cf30

See `docs/BUILD_AND_DEPLOY.md` before deployment. The Android bridge needs a separately deployed HTTPS backend and a device ID/API key created in the Admin Panel.

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`
