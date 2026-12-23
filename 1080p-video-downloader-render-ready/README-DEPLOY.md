# Deploy the 1080p Video Downloader (browser-only setup)

This project is a Next.js server app. It cannot run as a static website. The included Dockerfile uses Debian (not Alpine), Node.js 22, and FFmpeg; the app downloads the official yt-dlp Linux executable on first use. The job queue and downloaded files are held in the service's process memory and temporary filesystem.

## Important limitations

- Render Free web services sleep after 15 minutes without traffic and may restart at any time.
- Free Render filesystems are ephemeral. Downloaded files/jobs can disappear after a restart, spin-down, or redeploy.
- Free services have limited CPU/RAM and may fail on large or long videos. This is a demo/test deployment, not dependable public production hosting.
- This project does not persist jobs in a database. PostgreSQL is not needed by the current download routes; `/api/health` was changed to a simple process health check.
- Only download videos you own or have permission to save, and comply with the source site's terms and applicable law. Some platforms block automated access or require login; DRM videos are unsupported.

## Deploy using only a browser

1. Extract this ZIP on your computer. You will upload the extracted project files, not the ZIP itself.
2. Sign in to GitHub and create a new **private** repository: https://github.com/new
3. In the new repository, choose **Add file → Upload files**. Drag the project files and folders from the extracted project into the upload area. Include `src`, `package.json`, `next.config.ts`, `tsconfig.json`, `Dockerfile`, `render.yaml`, and the other project config files. Do not upload `node_modules`, `.next`, or any `.env` containing secrets. Commit the upload.
4. Open Render: https://dashboard.render.com/
5. Choose **New → Blueprint**, connect GitHub, and select the repository. Render reads `render.yaml` and creates the Docker web service. If Blueprint is unavailable, choose **New → Web Service**, connect the repo, select Docker runtime, and use the included Dockerfile.
6. Choose the Free plan for testing and deploy. Wait for the image build to finish; it may take several minutes.
7. Open the Render service URL. Check `/api/info` for the service health response, then try a video URL from a source you are authorized to download.
8. If deployment fails, open Render's **Logs** and copy the first actual error (not just the final failed status) for troubleshooting.

## If GitHub folder upload is difficult

GitHub's browser upload works best when you drag the project contents in smaller batches. Keep the directory structure intact. For a larger project, use Git locally or another Git-based upload workflow.

## Troubleshooting

- Build fails: inspect Render build logs for npm dependency or Next.js compile errors.
- Video metadata fails: yt-dlp may be blocked by the source platform, may need an updated extractor, or the source may require login/cookies.
- Download fails after metadata works: check Render runtime logs and resource limits; free instances can run out of memory or be restarted.
- Browser shows a service waking up: Render Free sleeps when idle; allow roughly a minute for it to start.
