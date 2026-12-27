#!/usr/bin/env bash
# Publishes the tags from the 2026-12-21 reorganization. The session that did the work could push
# branches but not tags (HTTP 403). Run once, inside a clone with push access. Safe to run again:
# existing tags are left alone.
set -euo pipefail
git fetch --quiet origin

tags=()
tag() { # name commit message
    git rev-parse -q --verify "refs/tags/$1" >/dev/null || git tag -a "$1" "$2" -m "$3"
    [ "$(git rev-parse "$1^{commit}")" = "$2" ] || { echo "$1 already points elsewhere; not touching it" >&2; exit 1; }
    tags+=("refs/tags/$1")
}

tag checkpoint/graphics-v2.9-wip     cf0716ee69c4e0dbd910397cc0132f6b652f79f3 Import\ V2.9\ build\ \(unfinished\ snapshot\)
tag checkpoint/graphics-v2.9.1       2ce51a92b72d7df104d1252cc54a09738f1242d1 Import\ V2.9.1\ build:\ Hardware\ Optimization\ Center\ and\ My\ Computers
tag checkpoint/graphics-v2.9.2       683422bab020e1f5375e117beddab8fc399bb8e9 Import\ V2.9.2\ build:\ Deep\ PC\ Optimization\ and\ Graphics\ Intelligence
tag checkpoint/graphics-v2.9.3       80c207c7de13e8e4abf99400ce5e08159d73844e "Import V2.9.3 build: Advanced Graphics Performance and Rendering Optimization"
tag checkpoint/pre-reorg-2026-12-21  6fd1cd719412747579cce7ef0be693715498aab4 Repository\ exactly\ as\ it\ was\ before\ the\ reorganization
tag engine-v1.0.0                    c71bcab759cb676bee954f537c1ca15f85e37189 Engine\ baseline:\ V2.8.1\ game\,\ no\ custom\ engine\ code
tag graphics-v1.0.0                  d3b96b63a01950c33a156a306e3a42f631fecf07 "Graphics baseline: build V2.9.3"
tag graphics-v1.0.1                  f3960d9b71da2c17fc64f838587d8ba342b29eac "Graphics 1.0.1: V2.9.3 with the Ultra Realism first-effect hitch fixed"
tag v1.5.0                           30416dfac46de9deb3c50771cd29a4d773d56c2d Valorant\ Game\ v1.5.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v1.7.0                           4e31a5d175049911e49e211a72588dbdfc1b5334 Valorant\ Game\ v1.7.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v1.8.1                           e4f62bec0b853d273c5a2b102d2c10aedbd2e4b8 Valorant\ Game\ v1.8.1\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v1.9.0                           c44bc8bee3849dd47875146032be2c92bb7ba91d Valorant\ Game\ v1.9.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v1.9.1                           11b494c613cba43d72b065657346407a22ac606a Valorant\ Game\ v1.9.1\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.0.0                           ee032e4e5db87bb5fe12718fe26cec9b4ff1e6b6 Valorant\ Game\ v2.0.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.1.0                           7f7044ea09ca11a565226b0468b0fe1f9850a791 Valorant\ Game\ v2.1.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.2.0                           b19aacfb6c115f846cc31d11bbb9b924b9c4d621 Valorant\ Game\ v2.2.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.3.0                           bb06bd9cd6998346ed2dee42cf0768f3efea6b57 Valorant\ Game\ v2.3.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.4.0                           142ead120c4382c8ba07a1ddec386ba35419a166 Valorant\ Game\ v2.4.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.4.1                           bd9a12b42be1ad823fa02808e5695501668714f1 Valorant\ Game\ v2.4.1\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.5.0                           bd9a12b42be1ad823fa02808e5695501668714f1 Valorant\ Game\ v2.5.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.7.0                           dce329dfb4d2425b12b483672b5c547fe8b80dbe Valorant\ Game\ v2.7.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.7.3                           4de050bc52a8cdf14115051439fc153ad840e15a Valorant\ Game\ v2.7.3\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.8.0                           bbe2ddb8399de0fd55c84689ca2352c2bf038df7 Valorant\ Game\ v2.8.0\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)
tag v2.8.1                           6fd1cd719412747579cce7ef0be693715498aab4 Valorant\ Game\ v2.8.1\ \(tag\ added\ 2026-12\ to\ an\ existing\ commit\)

git push origin "${tags[@]}"
