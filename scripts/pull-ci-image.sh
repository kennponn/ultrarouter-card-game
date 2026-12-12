#!/bin/sh
set -eu

if [ "$#" -ne 1 ]; then
    printf '%s\n' 'Usage: sh scripts/pull-ci-image.sh IMAGE' >&2
    exit 64
fi

for attempt in 1 2 3; do
    if docker pull "$1"; then
        exit 0
    fi
    if [ "$attempt" -lt 3 ]; then
        delay=$((attempt * 5))
        printf 'Image pull failed (attempt %s/3); retrying in %s seconds.\n' "$attempt" "$delay" >&2
        sleep "$delay"
    fi
done

printf 'Unable to pull CI image after 3 attempts: %s\n' "$1" >&2
exit 1
