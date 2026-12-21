# Workflow and commit conventions

## Steps

1. Fetch with full history and tags. Start `work/<branch>/<topic>` from the permanent branch.
2. Change `game/valorant-fps.html` (and tests). One concern per commit.
3. Test the active build ([testing](testing.md)).
4. Update the branch's documents.
5. Open a pull request into the permanent branch you started from. Merge when CI and review are done.

## Commits

- Summary line: imperative, under about 72 characters, naming the area: `Weapons: fix Vandal recoil reset`.
- Body: why, what was tested, what was not.
- Keep gameplay, graphics and refactoring in separate commits. A focused commit can be cherry-picked to another branch; a mixed one usually cannot.
- Do not commit generated output (`tests/out/`, `node_modules/`), secrets or personal data. The repository is public.

## Names

| Thing | Pattern |
|---|---|
| Active build | `game/valorant-fps.html` |
| Temporary branch | `work/<main\|graphics\|engine>/<topic>` |
| Report | `docs/reports/<version or date>-<subject>.md`, pictures in a folder beside it |
| Test | `tests/<subject>.test.js` |
| Tool | `tests/tools/<subject>.js` (must not match Node's test-file patterns) |

## Keeping local files and GitHub in step

Work that exists only on one computer or in cloud storage is how V2.5.1 to V2.7.2 and V2.9 to V2.9.2 came to be missing from the repository. Commit a build before starting the next version, even if it is unfinished, on a temporary branch. Do not keep new versions as renamed copies.
