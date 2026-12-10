// Building on GitHub Actions, so there's no server to run. PocketFlash keeps a small workflow in a repo of
// yours, starts it with your code, and reads the result from a branch the workflow pushes. The workflow
// compiles inside the build server's Docker image, so the results match the build server's.
//
// The token needs these permissions on that repo: Actions, Contents and Workflows, read and write.

import { GitHubError, toBase64 } from './github.js';

export const WORKFLOW_PATH = '.github/workflows/pocketflash-build.yml';
const WORKFLOW_FILE = 'pocketflash-build.yml';
const RESULT_BRANCH = 'pocketflash-builds/';
export const RUN_NAME = 'PocketFlash build ';

// GitHub takes at most 65,535 characters of inputs; the code goes in base64, which is 4/3 the size.
export const MAX_CODE_BYTES = 45 * 1024;

// Kept in sync with .github/workflows/pocketflash-build.yml in the PocketFlash repo (a test checks).
export const WORKFLOW = `# Compiles code for the PocketFlash app (https://github.com/siammohammad10/Pocket-Flash).
# PocketFlash added this file to the repo and starts it for each build; you don't need to edit it.
# It builds inside PocketFlash's build server image with no network, then pushes the result
# to a branch, pocketflash-builds/<id>, which the app reads and deletes.
name: PocketFlash build
run-name: PocketFlash build \${{ inputs.id }}

on:
  workflow_dispatch:
    inputs:
      id:
        description: A build id the app picks
        required: true
      board:
        description: The board, like uno
        required: true
      code:
        description: The code, in base64
        required: true

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Build
        env:
          ID: \${{ inputs.id }}
          BOARD: \${{ inputs.board }}
          CODE: \${{ inputs.code }}
          IMAGE: ghcr.io/siammohammad10/pocketflash-server:latest
          TOKEN: \${{ github.token }}
        run: |
          [[ "$ID" =~ ^[a-z0-9]{8,40}$ ]] || { echo "Bad build id"; exit 1; }
          printf '%s' "$CODE" | base64 -d > code.txt
          mkdir result
          docker run --rm -i --network none "$IMAGE" node /opt/pocketflash-src/server.js --build "$BOARD" < code.txt > result/result.json \\
            || echo '{"ok":false,"error":"The build on GitHub ran into a problem. Try again."}' > result/result.json
          cd result
          git init -q -b result
          git add result.json
          git -c user.name=PocketFlash -c user.email=pocketflash@users.noreply.github.com commit -q -m "Result of PocketFlash build $ID"
          git push -q --force "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY.git" "HEAD:refs/heads/pocketflash-builds/$ID"
`;

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => (b % 36).toString(36)).join('');

export class GitHubBuilder {
  /**
   * @param github a GitHub (github.js) with a token
   * @param location { owner, repo }
   */
  constructor(github, { owner, repo }, { sleep = ms => new Promise(r => setTimeout(r, ms)), now = () => Date.now() } = {}) {
    this.github = github;
    this.owner = owner;
    this.repo = repo;
    this.sleep = sleep;
    this.now = now;
    this.ready = null; // the default branch, once the workflow is known to be in place
    this.justInstalled = false;
  }

  get name() {
    return `${this.owner}/${this.repo}`;
  }

  api(path) {
    return `/repos/${this.owner}/${this.repo}${path}`;
  }

