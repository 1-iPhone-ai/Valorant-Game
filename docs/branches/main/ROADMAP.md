# Main branch: roadmap

Only work already known from the repository is listed; features are the owner's to decide.

1. V3.0 Ascension (in development on `work/main/ascension`), before it can be released:
   - finish the full regression run on the branch, and fix or write down every failure ([status](STATUS.md#full-suite-status));
   - have people play it, with a physical controller and on a real GPU;
   - the owner decides: the version number, the product name, the crosshair preset names and the "VCT" text, whether QUICK PLAY's match stays first to 13, and whether habit words stay free;
   - put the change to `main` up for review.
2. Then the open Ascension [known issues](KNOWN-ISSUES.md#ascension-in-development): among them why attackers win less often with AI Mind on, what practice does not restore, and the phone-size layout.
3. Get CI green: investigate the failing tests in [known issues](KNOWN-ISSUES.md).
4. The regression suite loads the active build by default on `work/main/ascension`; this reaches `main` when that is merged.
5. Decide whether any of the V2.9 line should be promoted from `graphics`.
6. Gameplay, weapons, agents, maps, modes, animation, audio, UI and controller work as requested.
