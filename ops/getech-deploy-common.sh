# Shared body for the two Coolify deploy forced commands. Sourced, not run.
#
# Callers set, before sourcing:
#   PIPELINE      short name for messages, e.g. "admin"
#   PRIMARY_*     image repo / coolify uuid for the app built from ./Dockerfile
#   SECONDARY_*   the same for the app built from a second Dockerfile,
#                 plus SECONDARY_FILE and SECONDARY_TAG_SUFFIX
#
# ---------------------------------------------------------------------------
# WHY THIS FILE EXISTS
#
# Both pipelines used to have their own copy of this logic and drifted apart on
# every detail that mattered: one deployed a worker, the other did not; each
# took its own lock on a two-core box; neither waited for the deployment it had
# asked for. One body, sourced twice, is the only thing that keeps them honest.
#
# WHAT IS DELIBERATE HERE, IN THE ORDER IT BURNED SOMEONE
#
# 1. ONE LOCK FOR THE WHOLE BOX, WITH A DEADLINE. Two concurrent docker builds
#    have already taken this host far enough down to reset an in-flight ssh
#    session. Repository-level GitHub concurrency groups cannot help: they are
#    per repository by definition. The wait is bounded so a blocked deploy says
#    so instead of dying at the runner's own timeout with no explanation.
#
# 2. THE ARCHIVE IS CAPPED. `cat > file` read until EOF, so anyone holding a
#    deploy key could fill / and take the box down without ever getting a
#    shell.
#
# 3. BUILD EVERYTHING BEFORE DEPLOYING ANYTHING, THEN ROLL BACK IF THE SECOND
#    DEPLOY FAILS. Building first removes the common split; it does not remove
#    all of it, because the primary is live before the secondary is attempted.
#    So the previous tags are recorded first and the primary is put back if the
#    secondary fails. Production ends on one commit or the other, never half of
#    each.
#
# 4. A MISSING SECOND DOCKERFILE IS FATAL. It used to warn and exit 0, which is
#    the precise failure this pipeline exists to prevent: half a repository
#    deployed, reported green.
#
# 5. THE DEPLOYMENT IS WAITED ON, AND THEN THE CONTAINER IS LOOKED AT.
#    `queue_application_deployment` only enqueues; the queue table held 8 rows
#    with status=failed, none of which had ever turned a pipeline red. But
#    `finished` only means Coolify's deploy job completed — a container that
#    starts and immediately crash-loops still gets there. So after `finished`,
#    the expected image must actually be running, and still be running a few
#    seconds later.
#
# 6. FAILURES OF `docker exec` ARE NOT SWALLOWED. POSIX sh reports the exit
#    status of the LAST command in a pipeline, so `docker exec ... | tail -1`
#    returns tail's success even when docker failed. There is no `pipefail` in
#    POSIX sh. Output goes to a file and the status is checked directly.

set -eu

MAX_ARCHIVE_BYTES=268435456
MIN_FREE_KIB=15728640           # 15 GiB; two builds plus two pushes need room
LOCK_WAIT_SECONDS=1200
DEPLOY_TIMEOUT_SECONDS=300      # observed deployments finish in 10-20s
SETTLE_SECONDS=15
RUNNING_TIMEOUT_SECONDS=120
POLL_SECONDS=5

# Twelve characters, not seven or eight. A short prefix is not guaranteed
# unique, and these tags are the rollback identity: a collision would silently
# overwrite the older image and send a rollback to the wrong build. Git widens
# its own abbreviations to keep them unique and this script cannot, so it takes
# a width with room to spare rather than a guarantee it cannot make.
SHA_LEN=12

# --- one production build at a time, across every pipeline on this host
exec 9>/var/lock/getech-production-build.lock
if ! flock -w "$LOCK_WAIT_SECONDS" 9; then
  echo "Another production build held the lock for ${LOCK_WAIT_SECONDS}s" >&2
  exit 75
fi

IFS= read -r commit_sha
if ! printf '%s' "$commit_sha" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "Invalid commit SHA" >&2
  exit 64
fi

free_kib=$(df -Pk / | awk 'NR==2 {print $4}')
if [ "$free_kib" -lt "$MIN_FREE_KIB" ]; then
  echo "Only ${free_kib}KiB free on /; need ${MIN_FREE_KIB}KiB to build safely" >&2
  echo "Nothing was changed. Reclaim space before deploying." >&2
  exit 74
fi

