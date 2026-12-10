# Building on GitHub

PocketFlash needs something to compile your code. Instead of running a build server, you can let GitHub do it: PocketFlash keeps a small workflow in a private repo of yours, starts it with your code, and flashes what comes back. It's free and needs no card. Each build takes a minute or two (88 and 139 seconds in the first tests), because GitHub starts a fresh machine and downloads the build tools every time.

The examples in the app don't need any of this. They're built ahead of time, so an unchanged example flashes right away.

## Setting it up

You do this once, and it takes about five minutes.

**1. Make the builds repo.** Go to [github.com/new](https://github.com/new). Name it `pocketflash-builds`, choose **Private**, tick **Add a README file**, and tap **Create repository**.

**2. Make a token.** Go to [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new) (Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token).

- Give it a name and an expiration.
- Under **Repository access**, choose **Only select repositories** and pick `pocketflash-builds`, plus any repos you want to push projects to.
- Under **Permissions → Repository permissions**, set these three to **Read and write**:
  - **Actions**, to start builds and check on them
  - **Contents**, to read each result and to push projects
  - **Workflows**, to add the build workflow to the repo
- Tap **Generate token** and copy it.

If you already have a token for pushing projects, you can edit it instead: add the repo and the two extra permissions.

**3. Tell PocketFlash.** Open Settings in the app, paste the token under **GitHub token**, write `your-name/pocketflash-builds` under **Build with GitHub**, and tap **Save**.

That's it. Tap **Build and flash** as usual. The first build adds the workflow file to the repo, as one commit. You can watch builds in the repo's **Actions** tab.

## What happens on each build

1. PocketFlash starts the workflow, passing it the board and your code.
2. GitHub starts a machine, which downloads PocketFlash's build server image and compiles your code inside it, with no network. The image has the same toolchains as the build server, so every board works.
3. The workflow pushes the result to a branch called `pocketflash-builds/<id>`.
4. PocketFlash reads the result from that branch, deletes the branch, and flashes the file. Compiler errors show with their line numbers, as they do with a build server.

## Limits

- **Free minutes.** GitHub Free includes $12 of Actions use a month for private repos, about 2,000 minutes on the standard Linux machines. A build uses a minute or two of that. If you have no payment method on GitHub, builds just stop when it runs out and start again next month; you're never charged.
- **Code size.** GitHub takes at most 64 KB of inputs, so code over 45 KB needs a build server.
- **Speed.** A minute or two per build. A build server answers in a few seconds, if you'd rather run one (see [`server/README.md`](../server/README.md)). If both are set, PocketFlash uses the build server.

## Privacy

Your code goes to your own private repo's workflow. It shows in that repo's Actions logs, which only you can see, and nowhere else. The token stays in your browser and is only sent to GitHub.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The token can't add the build workflow" | Give the token **Workflows: read and write** and **Contents: read and write** on the builds repo. |
| "The token can't start builds" | Give the token **Actions: read and write** on the builds repo. |
| "GitHub couldn't find that" | Check the repo name in Settings, and that the token has access to that repo. |
| "The build on GitHub stopped" | Open the link in the message to see the run's log on GitHub. |
| "GitHub didn't finish the build in 8 minutes" | GitHub may be busy, or your free minutes may have run out. Check the repo's Actions tab. |
