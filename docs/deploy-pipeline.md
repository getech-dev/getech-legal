# How a push reaches production

Written down because the scripts that do it live on the VPS and are in no
repository, so the only way to know what deploys — and what silently does not —
was to read `/usr/local/sbin/` over SSH.

## The shape

```
push to main
  → .github/workflows/deploy-legal.yml
  → ssh getech-deployer@161.129.65.119   (pinned host key, forced command, no shell)
  → sudo /usr/local/sbin/getech-legal-auto-deploy
  → . /usr/local/sbin/getech-deploy-common.sh
      takes /var/lock/getech-production-build.lock   (host-wide, not per pipeline)
      reads the sha, caps and unpacks the archive
      refuses to start if / has under 15 GiB free
      builds BOTH images before deploying either:
        Dockerfile         → 127.0.0.1:5000/getech-legal:<sha12>
        Dockerfile.worker  → 127.0.0.1:5000/getech-legal-worker:<sha12>-worker
      records both apps' current tags as rollback targets
      deploys qfxw14gx0cwyy0mtibucd46b → waits for finished → confirms it is running
      deploys kz5xkudrs1iy7jtibhxj8ntf → waits for finished → confirms it is running
      if the second fails, puts the first back and verifies that too
```

The admin repository has the same shape through `getech-admin-deployer` and
`/usr/local/sbin/getech-admin-auto-deploy`, building `Dockerfile` for the web
app and `Dockerfile.monitor` for the monitor. Both scripts are thin: they set
names and source the shared body, so locking, limits, waiting and rollback
cannot diverge between the two pipelines.

Tags are the first **12** characters of the commit. They were 7 for legal and 8
for admin, which is both inconsistent and not guaranteed unique — and these
tags are the rollback identity, so a collision would quietly overwrite an older
image and send a rollback to the wrong build. Git widens its own abbreviations
to keep them unique; this script cannot, so it takes a width with room to spare
instead of a guarantee it is unable to make.

## What was wrong, 2026-09-01

**The deployer built the web app only.** The repository has shipped a worker
from `Dockerfile.worker` for as long as the worker has existed, and nothing
deployed it. It ran a three-week-old image while main moved on. The heartbeat
and telemetry fix that shipped that day was committed, pushed, CI-green — and
simply not running, until it was built by hand.

A pipeline that deploys half a repository is worse than one that deploys none
of it: the half that moves makes it look like everything did. `git log` says
shipped, the site says shipped, and the worker is a month behind.

**The admin repository had no deploy workflow at all.** Both its applications
were three and four weeks behind for the same reason, and nobody had noticed
because nothing reports a version.

## Two rules this bought

**Every deployable artifact in a repo needs a line in the deployer.** Adding a
Dockerfile does not add a deployment.

**One build at a time, across every pipeline on the box.** The VPS has two
cores. Two concurrent `docker build` runs took it far enough down that the SSH
session was reset mid-build — the images finished, but the connection reporting
on them did not, which reads exactly like a failed build.

## What the review found on top, same day

The work above was reviewed before it was trusted, and it did not survive
intact. Five things were wrong; all five are fixed in
`/usr/local/sbin/getech-deploy-common.sh`, which both pipelines now share
precisely so they cannot drift apart on any of it.

**Green did not mean deployed.** `queue_application_deployment` enqueues and
returns. Every deploy before 2026-09-01 reported success the instant Coolify
accepted the request, so a deployment that then failed was indistinguishable
from one that worked. Coolify's own queue table held **8 rows with
`status=failed`**, and not one of them had ever turned a pipeline red. The
script now polls `ApplicationDeploymentQueue` by deployment id and exits
non-zero on `failed`, `cancelled` or a 15-minute timeout.

**A missing second Dockerfile exited 0.** The rule directly above says half a
repository deployed is worse than none — and the deployer did exactly that,
deliberately, on my own instruction two commits earlier. That is now fatal
(exit 67). Rolling back to a commit predating the second app is a deliberate
human act, not a silent branch of an automated deploy.

**Both applications were built before either was deployed.** The old order
built and deployed the web app, then built the second one — so a failure in the
second build left the two apps on different commits with the run already green
for the first.

**Each pipeline took its own lock.** `getech-admin-auto-deploy.lock` and
`getech-legal-auto-deploy.lock` are different files, so an admin push and a
legal push could build simultaneously on those two cores — the exact condition
that reset an SSH session above. GitHub `concurrency` groups cannot fix this;
they are per repository by definition. Both scripts now take
`/var/lock/getech-production-build.lock`.

**The archive was unbounded.** `cat > "$archive"` read until EOF, so anyone
holding a deploy key could fill the root filesystem without ever getting a
shell. Capped at 256 MiB, roughly 40x the real tree.

## What the forced command does and does not protect