short_sha=$(printf '%s' "$commit_sha" | cut -c1-"$SHA_LEN")
release_dir=$(mktemp -d "/root/getech-$PIPELINE-release-XXXXXXXX")
trap 'rm -rf -- "$release_dir"' EXIT HUP INT TERM
archive="$release_dir/source.tar"
source_dir="$release_dir/source"
mkdir "$source_dir"

# One byte over the cap is read deliberately, so "fits" and "was truncated" are
# distinguishable rather than assumed.
head -c $((MAX_ARCHIVE_BYTES + 1)) > "$archive" || true
archive_bytes=$(wc -c < "$archive")
if [ "$archive_bytes" -gt "$MAX_ARCHIVE_BYTES" ]; then
  echo "Archive exceeds $MAX_ARCHIVE_BYTES bytes" >&2
  exit 66
fi

# Names only. This does NOT make tar safe by itself: the real protections are
# that source_dir is a freshly created empty directory and that GNU tar refuses
# to extract a member through a symlink delivered in the same archive (verified
# against tar 1.35 on this host, 2026-09-01). Keep both properties if this
# moves to another host or another tar.
if tar -tf "$archive" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  echo "Unsafe archive path" >&2
  exit 65
fi

tar -xf "$archive" -C "$source_dir" --no-same-owner
rm -f "$archive"

test -f "$source_dir/Dockerfile"
if [ ! -f "$source_dir/$SECONDARY_FILE" ]; then
  echo "$SECONDARY_FILE missing in $short_sha — refusing to deploy half of $PIPELINE" >&2
  exit 67
fi

# --- talking to Coolify -----------------------------------------------------

# Runs PHP inside the coolify container and echoes its last line of output.
# Returns non-zero if docker/tinker itself failed, which a pipeline into `tail`
# would have hidden.
coolify_eval() {
  _php=$1
  _out="$release_dir/coolify.out"
  _payload=$(printf '%s' "$_php" | sed "s/__UUID__/${2:-}/g; s/__TAG__/${3:-}/g; s/__DEPLOYMENT__/${4:-}/g" | base64 -w0)
  if ! docker exec coolify php artisan tinker \
        --execute="eval(base64_decode('$_payload'));" > "$_out" 2>"$_out.err"; then
    echo "coolify_eval: docker exec failed:" >&2
    tail -n 3 "$_out.err" >&2 || true
    return 1
  fi
  tr -d '\r' < "$_out" | tail -n 1
}

QUEUE_PHP='$app=App\Models\Application::where("uuid","__UUID__")->firstOrFail(); $app->docker_registry_image_tag="__TAG__"; $app->save(); $deploymentUuid=new_public_id(); queue_application_deployment(application:$app,deployment_uuid:$deploymentUuid,force_rebuild:true,is_api:false); echo $deploymentUuid;'
STATUS_PHP='$r=App\Models\ApplicationDeploymentQueue::where("deployment_uuid","__DEPLOYMENT__")->first(); echo $r ? $r->status : "missing";'
TAG_PHP='echo App\Models\Application::where("uuid","__UUID__")->firstOrFail()->docker_registry_image_tag;'

current_tag() { coolify_eval "$TAG_PHP" "$1" "" ""; }

# Queue a deployment and block until Coolify says what happened to it.
queue_and_wait() {
  _uuid=$1
  _tag=$2
  _label=$3

  _deployment=$(coolify_eval "$QUEUE_PHP" "$_uuid" "$_tag" "")
  case "$_deployment" in
    "" | *[!a-zA-Z0-9]*)
      echo "$_label: could not read a deployment id back from Coolify" >&2
      return 1
      ;;
  esac
  echo "$_label: queued deployment $_deployment for tag $_tag"

  _waited=0
  _status=unknown
  while [ "$_waited" -lt "$DEPLOY_TIMEOUT_SECONDS" ]; do
    _status=$(coolify_eval "$STATUS_PHP" "" "" "$_deployment") || return 1
    case "$_status" in
      finished)
        echo "$_label: deployment $_deployment finished after ${_waited}s"
        return 0
        ;;
      failed | cancelled | cancelled-by-user | missing)
        echo "$_label: deployment $_deployment reported '$_status' after ${_waited}s" >&2
        return 1
        ;;
    esac
    sleep "$POLL_SECONDS"
    _waited=$((_waited + POLL_SECONDS))
  done

  echo "$_label: deployment $_deployment still '$_status' after ${_waited}s" >&2
  return 1
}

