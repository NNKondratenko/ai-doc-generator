# ai-doc-generator: working notes

Portfolio case 2 (wave 1 of the fl.ru / Kwork backlog, FL project 5528547 «Создать ИИ агента» for Word). Two tools in one web UI:
1. company details → contract / invoice / act (.docx);
2. Word template × list of ФИО → one .docx per person, names declined and dates rewritten in place.

Public repo: https://github.com/NNKondratenko/ai-doc-generator

## Commands
- `npm run check`: tsc + `node --test test/*.test.ts`. Must stay green.
- `npm start`: UI at http://localhost:8090. It listens on 127.0.0.1 only. The sandbox has an HTTP proxy, so use `curl --noproxy '*'`.
- `npm run samples` regenerates `docs/samples/*.docx`. `npm run screenshots` needs Word + Chrome (Windows): docx → PDF via Word COM → pdf.js in headless Chrome.
- TypeScript runs directly on Node 22.18+ (type stripping): no enums, no parameter properties, `.ts` import extensions.

## Rules that matter
- Claude call: `client.beta.messages.parse`, `claude-opus-5-5`, `effort: low`, zod structured output, `fallbacks: 'default'` with beta `server-side-fallback-2026-07-01`.
  - Without a key, or on refusal or error, the code falls back to `parseRequisites` (rules).
  - The live API path has not been run yet; it is covered by tests with a fake client.
- Never trust digits from the model. `mergeDigits` keeps a number only if it appears in the source text, and replaces it when its checksum fails.
- Template replacement works on paragraph text across `<w:t>` runs (`docx-text.ts`). The replacement goes into the first run of the match, and the covered text is trimmed from the following runs. Never rebuild runs.
- Russian names:
  - `toNominative` tries endings and checks them with petrovich. petrovich returns unknown words unchanged, so the found word itself is the last-resort candidate.
  - A male genitive is the same as the accusative. `ACCUSATIVE_BEFORE` (people.ts) decides from the preceding words.
- `GENDER_PAIRS` holds only words about the person. Never add «обязан»/«принят»: in «Работник обязан» the word agrees with «Работник», not with the person.
- Demo requisites in `config/company.yaml` and `test/fixtures/card.txt` are fictional but checksum-valid. The «Демо» names make that obvious.
