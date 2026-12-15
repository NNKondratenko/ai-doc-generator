# Document generator: contract, acceptance act, invoice from company details + Word template × list of names

**English** · [Русский](README.ru.md)

Two tools for accounting and HR in one web interface:

1. **Company details → documents.** Paste a company details sheet, an email signature or just an INN (Russian taxpayer ID). AI (Claude) parses the details, and checksums verify the INN, the OGRN (state registration number) and the bank account numbers. The output is a contract, an invoice and an acceptance act (certificate of completed work) in Word format.
2. **Template × list.** Take any ready-made Word document (an HR order, a power of attorney, a notice), give it a list of full names (surname, first name, patronymic) and get one document per person. Names are inserted **in the right grammatical case** (Russian names change form with their role in the sentence), dates are updated in the same format, and the formatting and the rest of the text stay as they were.

| Contract | Invoice | Acceptance act |
|---|---|---|
| ![](docs/screenshots/10-contract.png) | ![](docs/screenshots/11-invoice.png) | ![](docs/screenshots/12-act.png) |

The finished files are in [`docs/samples/`](docs/samples); they open in Word.

## The brief

> Create an AI agent for Word. Task 1: give it an organization's details, and the AI agent produces documents (contract, acceptance act, invoice). Task 2: there is a document template in Word; give the AI agent a list of full names so that the date and the full name change in the template, while the rest of the document stays unchanged.

## 1. Company details → contract, invoice, acceptance act

![Parsing company details](docs/screenshots/01-requisites.png)

- **Parsing any text.** Rules run first (instantly, offline), then Claude (`claude-opus-5-5`, structured outputs with a zod schema). It copes with messy text: it puts the name and position into the nominative case, finds the basis of the signer's authority ("power of attorney No. 7 dated 01.09.2026"), and tells the bank's details apart from the company's.
- **Numbers from the AI are not taken on trust.** The INN, BIK (bank identifier code) and account numbers from the model are accepted only if they appear in the source text and pass the checksums. Otherwise the values found by the rules are used.
- **Checks:** check digits of the INN (10 and 12 digits), the OGRN and OGRNIP (its sole-proprietor counterpart), the bank account key against the BIK, the correspondent account, the KPP (tax registration reason code). Incomplete details show up right away.
- **Only an INN?** With a DaData key (a Russian company data service), the name, KPP, OGRN, address and director are filled in from the INN.
- **Documents like an accountant would make them:**
  - the preamble "represented by General Director Gromov Igor Lvovich, acting on the basis of the Charter": the position and the name are put in the right case, the wording agrees with gender ("acting" takes the feminine form for a woman), and sole proprietors get a separate wording;
  - the amount in words, VAT 0 / 5 / 7 / 22% (included in the price), prepayment, deadlines;
  - the bank details block of the invoice, the table of services, the parties' signatures and details.
- Your own details (the contractor's side) and the defaults are set in [`config/company.yaml`](config/company.yaml).

## 2. Word template × list of names

![Bulk filling of a template](docs/screenshots/02-template.png)

| Template | Result for "Petrova Anna Sergeevna; 03.11.2026" |
|---|---|
| ![](docs/screenshots/13-template-before.png) | ![](docs/screenshots/14-template-after.png) |

- **The template needs no markup.** Any ready-made document works: the program finds the people and the dates itself.
  - Names are recognized in any case: "Ivanova Ivana Ivanovicha" → Ivanov Ivan Ivanovich, genitive.
  - Short forms are recognized too: "Ivanov I.I.", "I. I. Ivanov", as well as "Ivan Ivanovich" in salutations and full names in CAPITALS.
- **Cases are preserved:**
  - "Hire **Ivanova Ivana Ivanovicha**" → "**Petrovu Annu Sergeevnu**". The accusative case is detected from context, because for male names it is the same as the genitive, and for female names it is not.
  - "Set a salary for Ivanovu Ivanu Ivanovichu" → "Petrovoy Anne Sergeevne" (dative).
- **Gender:** *S prikazom oznakomlen* ("has read the order") → *oznakomlena*, *imenuemyy* ("referred to as") → *imenuemaya*, *Uvazhaemyy* ("Dear") → *Uvazhaemaya*. Words that do not refer to the person (*Rabotnik obyazan*, "The employee must") are left alone.
- **Dates** are written in the format of the original: «01» October 2026 → «03» November 2026, 01.10.2026 → 03.11.2026. You can choose which dates to change, and each line of the list can have its own date.
- **Formatting is not lost.** Word splits text into fragments (runs) because of a bold surname, spell checking or edits. The replacement is made across these fragments, and their styles stay the same. Headers, footers and footnotes are processed too.
- The output is a ZIP: one file per person, such as «Петрова А.С. — Приказ о приёме.docx» ("Petrova A.S. — Hiring order.docx"), and `отчёт.csv` ("report") with the number of replacements.

## Running

```bash
npm install
npm start            # http://localhost:8090
```

Without keys everything works offline: company details are parsed by rules. For AI and INN lookup, copy `.env.example` to `.env`:

```
ANTHROPIC_API_KEY=...   # parsing company details with Claude
DADATA_API_KEY=...      # company lookup by INN
```

## How it works

```
src/requisites/  parse.ts (rules) · ai.ts (Claude + guard against made-up digits) · validate.ts (checksums) · dadata.ts
src/docs/        generate.ts (contract, acceptance act, invoice with the docx library) · words.ts (amount in words, dates)
src/template/    docx-text.ts (replacement across runs) · people.ts (names in all cases, gender) · dates.ts · fill.ts
src/names.ts     declension of names (petrovich) and positions
src/web/         server on node:http + a single page without frameworks
```

Node.js 22 + TypeScript (runs directly, without a build step). Dependencies: `@anthropic-ai/sdk`, `zod`, `docx`, `jszip`, `petrovich`, `yaml`.

## Testing

```bash
npm run check        # tsc + tests: checksums, parsing, amount in words, cases, replacement in .docx
npm run samples      # rebuild docs/samples/*.docx
npm run screenshots  # previews via Word → PDF (Windows)
```

The documents are templates for a typical deal, not legal advice; the contract text is edited in `src/docs/generate.ts`.

## License

MIT
