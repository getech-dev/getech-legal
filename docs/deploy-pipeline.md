# How a push reaches production

Written down because the scripts that do it live on the VPS and are in no
repository, so the only way to know what deploys — and what silently does not —
was to read `/usr/local/sbin/` over SSH.

## The shape

```
push to main
  → .github/workflows/deploy-legal.yml
  → ssh getech-deployer@161.129.65.119   (forced command, no shell)
  → sudo /usr/local/sbin/getech-legal-auto-deploy
      builds Dockerfile          → 127.0.0.1:5000/getech-legal:<sha7>
      deploys Coolify app        qfxw14gx0cwyy0mtibucd46b  (getech-legal-web)
      builds Dockerfile.worker   → 127.0.0.1:5000/getech-legal-worker:<sha7>-worker
      deploys Coolify app        kz5xkudrs1iy7jtibhxj8ntf  (getech-legal-worker)
```

The admin repository has the same shape through `getech-admin-deployer` and
`/usr/local/sbin/getech-admin-auto-deploy`, building `Dockerfile` for the web
app and `Dockerfile.monitor` for the monitor.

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
Dockerfile does not add a deployment. Both scripts now skip a missing
Dockerfile with a message on stderr rather than failing, so an older commit
still deploys what it does have.

**One build at a time.** The VPS has two cores. Two concurrent `docker build`
runs took it far enough down that the SSH session was reset mid-build — the
images finished, but the connection reporting on them did not, which reads
exactly like a failed build.

## Checking what is actually running

```bash
ssh -i ~/.ssh/id_ed25519_getech_dev root@161.129.65.119 \
  "docker ps --format '{{.Image}}\t{{.Status}}' | grep getech"
```

The tag is the commit. If it does not match `git rev-parse --short HEAD`, that
application did not deploy, whatever the pipeline said.
