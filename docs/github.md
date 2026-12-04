# Projects and GitHub

Tap the folder button above the code to name and save your code as a project. Projects keep their board, autosave in the browser, and you can have as many as you like.

## Opening code from GitHub

Opening code from a public repo works without signing in: tap the folder button, then **Open from GitHub**, and paste a link to a sketch's folder or file. Links to a repo, a folder, a file, or a raw.githubusercontent.com address all work, and so does plain `owner/repo/path`.

In a folder, PocketFlash opens the `.ino` named after the folder, then `main.c`, then `top.v`, or the only source file there.

## Pushing to GitHub

To push, PocketFlash needs a GitHub token, because GitHub's normal sign-in can't run from a page with no server behind it:

1. On GitHub, go to Settings → Developer settings → Personal access tokens → [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new).
2. Under **Repository access**, choose **Only select repositories** and pick the repos for your sketches.
3. Under **Permissions → Repository permissions**, set **Contents** to **Read and write**. Nothing else is needed.
4. Pick an expiration, generate the token, and paste it into PocketFlash's settings.

Every push is one commit. If the file changed on GitHub since you last pulled, PocketFlash refuses the push and asks you to pull first, so nothing gets overwritten.

Arduino projects are saved as `folder/folder.ino`, so the Arduino IDE opens them too. Pico and MSP430 projects are saved as `folder/main.c`, and FPGA projects as `folder/top.v`.

## Keeping the token safe

The token is kept in this browser's storage and only sent to `api.github.com`. Anything else running on the same site address could read it, so only use PocketFlash from a site you trust, and give the token access to only the repos it needs.
