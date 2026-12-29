# Ladybug API

Ladybug API is a static video workspace. It keeps Firefly account labels and queued prompts in local browser storage and imported videos in IndexedDB. Open Adobe Firefly to sign in, generate videos, and download the results for import. The dashboard does not connect to Adobe, verify account status, or switch Firefly sessions.

Choose a model to see available frame and image slots. Paste an image into the composer, drop it on a slot, or click a slot to upload. Queued drafts keep their reference images in your browser. In the local connector version, Ladybug forwards the selected images to Firefly.

## Run locally

Serve this directory with a static web server. With Python, run `python -m http.server 8000` and open `http://localhost:8000`.

## Deploy on GitHub Pages

Push the contents of this folder to the root of a repository. In **Settings → Pages**, choose **Deploy from a branch**. Select **main** and **/(root)**, then save. All application assets use paths relative to the site, so it works on a repository subpath.

[GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