It stops a leaked key becoming an **interactive shell**. It does not stop a
leaked key deploying **arbitrary code**: the 40-hex check validates the shape of
the SHA it is told, and the tarball that follows is whatever the caller sent.
Nothing proves those bytes are that commit, or that the commit is reachable from
`main`.

So the honest threat model is: whoever holds `GETECH_ADMIN_DEPLOY_SSH_KEY` or
`GETECH_LEGAL_DEPLOY_SSH_KEY` can run code of their choosing in these images,
against production data. Treat both as production credentials, not as
conveniences. Closing this properly means the box fetching the commit itself
with a read-only repo credential and verifying it is an ancestor of
`origin/main`, rather than trusting bytes on stdin.

**Host keys are pinned.** Both workflows used
`ssh-keyscan -H <ip> >> known_hosts`, which trusts whatever answers on that
address at the moment it connects — `ssh-keyscan(1)` says its output must be
verified out of band. The host key is now a literal in each workflow, with
`StrictHostKeyChecking=yes`. If the VPS is rebuilt, that line must be updated
by hand, on purpose.

**`actions/checkout` is pinned to a commit,** not the movable `v4` tag: it runs
immediately before the deploy key is written to disk.

## What the second review found

The fixes above were reviewed again before being trusted, and again did not
survive intact.

**Building both images first did not make it atomic.** The primary is live
before the secondary is even attempted, so a secondary failure still left
production split across two commits — with the run red, which is better, but
the state is what matters. Both applications' current tags are now recorded
before anything moves, and a secondary failure puts the primary back and
verifies it. Production ends on one commit or the other.

**`finished` did not mean serving.** It is Coolify's word about its own deploy
job; a container that starts and immediately crash-loops still reaches it. The
expected image must now appear in `docker ps` and still be there 15 seconds
later. That is not a health check — it catches a crash loop, not a running
process that serves errors.

**The timeouts did not compose.** The legal job allowed 20 minutes while the
server could legitimately spend longer than that waiting on the lock alone, and
`flock` had no deadline at all, so a blocked deploy would die at the runner's
timeout with no explanation. Now: lock wait 20 min, deploy wait 5 min each
(observed deploys finish in 10–30s), container check 2 min each — 44 min worst
case inside a 60 minute job.

**`docker exec ... | tail -1` hid its own failures.** POSIX `sh` reports the
exit status of the *last* command in a pipeline and has no `pipefail`, so a
failed `docker exec` looked like a successful `tail`. A status query that
failed was read as "unknown status" and burned the whole polling budget while
holding the host-wide lock. Output now goes to a file and the status is
checked directly.

**A build could start with no room to finish.** The disk is at 71% with no
garbage collection anywhere, and each release adds two images. The script now
refuses to start under 15 GiB free and says so, rather than dying part-way
through a build.

## The credential, and what it cost to leave it out

The admin workflow authenticates with the repository secret
`GETECH_ADMIN_DEPLOY_SSH_KEY`. It is set on `getech-dev/getech-admin` as of
2026-09-01 and proven: two pushes to main deployed both admin applications
from the pipeline, not by hand.

For a day before that it was NOT set, and the shape of that failure is worth
keeping. The workflow existed, was committed, was on main, and every push ran
it — straight into a red X nobody was reading, because CI was already red for
an unrelated reason (see below). A pipeline missing one secret looks exactly
like a pipeline that works, right up until you check what is running.

To confirm the key in GitHub is the key the box will accept, compare
fingerprints rather than contents:

```bash
ssh-keygen -lf /c/Users/Ife/getech-admin-deploy-key.txt
ssh root@161.129.65.119 "ssh-keygen -lf /home/getech-admin-deployer/.ssh/authorized_keys"
```

Both must print the same `SHA256:` value. Neither command prints the key.

## Re-running a deploy

Both workflows fire on push to main, and on nothing else.

`workflow_dispatch` was added to the admin workflow on 2026-09-01 and removed
the same day. The reasoning for adding it was simply wrong: GitHub lets the
caller pick the ref, and `GITHUB_SHA` becomes that ref's head, so a dispatch
could ship an unmerged branch straight to production — in a repo whose rule is
work on a branch, merge to main. And the problem it claimed to solve was
already solved, because
[re-running a run replays it with the original `GITHUB_SHA`](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

```bash
gh run list  --repo getech-dev/getech-admin --limit 5
gh run rerun <run-id> --repo getech-dev/getech-admin
```

A YAML `if:` guard would not have been a real fix either: on a dispatch the
workflow file comes from the selected ref, so the guard travels with the branch
it is supposed to police. The server-side control is a GitHub **Environment**
holding the secret with a deployment branch policy limited to `main`. Not yet
configured.

## Checking what is actually running

```bash
ssh -i ~/.ssh/id_ed25519_getech_dev root@161.129.65.119 \
  "docker ps --format '{{.Image}}\t{{.Status}}' | grep getech"
```

The tag is the commit. If it does not match `git rev-parse --short HEAD`, that
application did not deploy, whatever the pipeline said.