# `finished` is Coolify's word about its own job. This is the container's.
#
# KNOWN LIMIT: this matches on the image tag, so redeploying a commit that is
# ALREADY running can be satisfied by the outgoing container during the swap.
# Normal operation gives every commit its own tag and is unaffected; it only
# weakens a deliberate redeploy of the same commit, which is a smoke test, not
# a release. Matching on container id would need Coolify to tell us which
# container it just started, and it does not.
verify_running() {
  _image=$1
  _label=$2
  _waited=0
  while [ "$_waited" -lt "$RUNNING_TIMEOUT_SECONDS" ]; do
    if docker ps --format '{{.Image}}' | grep -Fxq "$_image"; then
      # Present is not the same as staying up: a crash-looping container is
      # briefly present on every restart.
      sleep "$SETTLE_SECONDS"
      if docker ps --format '{{.Image}}' | grep -Fxq "$_image"; then
        echo "$_label: $_image is running and still up ${SETTLE_SECONDS}s later"
        return 0
      fi
      echo "$_label: $_image appeared and then went away — crash loop?" >&2
      return 1
    fi
    sleep "$POLL_SECONDS"
    _waited=$((_waited + POLL_SECONDS))
  done
  echo "$_label: $_image never appeared in docker ps after ${_waited}s" >&2
  return 1
}

deploy_app() {
  queue_and_wait "$1" "$2" "$4" && verify_running "$3" "$4"
}

