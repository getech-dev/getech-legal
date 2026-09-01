# The deploy scripts that live on the VPS

`docs/deploy-pipeline.md` opens by complaining that the scripts which put this
repository into production exist only in `/usr/local/sbin/` on the box, so the
only way to know what deploys — and what silently does not — was to read them
over SSH. That is how a pipeline shipped half a repository for three weeks
without anyone being able to see it.

These are those scripts. This directory is the source of truth; the copies on
the VPS are deployments of it.

| file | installed as | mode |
|---|---|---|
| `getech-deploy-common.sh` | `/usr/local/sbin/getech-deploy-common.sh` | `root:root 0644` |
| `getech-legal-auto-deploy` | `/usr/local/sbin/getech-legal-auto-deploy` | `root:root 0755` |
| `getech-admin-auto-deploy` | `/usr/local/sbin/getech-admin-auto-deploy` | `root:root 0755` |

The admin script is checked in **here**, in the legal repository, even though it
deploys the admin repository. One directory holding both is what stops them
drifting apart, which is the failure the shared `getech-deploy-common.sh`
exists to prevent. The admin repo has no copy.

## They are not run directly

Each is the forced command on a deploy key. Nothing else about the account can
be used — see `docs/deploy-pipeline.md` for the full path from push to
container, and for what the forced command does and does not protect.

```
restrict,command="sudo -n /usr/local/sbin/getech-legal-auto-deploy" ssh-ed25519 ...
```

`restrict` rather than a hand-written list of `no-*` options, because it also
covers any restriction OpenSSH adds in a future release.

## Installing a change

Mode and owner matter: the deployer accounts must not be able to write a file
that runs as root.

```bash
scp ops/getech-deploy-common.sh root@161.129.65.119:/root/stage-common.sh
ssh root@161.129.65.119 \
  'install -o root -g root -m 0644 /root/stage-common.sh /usr/local/sbin/getech-deploy-common.sh && \
   sh -n /usr/local/sbin/getech-admin-auto-deploy && \
   sh -n /usr/local/sbin/getech-legal-auto-deploy'
```

`sh -n` both wrappers afterwards, not just the file you changed: they source
the common body, so a syntax error in it breaks both pipelines at once.

Back up before replacing. `/root/deploy-script-backups/<timestamp>/` holds the
previous versions plus the matching `authorized_keys` and sudoers files.

## Verifying a change actually took

```bash
ssh root@161.129.65.119 "docker ps --format '{{.Image}}\t{{.Status}}' | grep getech"
```

The tag is the commit. The scripts now wait for Coolify to report
`status=finished` before exiting 0, so a green pipeline means the deployment
landed rather than merely that it was accepted — but the tags are still the
thing to check when something looks wrong.
