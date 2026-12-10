# Building on GitHub

PocketFlash needs something to compile your code. Instead of running a build server, you can let GitHub do it: PocketFlash keeps a small workflow in a private repo of yours, starts it with your code, and flashes what comes back. It's free and needs no card. Each build takes one to three minutes (88, 139 and 174 seconds so far), because GitHub starts a fresh machine and downloads the build tools every time.

The examples in the app don't need any of this. They're built ahead of time, so an unchanged example flashes right away.

## Setting it up

You do this once. It takes about five minutes, and you need a free GitHub account. Each person who wants to build their own code sets up their own; the examples in the app need none of this.

### 1. Make a private repo for builds

1. Go to [github.com/new](https://github.com/new).
2. Under **Repository name**, type `pocketflash-builds`. Any name works; just remember it for step 3.
3. Choose **Private**.
4. Turn on **Add README**. The repo can't be empty.
5. Click **Create repository**.

If GitHub says *"Couldn't check availability"* and won't let you create it, reload the page and type the name again, or try a private window. It's GitHub's name check failing, not the name.

### 2. Make a token for PocketFlash

A token is a password that only lets PocketFlash use that one repo.

1. Go to [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new). That's GitHub Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
2. **Token name:** `PocketFlash`. **Expiration:** 90 days is fine. When it expires, make a new one the same way.
3. **Repository access:** choose **Only select repositories**, and pick the repo from step 1.
4. **Permissions → Repository permissions:** set these three to **Read and write**, and leave the rest alone:
   - **Actions**, to start builds and check on them
   - **Contents**, to read each result (and to push projects, if you use that)
   - **Workflows**, to add the build workflow to the repo
5. Click **Generate token** at the bottom (and again if GitHub asks you to confirm).
6. Click the copy button next to the token, which starts with `github_pat_`. GitHub shows it only once, so go straight to step 3. If you lose it, delete it and make a new one.

Keep the token to yourself: don't post it, share it, or put it in a screenshot.

### 3. Put both into PocketFlash

The token goes into **PocketFlash's** Settings, not into anything on GitHub.

1. Open the app at [siammohammad10.github.io/Pocket-Flash](https://siammohammad10.github.io/Pocket-Flash/), on the phone or computer you'll build from.
2. Tap the **settings button** at the top right, the one with two sliders, next to the board name.
3. Paste the token into **GitHub token**.
4. Under **Build with GitHub**, type your GitHub name, a slash, and the repo's name, exactly as it is on GitHub, for example `your-name/pocketflash-builds`.
5. Tap **Save**. Closing the box any other way doesn't save.

Settings stay in that browser only. To build from another phone or computer, do step 3 there too.

### 4. Try it

1. Pick an example and change something small, like `delay(500)` to `delay(200)`. An unchanged example is already built, so it wouldn't go to GitHub.
2. Tap **Build**. No board needed.
3. Open the **Output** tab and wait one to three minutes. You should see *"Added the build workflow"* (first time only), *"Waiting for GitHub to start a machine"*, *"Building on GitHub"*, and then a line starting with **Built**.

You can watch builds in the repo's **Actions** tab on GitHub. From now on, **Build and flash** builds your code on GitHub and flashes it in one go.

## What happens on each build

1. PocketFlash starts the workflow, passing it the board and your code.
2. GitHub starts a machine, which downloads PocketFlash's build server image and compiles your code inside it, with no network. The image has the same toolchains as the build server, so every board works.
3. The workflow pushes the result to a branch called `pocketflash-builds/<id>`.
4. PocketFlash reads the result from that branch, deletes the branch, and flashes the file. Compiler errors show with their line numbers, as they do with a build server.

## Limits

- **Free minutes.** GitHub Free includes $12 of Actions use a month for private repos, about 2,000 minutes on the standard Linux machines. A build uses one to three minutes of that. If you have no payment method on GitHub, builds just stop when it runs out and start again next month; you're never charged.
- **Code size.** GitHub takes at most 64 KB of inputs, so code over 45 KB needs a build server.
- **Speed.** One to three minutes per build. A build server answers in a few seconds, if you'd rather run one (see [`server/README.md`](../server/README.md)). If both are set, PocketFlash uses the build server.

## Privacy

Your code goes to your own private repo's workflow. It shows in that repo's Actions logs, which only you can see, and nowhere else. The token stays in your browser and is only sent to GitHub.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The token can't add the build workflow" | Give the token **Workflows: read and write** and **Contents: read and write** on the builds repo. |
| "The token can't start builds" | Give the token **Actions: read and write** on the builds repo. |
| "GitHub couldn't find …" | For a private repo, GitHub says this both when the name is wrong and when the token can't see the repo. Check the name under **Build with GitHub** matches the repo exactly, then open the token at [github.com/settings/personal-access-tokens](https://github.com/settings/personal-access-tokens) and check the repo is under **Repository access** (Edit → Only select repositories → add it → Update; the token itself doesn't change). |
| "Nothing is set up to build your own code yet" | Settings weren't saved: open Settings, check both boxes, and tap **Save**. Or you're in a different browser from the one you set up. |
| "The build on GitHub stopped" | Open the link in the message to see the run's log on GitHub. |
| "GitHub didn't finish the build in 8 minutes" | GitHub may be busy, or your free minutes may have run out. Check the repo's Actions tab. |
