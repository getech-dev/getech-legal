# Shared body for the two Coolify deploy forced commands. Sourced, not run.
#
# Callers set, before sourcing:
#   PIPELINE      short name for messages, e.g. "admin"
#   SHA_LEN       characters of the commit sha used as the image tag
#   PRIMARY_*     image repo / coolify uuid for the app built from ./Dockerfile
#   SECONDARY_*   the same for the app built from a second Dockerfile,
#                 plus SECONDARY_FILE and SECONDARY_TAG_SUFFIX
#
# WHAT CHANGED ON 2026-09-01, AND WHY.
#
# 1. ONE LOCK FOR THE WHOLE BOX. Each pipeline used to take its own lock file,
#    so an admin push and a legal push could build at the same time. This is a
#    2-core box and two concurrent docker builds have already taken it far
#    enough down to reset an in-flight ssh session. Repository-level GitHub
#    concurrency groups do not help: they are per repository by definition.
#
# 2. THE ARCHIVE IS CAPPED. `cat > file` accepted bytes until EOF, so anyone
#    holding the deploy key could fill / and take the box down without ever
#    getting a shell. 256 MiB is roughly 40x the real source tree.
#
# 3. BUILD EVERYTHING BEFORE DEPLOYING ANYTHING. The old order was
#    build-web, deploy-web, build-secondary, deploy-secondary, so a failure in
#    the second build left the two applications on different commits with the
#    workflow already green for the first one.
#
# 4. A MISSING SECONDARY DOCKERFILE IS NOW FATAL. This reverses a decision
#    logged in this file's predecessor ("skipped rather than failed, so an
#    older commit still deploys the web app"). That skip exited 0, which is the
#    precise failure this pipeline exists to prevent: half a repository
#    deployed, reported as success. Rolling back to a commit that predates the
#    second app is a deliberate act and belongs in a human's hands, not in a
#    silent branch of an automated deploy.
#
# 5. THE DEPLOYMENT IS WAITED ON. `queue_application_deployment` only enqueues.
#    Every run before today reported success the moment Coolify accepted the
#    request, so a failed deployment was indistinguishable from a good one:
#    the queue table holds 8 rows with status=failed, and not one of them
#    turned a pipeline red. The tag is now confirmed to have reached
#    status=finished before this script exits 0.

set -eu

MAX_ARCHIVE_BYTES=268435456
DEPLOY_TIMEOUT_SECONDS=900
POLL_SECONDS=5

# One lock for every production build on this host, not one per pipeline.
exec 9>/var/lock/getech-production-build.lock
flock 9

IFS= read -r commit_sha
if ! printf '%s' "$commit_sha" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "Invalid commit SHA" >&2
  exit 64
fi

short_sha=$(printf '%s' "$commit_sha" | cut -c1-"$SHA_LEN")
release_dir=$(mktemp -d "/root/getech-$PIPELINE-release-XXXXXXXX")
trap 'rm -rf -- "$release_dir"' EXIT HUP INT TERM
archive="$release_dir/source.tar"
source_dir="$release_dir/source"
mkdir "$source_dir"

# One byte over the cap is read deliberately, so the difference between "fits"
# and "was truncated" is observable rather than assumed.
head -c $((MAX_ARCHIVE_BYTES + 1)) > "$archive" || true
archive_bytes=$(wc -c < "$archive")
if [ "$archive_bytes" -gt "$MAX_ARCHIVE_BYTES" ]; then
  echo "Archive exceeds $MAX_ARCHIVE_BYTES bytes" >&2
  exit 66
fi

# Names only. This does NOT make tar safe by itself: the real protections are
# that source_dir is a freshly created empty directory and that GNU tar refuses
# to extract a member through a symlink delivered in the same archive (verified
# on tar 1.35 on this host, 2026-09-01). Keep both properties if this moves.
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

coolify_eval() {
  payload=$(printf '%s' "$1" | sed "s/__UUID__/${2:-}/g; s/__TAG__/${3:-}/g; s/__DEPLOYMENT__/${4:-}/g" | base64 -w0)
  docker exec coolify php artisan tinker --execute="eval(base64_decode('$payload'));" 2>/dev/null | tr -d '\r' | tail -n 1
}

QUEUE_PHP='$app=App\Models\Application::where("uuid","__UUID__")->firstOrFail(); $app->docker_registry_image_tag="__TAG__"; $app->save(); $deploymentUuid=new_public_id(); queue_application_deployment(application:$app,deployment_uuid:$deploymentUuid,force_rebuild:true,is_api:false); echo $deploymentUuid;'
STATUS_PHP='$r=App\Models\ApplicationDeploymentQueue::where("deployment_uuid","__DEPLOYMENT__")->first(); echo $r ? $r->status : "missing";'

# Queue a deployment and block until Coolify says what happened to it.
deploy_app() {
  uuid="$1"
  tag="$2"
  label="$3"

  deployment=$(coolify_eval "$QUEUE_PHP" "$uuid" "$tag" "")
  case "$deployment" in
    "" | *[!a-zA-Z0-9]*)
      echo "$label: could not read a deployment id back from Coolify" >&2
      return 1
      ;;
  esac
  echo "$label: queued deployment $deployment for tag $tag"

  waited=0
  while [ "$waited" -lt "$DEPLOY_TIMEOUT_SECONDS" ]; do
    status=$(coolify_eval "$STATUS_PHP" "" "" "$deployment")
    case "$status" in
      finished)
        echo "$label: deployment $deployment finished after ${waited}s"
        return 0
        ;;
      failed | cancelled | cancelled-by-user | missing)
        echo "$label: deployment $deployment reported $status after ${waited}s" >&2
        return 1
        ;;
    esac
    sleep "$POLL_SECONDS"
    waited=$((waited + POLL_SECONDS))
  done

  echo "$label: deployment $deployment still '$status' after ${waited}s" >&2
  return 1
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
deploy_app "$PRIMARY_UUID" "$short_sha" "$PIPELINE-primary"
deploy_app "$SECONDARY_UUID" "$secondary_tag" "$PIPELINE-secondary"

echo "$PIPELINE: both applications are running $commit_sha"
