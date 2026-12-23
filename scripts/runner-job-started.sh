#!/bin/bash
# The job-started hook of a self-hosted runner: it stops a job that somebody
# without write access to the repository could have written (SIG-1401).
#
# A `pull_request` run uses the pull request's own workflow files, so nothing in
# a workflow keeps a fork off these runners: the fork can edit it. This file is
# what a fork cannot edit, once a root-owned copy of it is installed outside the
# runner's directory and named by `ACTIONS_RUNNER_HOOK_JOB_STARTED` in the
# runner's `.env`. The install steps, and what this does not cover, are under "A
# job-started hook keeps a fork off the self-hosted runners" in
# `packages/sigil/src/testing/AGENTS.md`.
#
# Exiting non-zero is not enough. A failed hook is a failed step, and the runner
# goes on to run every later step whose condition is `always()` or `failure()`,
# which the author of the workflow chooses. So a refusal kills `Runner.Worker`,
# the process that runs the job's steps, which is this script's parent.
#
# `RUNNER_GUARD_NEXT_HOOK`, set in the same `.env`, names a job-started script to
# run after this one has let the job through.

allowed=
why='the hook stopped before it had decided'

# Only the direct parent is looked at, and never an ancestor further up: the
# tests run this script inside a runner's own job, where one of those is the
# worker running the tests.
parent_is_worker() {
  case "$(ps -o comm= -p "$PPID" 2>/dev/null)" in
    *Runner.Worker) return 0 ;;
    *) return 1 ;;
  esac
}

# Every way out goes through here, so a failed command or a signal refuses too.
finish() {
  status=$?
  if [ -n "$allowed" ]; then
    exit "$status"
  fi
  # the kill has to be reached whatever becomes of the line that says why: with
  # `bash -e`, a write that failed would end the trap here
  set +e
  trap '' PIPE
  # asked before anything is written: bash keeps what it failed to write and can
  # put it in front of what `ps` answers
  worker=
  if parent_is_worker; then
    worker=1
  fi
  echo "::error title=Job refused by the runner::$why"
  if [ -n "$worker" ]; then
    kill -KILL "$PPID"
  else
    echo "::warning title=Job not stopped::Runner.Worker is not this hook's parent, so steps with always() or failure() still run"
  fi
  exit 1
}

trap finish EXIT
trap 'exit 1' HUP INT TERM

# The runner's own `PATH` holds directories that the runner user can write.
runner_path=$PATH
PATH=/usr/bin:/bin

# One string out of the event, or nothing when it is not there, not a string, or
# the file is not one JSON value. The event holds text a stranger wrote, so it
# takes a JSON parser to read it.
event_string() {
  jq -rs "select(length == 1) | .[0] | $1 | strings" <"$GITHUB_EVENT_PATH" 2>/dev/null
}

decide() {
  if [ ! -f "${GITHUB_EVENT_PATH:-}" ] || [ ! -r "${GITHUB_EVENT_PATH:-}" ]; then
    why='the event file cannot be read'
    return
  fi
  case "${GITHUB_EVENT_NAME:-}" in
    # each takes write access to cause
    push | schedule | workflow_dispatch)
      allowed=1
      return
      ;;
    pull_request | pull_request_target | pull_request_review | pull_request_review_comment)
      field=.pull_request.head.repo.full_name
      ;;
    workflow_run)
      field=.workflow_run.head_repository.full_name
      ;;
    *)
      why="the event '${GITHUB_EVENT_NAME:-}' is not one this runner takes"
      return
      ;;
  esac
  if ! command -v jq >/dev/null; then
    why='there is no jq in /usr/bin or /bin to read the event with'
    return
  fi
  head=$(event_string "$field") || head=
  if [ -n "${GITHUB_REPOSITORY:-}" ] && [ "$head" = "$GITHUB_REPOSITORY" ]; then
    allowed=1
  else
    why="the head repository of this $GITHUB_EVENT_NAME run is not ${GITHUB_REPOSITORY:-known}"
  fi
}

decide
if [ -z "$allowed" ]; then
  exit 1
fi

echo "Job allowed: $GITHUB_EVENT_NAME of ${GITHUB_REPOSITORY:-}"
if ! parent_is_worker; then
  echo "::warning title=Runner hook cannot stop a job::Runner.Worker is not this hook's parent, so a refused job would still run its always() steps"
fi

PATH=$runner_path
if [ -n "${RUNNER_GUARD_NEXT_HOOK:-}" ]; then
  /bin/bash -e "$RUNNER_GUARD_NEXT_HOOK"
fi