  /** Adds the workflow to the repo, or updates it, if it isn't the current one. Once per session. */
  async ensureWorkflow() {
    if (this.ready) return this.ready;
    let branch;
    try {
      branch = await this.github.defaultBranch(this.owner, this.repo);
    } catch (e) {
      if (e.status === 404) {
        // for a private repo, GitHub says "not found" both for a wrong name and for a token that can't see it
        throw new GitHubError(
          `GitHub couldn't find ${this.name}. Check that "Build with GitHub" in Settings matches the repo's name exactly, and that your token has access to that repo (on GitHub, open the token and look under Repository access).`,
          404,
        );
      }
      throw e;
    }
    let current = null;
    try {
      current = await this.github.contents(this.owner, this.repo, WORKFLOW_PATH, branch);
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    if (!current || current.text !== WORKFLOW) {
      try {
        await this.github.put(this.owner, this.repo, WORKFLOW_PATH, WORKFLOW, {
          branch,
          sha: current?.sha,
          message: current ? 'Update the PocketFlash build workflow' : 'Add the PocketFlash build workflow',
        });
      } catch (e) {
        if (e.status === 403 || e.status === 404) {
          throw new GitHubError(
            `The token can't add the build workflow to ${this.name}. On GitHub, give it "Workflows: read and write" and "Contents: read and write" on that repo.`,
            e.status,
          );
        }
        throw e;
      }
      this.justInstalled = true;
    }
    this.ready = branch;
    return branch;
  }

  async dispatch(branch, inputs) {
    // A workflow file that was just added takes a few seconds before GitHub will start it.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.github.request('POST', this.api(`/actions/workflows/${WORKFLOW_FILE}/dispatches`), { ref: branch, inputs });
      } catch (e) {
        if (e.status === 404 && attempt < 6) {
          await this.sleep(2500);
          continue;
        }
        if (e.status === 403 || e.status === 404) {
          throw new GitHubError(`The token can't start builds in ${this.name}. On GitHub, give it "Actions: read and write" on that repo.`, e.status);
        }
        throw e;
      }
    }
  }

  /** The workflow run for a build id, if GitHub lists it yet. */
  async findRun(id) {
    try {
      const data = await this.github.request('GET', this.api('/actions/runs?event=workflow_dispatch&per_page=20'));
      return (data.workflow_runs || []).find(run => run.display_title === RUN_NAME + id) || null;
    } catch {
      return null;
    }
  }

  async readResult(id) {
    try {
      // The raw media type returns the file itself, which is the build's JSON. It works for files over 1 MB too.
      return await this.github.request('GET', this.api(`/contents/result.json?ref=${encodeURIComponent(RESULT_BRANCH + id)}`), undefined, {
        Accept: 'application/vnd.github.raw+json',
      });
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async deleteResult(id) {
    try {
      await this.github.request('DELETE', this.api(`/git/refs/heads/${RESULT_BRANCH}${id}`));
    } catch {
      // left behind; harmless, and deleting it by hand is fine
    }
  }

  /**
   * Builds on GitHub. Returns the same JSON the build server sends back: { ok, filename, artifact, log }
   * or { ok: false, error, log }.
   */
  async build(boardId, code, { onStatus = () => {}, timeoutMs = 8 * 60 * 1000, pollMs = 3000 } = {}) {
    const bytes = new TextEncoder().encode(code).length;
    if (bytes > MAX_CODE_BYTES) {
      return { ok: false, error: `The code is too long to build on GitHub (${MAX_CODE_BYTES / 1024} KB at most). Use a build server for code this big.` };
    }
    const branch = await this.ensureWorkflow();
    if (this.justInstalled) onStatus(`Added the build workflow to ${this.name}`);
    this.justInstalled = false;

    const id = randomId();
    await this.dispatch(branch, { id, board: boardId, code: toBase64(code) });
    onStatus('Waiting for GitHub to start a machine');

    const deadline = this.now() + timeoutMs;
    let polls = 0;
    let announced = false;
    while (this.now() < deadline) {
      await this.sleep(pollMs);
      const result = await this.readResult(id);
      if (result) {
        await this.deleteResult(id);
        return result;
      }
      if (++polls % 3 === 0) {
        const run = await this.findRun(id);
        if (run?.status === 'in_progress' && !announced) {
          announced = true;
          onStatus('Building on GitHub');
        }
        if (run?.status === 'completed' && run.conclusion !== 'success') {
          // one last look, in case the result landed just before the run finished
          const late = await this.readResult(id);
          if (late) {
            await this.deleteResult(id);
            return late;
          }
          return { ok: false, error: `The build on GitHub stopped (${run.conclusion}). Its log is at ${run.html_url}` };
        }
      }
    }
    return { ok: false, error: `GitHub didn't finish the build in ${Math.round(timeoutMs / 60000)} minutes. Check the Actions tab of ${this.name} on GitHub.` };
  }
}
