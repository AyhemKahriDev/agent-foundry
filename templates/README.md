# Templates

Every template is an agent that already exists publicly, imported unchanged and proved against a real model.
A row only appears here when `proof.json` verifies offline; `SOURCE.md` in each folder records the
upstream repo, commit and licence, and the linter’s structural gaps. Rebuild with `scripts/templates.sh`.

| Template | Overall | Runs | Licence | Spec hash |
|---|---|---|---|---|
| [claw-enforcer](claw-enforcer/) | 0.9 | 1 | MIT | aec0d4b68a38 |
| [coordinator](coordinator/) | 0.68 | 1 | MIT | 4d640714181a |
| [deep-researcher](deep-researcher/) | 0.75 | 1 | MIT | 8225f5515f04 |
| [fact-checker](fact-checker/) | 0.9 | 1 | MIT | 7dce3090ba62 |
| [familiar-minimal](familiar-minimal/) | 0.643 | 1 | MIT | 69d9df578ce5 |
| [full-suite](full-suite/) | 0.65 | 1 | MIT | b08620a56ab4 |
| [gitagent-helper](gitagent-helper/) | 0.963 | 1 | MIT | 6c6f97845cee |
| [letta-repo-agent](letta-repo-agent/) | 0.71 | 1 | Apache-2.0 | 8ec09e80fd6d |
| [llm-wiki](llm-wiki/) | 0.75 | 1 | MIT | 32404d74dde6 |
| [lyzr-agent](lyzr-agent/) | 0.65 | 1 | MIT | 5661d9224848 |
| [minimal-agent](minimal-agent/) | 0.6 | 1 | MIT | 8b8519c9e8f5 |
| [openclaw-agents](openclaw-agents/) | 0.85 | 1 | MIT | b6aeba965798 |
| [openclaw-docs-agent](openclaw-docs-agent/) | 0.9 | 1 | MIT | bf49d24af40a |
| [openclaw-soul](openclaw-soul/) | 0.643 | 1 | MIT | da0403ede082 |
| [research-analyst](research-analyst/) | 1 | 1 | Apache-2.0 | f016c8ba9c94 |
| [researcher](researcher/) | 1 | 1 | MIT | 990111322606 |
| [reviewer](reviewer/) | 0.85 | 1 | MIT | e62099e03561 |
| [sage](sage/) | 0.825 | 1 | MIT | e52d0e63c58b |
| [standard-agent](standard-agent/) | 0.8 | 1 | MIT | b79b095646b8 |
| [writer](writer/) | 1 | 1 | MIT | 3fa21801fe9c |

Verify any of them without a network:

```bash
node bin/foundry.mjs verify templates/<name>/proof.json --spec templates/<name>
```