# Rebuild the ingest sidecar on the image just deployed.
#
# WHY. `getech-authority-store` is not an idle container: it holds /app/*.mjs
# from the worker image, the corpus disk at /authority-store, and the full app
# environment, and it is where ingest and embedding runs execute
# (docs/authority-corpus-archive.md, docs/prompts/embedding-search-handoff.md).
# Nothing ever updated it, so `docker exec getech-authority-store node
# /app/<script>` was running whatever code shipped the day it was created —
# three weeks stale by the time anyone noticed.
#
# Its environment is copied from the container being replaced rather than
# written down here, so no credential is ever stored in this repository. Only
# the variables the CONTAINER adds are carried over; the image's own PATH and
# NODE_VERSION are left to the new image, which is the point of rebuilding.
#
# NON-FATAL, deliberately, and this is NOT the "skip and exit 0" mistake logged
# above. That one skipped deploying half of PRODUCTION. This is developer
# tooling, the release is already complete and verified by the time it runs,
# and the previous container is put back if the new one does not come up.
refresh_sidecar() {
  _name=$1
  _image=$2
  _commit=$3

  docker inspect "$_name" >/dev/null 2>&1 || {
    echo "sidecar $_name does not exist; nothing to refresh" >&2
    return 0
  }

  _envfile="$release_dir/sidecar.env"
  docker inspect "$_name" --format '{{range .Config.Env}}{{println .}}{{end}}' | sort > "$release_dir/old.env"
  docker image inspect "$_image" --format '{{range .Config.Env}}{{println .}}{{end}}' | sort > "$release_dir/img.env"
  comm -23 "$release_dir/old.env" "$release_dir/img.env" | grep -v '^SOURCE_COMMIT=' > "$_envfile"
  printf 'SOURCE_COMMIT=%s\n' "$_commit" >> "$_envfile"

  _mounts=$(docker inspect "$_name" --format '{{range .Mounts}}-v {{.Source}}:{{.Destination}} {{end}}')
  _network=$(docker inspect "$_name" --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' | awk '{print $1}')
  _restart=$(docker inspect "$_name" --format '{{.HostConfig.RestartPolicy.Name}}')

  docker rename "$_name" "$_name-previous" || {
    echo "sidecar $_name could not be renamed; leaving it alone" >&2
    return 0
  }

  # Snapshot whatever is loose in the old container's /app before it is
  # destroyed. THIS IS NOT PARANOIA. The first run of this function deleted 21
  # ad-hoc .mjs scripts that existed ONLY in that container's writable layer:
  # they were in neither the old image nor the new one, nobody had inventoried
  # them, and `docker rm` is where they ended. Three of the five whose names
  # were even observed could not be recovered from anywhere on the host.
  # A container's writable layer is not storage. This tar is the apology.
  _backup_dir=/var/lib/getech-authority/sidecar-backups
  mkdir -p "$_backup_dir"
  if docker exec "$_name-previous" sh -c 'cd /app && ls *.mjs *.sh *.py' >/dev/null 2>&1; then
    if docker exec "$_name-previous" sh -c 'cd /app && tar -cf - *.mjs *.sh *.py 2>/dev/null' \
         > "$_backup_dir/app-loose-$(date +%Y%m%d-%H%M%S).tar" 2>/dev/null; then
      echo "sidecar $_name: loose /app files archived under $_backup_dir"
    fi
  fi

  # shellcheck disable=SC2086  # _mounts must word-split into -v pairs
  if docker run -d --name "$_name" --env-file "$_envfile" $_mounts \
       --network "$_network" --restart "$_restart" \
       "$_image" sleep infinity >/dev/null 2>&1 &&
     docker ps --format '{{.Names}}' | grep -Fxq "$_name"; then

    # Put the repo's scripts into /app, so the documented
    # `docker exec <sidecar> node /app/<script>` pattern works against code
    # that came from git rather than code someone once copied in by hand.
    # Dockerfile.worker does not ship scripts/, which is exactly why the old
    # container had become the only copy of anything kept there.
    if [ -d "$source_dir/scripts" ]; then
      if tar -C "$source_dir/scripts" -cf - . | docker cp - "$_name:/app/"; then
        echo "sidecar $_name: scripts/ from $short_sha copied to /app"
      else
        echo "sidecar $_name: WARNING could not copy scripts/ into /app" >&2
      fi
    fi

    docker rm -f "$_name-previous" >/dev/null 2>&1 || true
    echo "sidecar $_name rebuilt on $_image"
  else
    docker rm -f "$_name" >/dev/null 2>&1 || true
    docker rename "$_name-previous" "$_name" || true
    docker start "$_name" >/dev/null 2>&1 || true
    echo "sidecar $_name refresh FAILED; the previous container was put back" >&2
  fi
  rm -f "$_envfile" "$release_dir/old.env" "$release_dir/img.env"
}

# --- build both images first, one at a time (2 cores), deploying neither yet
primary_image="127.0.0.1:5000/$PRIMARY_REPO:$short_sha"
secondary_tag="$short_sha$SECONDARY_TAG_SUFFIX"
secondary_image="127.0.0.1:5000/$SECONDARY_REPO:$secondary_tag"

docker build --pull --label "org.opencontainers.image.revision=$commit_sha" \
  -t "$primary_image" "$source_dir"
docker build --pull --label "org.opencontainers.image.revision=$commit_sha" \
  -f "$source_dir/$SECONDARY_FILE" -t "$secondary_image" "$source_dir"

docker push "$primary_image"
docker push "$secondary_image"

# --- only now does anything in production move
previous_primary_tag=$(current_tag "$PRIMARY_UUID")
previous_secondary_tag=$(current_tag "$SECONDARY_UUID")
echo "$PIPELINE: rollback targets are primary=$previous_primary_tag secondary=$previous_secondary_tag"

deploy_app "$PRIMARY_UUID" "$short_sha" "$primary_image" "$PIPELINE-primary"

if ! deploy_app "$SECONDARY_UUID" "$secondary_tag" "$secondary_image" "$PIPELINE-secondary"; then
  echo "$PIPELINE: secondary failed after primary was already live" >&2

  # A rollback that is merely requested is worth no more than a deploy that is
  # merely queued, so it goes through the same wait-and-look-at-the-container
  # path. If there is nothing to roll back TO, say so rather than deploying an
  # empty tag.
  if [ -z "$previous_primary_tag" ]; then
    echo "$PIPELINE: NO ROLLBACK TARGET — Coolify had no previous tag for the primary." >&2
    echo "$PIPELINE: production is split: primary on $short_sha, secondary on $previous_secondary_tag. Fix by hand." >&2
    exit 1
  fi

  echo "$PIPELINE: putting primary back on $previous_primary_tag" >&2
  if deploy_app "$PRIMARY_UUID" "$previous_primary_tag" \
       "127.0.0.1:5000/$PRIMARY_REPO:$previous_primary_tag" "$PIPELINE-primary-rollback"; then
    echo "$PIPELINE: primary rolled back and verified running; production is whole, on the old commit" >&2
  else
    echo "$PIPELINE: ROLLBACK FAILED. Production is split: primary on $short_sha, secondary on $previous_secondary_tag. Fix by hand." >&2
  fi
  exit 1
fi

echo "$PIPELINE: both applications are running $commit_sha"

# Optional, and only set by the pipeline that owns a sidecar built from the
# secondary image. Runs last, after production is whole and verified.
if [ -n "${SIDECAR_NAME:-}" ]; then
  refresh_sidecar "$SIDECAR_NAME" "$secondary_image" "$commit_sha"
fi
