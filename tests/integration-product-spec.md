# Integration Product Specification

This specification describes the user-visible assistant behaviors covered by the integration tests. Each tested behavior maps to one integration test.

## Behavior 1: Analysis Request Does Not Edit The Sheet

When the user asks an analysis-only question, such as:

```txt
Summarize what this spreadsheet contains.
```

The assistant should:

- return a non-empty response message
- leave the spreadsheet unchanged

## Behavior 2: Accepted Sheet Edit Request Updates The Intended Cells

When the user asks for a sheet edit, such as:

```txt
Make all column headers lower case.
```

The assistant should:

- return a non-empty response message
- create a reviewable diff without immediately editing the original sheet

When the user accepts the diff, the assistant should:

- update the header row to:

```ts
["product", "units", "price", "growth", "revenue"];
```

- preserve formulas and unrelated cells
- apply targeted cell edits rather than replacing the whole sheet

## Behavior 3: Rejected Sheet Edit Request Does Not Edit The Sheet

When the user asks for a sheet edit, such as:

```txt
Make all column headers lower case.
```

The assistant should:

- return a non-empty response message
- create a reviewable diff without immediately editing the original sheet

When the user rejects the diff, the assistant should:

- leave the original spreadsheet unchanged
- remove the reviewable diff
- not create a restore control for the rejected edit

## Behavior 4: Follow-Up Requests Use Conversation Context

When the user makes a series of analysis-only requests, the assistant should retain enough conversation context to answer follow-up questions.

Example flow:

```txt
For this conversation only, remember the label alpha-test-forecast. Do not edit the worksheet. Reply only with the label.
What label did I ask you to remember?
```

The assistant should answer with the remembered label.

## Behavior 5: Restore Reverts An Accepted Sheet Edit And Later Chat Context

When the user accepts an assistant-created diff, the chat transcript should show a restore control before the human message that started that edit.

When the user clicks that restore control and confirms the inline undo preview, the assistant should:

- restore the spreadsheet to the checkpoint from before that edit
- remove the transcript entries for that edit and any later messages
- revert the assistant conversation context to the same checkpoint

## Behavior 6: Analysis Request Skips Preprocessing

From a new chat session, when the active sheet contains hardcoded calculated values and the user asks an analysis-only question, the assistant should:

- answer the analysis question without making a preprocessing request
- leave the spreadsheet unchanged and create no preprocessing diff
