# Ladybug API

Ladybug API is a video workspace hosted on GitHub Pages. Download and start the connector on your computer, then create or sign in to a named Ladybug account. Once connected, link your Adobe accounts, submit prompts, and preview finished videos in the website. The connector runs the Firefly browser sessions locally.

Choose a model to see available frame and image slots. Paste an image into the composer, drop it on a slot, or click a slot to upload. Ladybug forwards the selected images to Firefly when you submit a job.

## Run locally

Serve this directory with a static web server. With Python, run `python -m http.server 8000` and open `http://localhost:8000`.

## Deploy on GitHub Pages

Push the contents of this folder to the root of a repository. In **Settings → Pages**, choose **Deploy from a branch**. Select **main** and **/(root)**, then save. All application assets use paths relative to the site, so it works on a repository subpath.

[GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

