import { ProviderManager } from "../src/backend/chat-session/provider-manager";
import { ChatSession, type ChatSessionSnapshot, type ChatTranscriptEntry } from "../src/backend/chat-session/chat-session";
import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { AnthropicKeyStore } from "../src/backend/chat-session/auth/anthropic-key-store";
import { OpenAIKeyStore } from "../src/backend/chat-session/auth/openai-key-store";
import chatPageHtml from "../src/frontend/taskpane/chat/chat-page.html?raw";

import {
  type LlmConversationHistory,
  type SpreadsheetPromptEvent,
  LLMManager,
} from "../src/backend/chat-session/llm/llm-manager";
import {
  type OpenRouterRequestBody,
  InferenceClient,
} from "../src/backend/chat-session/llm/inference-client";
import {
  type SheetSnapshot,
  ExcelManager,
} from "../src/backend/chat-session/excel-manager";
import type { ChatState } from "../src/backend/chat-session/chat-session-state";
import type { FormulaInferencePlan } from "../src/backend/chat-session/llm/formula-inference";
import { OpenrouterKeyStore } from "../src/backend/chat-session/auth/openrouter-api-key";
import { RestoreManager } from "../src/backend/chat-session/restore-manager";
import {
  formatSheetAsMarkdown,
  formatSheetDataAsMarkdown,
} from "../src/backend/chat-session/llm/sheet-markdown";
import { createExcelTestWorkbook } from "./excel-test-double";
import {
  createChatWindowForTest,
  createTaskpaneAppForTest,
  getChatStateForTest,
  runChatButtonForTest,
  submitChatMessageForTest,
} from "./chat-window-test-helpers";

const openrouterKeyStore = new OpenrouterKeyStore();

const sheetFormulas = [
  ["PRODUCT", "UNITS"],
  ["Aldoxin", 1200],
];

const sheetValues = [
  ["PRODUCT", "UNITS"],
  ["Aldoxin", 1200],
];

function openProviderPicker(mount: HTMLElement): void {
  mount.querySelector<HTMLButtonElement>("#get-started")!.click();
}

function initializeTaskpaneForTest(mount: HTMLElement) {
  const app = createTaskpaneAppForTest();
  app.initialize(mount, app.contentState.modelProvider.get() === undefined ? "welcome" : "chat_page");
  return app;
}

test("Task pane app initializes once and preserves its registered instance", () => {
  const taskpaneModule = loadTaskpaneModuleForTest();
  const session = new ChatSession();
  const instance = taskpaneModule.createTaskpaneApp(session);
  assert.equal(taskpaneModule.app, instance);
  assert.equal(taskpaneModule.app.backend.chatSession, session);
  assert.throws(() => taskpaneModule.createTaskpaneApp(), /already initialized/);
  assert.equal(taskpaneModule.app, instance);
});

test("Isolated task panes keep concurrent actions and later undo children with their own app", async (context) => {
  const mocks = installMocks(request =>
    (request.text as { format: { type: string } }).format.type === "text"
      ? createOutputTextResponse("Updated analysis.")
      : getOpenRouterResponseBody(request)
  );
  context.after(mocks.restore);
  const firstWorkbook = createWorkbook();
  const first = createChatWindowForTest(firstWorkbook.excelApi, openrouterKeyStore);
  const submittingFirst = submitChatMessageForTest(first, "First pane request");
  const secondWorkbook = createWorkbook();
  const second = createChatWindowForTest(secondWorkbook.excelApi, openrouterKeyStore);
  await Promise.all([submittingFirst, submitChatMessageForTest(second, "Second pane request")]);
  await Promise.all([
    runChatButtonForTest(first, "#chat-accept"),
    runChatButtonForTest(second, "#chat-accept"),
  ]);
  assert.deepEqual(firstWorkbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
  assert.deepEqual(secondWorkbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
  assert.match(first.mount.textContent!, /First pane request/);
  assert.doesNotMatch(first.mount.textContent!, /Second pane request/);
  assert.match(second.mount.textContent!, /Second pane request/);
  assert.doesNotMatch(second.mount.textContent!, /First pane request/);

  await runChatButtonForTest(first, "#revisions-tab");
  await runChatButtonForTest(first, ".revision-restore");
  await runChatButtonForTest(first, ".revision-confirm");
  assert.deepEqual(firstWorkbook.getSheet("Sheet1").formulas, sheetFormulas);
  assert.deepEqual(secondWorkbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
  assert.equal(first.app.contentState.chatSnapshot.get().restorePoints.length, 0);
  assert.equal(second.app.contentState.chatSnapshot.get().restorePoints.length, 1);
  assert.notEqual(first.mount.querySelector("#chat-page"), null);
});

test("Task pane publishes chat actions and retains pages across provider changes", async (context) => {
  const host = document.createElement("main");
  document.body.append(host);
  const workbook = createWorkbook();
  const app = createTaskpaneAppForTest(new ChatSession(undefined, workbook.excelApi));
  context.after(() => {
    app.backend.chatSession.signOut();
    host.remove();
  });
  const click = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!.click();
  app.initialize(host, "welcome");
  click("#get-started");
  click("#choose-openrouter");
  context.mock.method(app.backend, "acquireOpenRouterApiKey", async () => {
    throw new Error("Sign-in was cancelled.");
  });
  click("#openrouter-sign-in");
  assert.equal(host.querySelector<HTMLButtonElement>("#openrouter-all-providers")!.disabled, true);
  await waitForBackgroundWork();
  assert.equal(host.querySelector("#openrouter-auth-error")!.textContent, "Sign-in was cancelled.");
  assert.equal(host.querySelector<HTMLButtonElement>("#openrouter-all-providers")!.disabled, false);
  click("#openrouter-use-key");
  const key = host.querySelector<HTMLInputElement>("#openrouter-api-key")!;
  key.value = "discard";
  click("#openrouter-key-visibility");
  key.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  click("#openrouter-use-key");
  assert.equal(host.querySelector("#openrouter-api-key"), key);
  assert.equal(key.value, "");
  assert.equal(key.type, "password");
  key.value = "  router-1234  ";
  host.querySelector<HTMLFormElement>("#openrouter-key-form")!.requestSubmit();
  assert.match(host.querySelector(".account-menu-caption")!.textContent, /OpenRouter · key …1234/);

  const mocks = installMocks((request) =>
    (request.text as { format: { type: string } }).format.type === "text"
      ? createOutputTextResponse("Updated analysis.")
      : getOpenRouterResponseBody(request)
  );
  context.after(mocks.restore);
  const input = host.querySelector<HTMLTextAreaElement>("#chat-input")!;
  const form = host.querySelector<HTMLFormElement>("#chat-form")!;
  const footer = host.querySelector<HTMLElement>(".chat-review-footer")!;
  input.value = "Lowercase the headers.";
  form.requestSubmit();
  await waitForBusySnapshot(app);
  assert.equal(input.disabled, true);
  await waitForBackgroundWork();
  assert.equal(footer.hidden, false);
  assert.match(host.querySelector(".chat-scope")!.textContent, /Diff 1/);
  click("#chat-accept");
  await waitForBackgroundWork();
  assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
  click(".chat-message-restore");
  click(".revision-confirm");
  await waitForBackgroundWork();
  assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
  assert.equal(footer.hidden, true);
  input.value = "Keep this draft";
  click("#chat-clear");

  host.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  click("#account-sign-out");
  click("#get-started");
  click("#choose-openai");
  host.querySelector<HTMLInputElement>("#openai-api-key")!.value = "openai-5678";
  host.querySelector<HTMLFormElement>("#openai-key-form")!.requestSubmit();
  assert.match(host.querySelector(".account-menu-caption")!.textContent, /OpenAI · key …5678/);
  assert.equal(host.querySelector<HTMLSelectElement>("#chat-model")!.options.length, 2);
  assert.equal(host.querySelector("#chat-input"), input);
  assert.equal(input.value, "Keep this draft");
});

test("Revisions confirms worksheet undo and returns to retained Chat after restoring", async (context) => {
  const workbook = createExcelTestWorkbook({
    activeSheetName: "Sheet1",
    sheets: { Sheet1: { formulas: sheetFormulas }, Sheet2: { formulas: sheetFormulas } },
  });
  const chat = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
  document.body.append(chat.mount);
  context.after(() => chat.mount.remove());
  const mocks = installMocks(request =>
    (request.text as { format: { type: string } }).format.type === "text"
      ? createOutputTextResponse("Updated analysis.")
      : createSpreadsheetEditResponse(
          `Will apply **${JSON.parse(request.input.at(-1)!.content).userRequest}**.`
        )
  );
  context.after(mocks.restore);
  const click = (selector: string) => chat.mount.querySelector<HTMLButtonElement>(selector)!.click();
  const badge = () => chat.mount.querySelector(".revision-count")!.textContent;
  const restoreTimes = () => Array.from(
    chat.mount.querySelectorAll<HTMLTimeElement>(".revision-heading time"),
    time => time.dateTime
  );
  const input = chat.mount.querySelector<HTMLTextAreaElement>("textarea")!;
  const chatMenu = chat.mount.querySelector("[popover]");
  assert.equal(badge(), "0");
  click("#revisions-tab");
  const emptyMessage = chat.mount.querySelector<HTMLElement>(".revisions-empty")!;
  assert.equal(emptyMessage.hidden, false);
  assert.match(emptyMessage.textContent, /accept worksheet edits/);
  assert.notEqual(chat.mount.querySelector("[popover]"), chatMenu);
  assert.equal(chat.mount.querySelectorAll(".revision-row").length, 0);
  assert.equal(chat.mount.querySelector(".revision-restore"), null);
  click("#chat-tab");
  assert.equal(chat.mount.querySelector("textarea"), input);

  let acceptedAt = Date.UTC(2026, 11, 2, 11, 5);
  context.mock.method(Date, "now", () => acceptedAt);
  const times: string[] = [];
  for (const [request, sheet] of [
    ["First edit", "Sheet2"],
    ["Second edit", "Sheet1"],
    ["Third edit", "Sheet2"],
    ["Fourth edit", "Sheet1"],
  ]) {
    workbook.worksheets.activateSheet(sheet);
    await submitChatMessageForTest(chat, request);
    acceptedAt += 60000;
    await runChatButtonForTest(chat, "#chat-accept");
    times.unshift(new Date(acceptedAt).toISOString());
  }
  input.value = "Keep this draft";
  assert.equal(badge(), "4");
  const chatDividers = Array.from(chat.mount.querySelectorAll<HTMLElement>(".chat-restore-divider"));
  assert.deepEqual(chatDividers.map(divider =>
    divider.querySelector(".chat-message-restore")!.textContent
  ), ["Undo 4", "Undo 3", "Undo 2", "Undo"]);
  assert.match(chatDividers[1].querySelector(".chat-restore-caption")!.textContent, /^Edit · /);
  assert.match(chatDividers[1].nextElementSibling!.textContent, /Second edit/);
  const originalEntries = Array.from(chat.mount.querySelector("#chat-messages")!.children);
  const dividerCards: Element[] = [];
  for (const index of [1, 2]) {
    const divider = chatDividers[index];
    divider.querySelector<HTMLButtonElement>("button")!.click();
    const card = divider.nextElementSibling!;
    dividerCards.push(card);
    assert.equal(divider.querySelector("button")!.getAttribute("aria-controls"), card.id);
    assert.equal(card.getAttribute("role"), "dialog");
    assert.equal(card.querySelector("h2")!.textContent, `Undo ${4 - index} edits?`);
    assert.equal(document.activeElement, card.querySelector("h2"));
    assert.equal(chat.mount.querySelectorAll(".chat-pending-undo").length, 1);
    const block = card.nextElementSibling!;
    assert.equal(block.firstElementChild!.textContent, "Will be undone");
    assert.deepEqual(Array.from(block.children).slice(1), originalEntries.slice(originalEntries.indexOf(divider) + 1));
    assert.equal(badge(), "4");
  }
  assert.notEqual(dividerCards[0], dividerCards[1]);
  assert.notEqual(dividerCards[0].id, dividerCards[1].id);
  assert.match(chat.mount.querySelector(".history-rollback-text")!.textContent, /both edits/);
  click(".revision-cancel");
  assert.equal(document.activeElement, chatDividers[2].querySelector("button"));
  assert.deepEqual(Array.from(chat.mount.querySelector("#chat-messages")!.children), originalEntries);
  click("#revisions-tab");
  assert.equal(badge(), "4");
  assert.equal(emptyMessage.hidden, true);
  assert.deepEqual(restoreTimes(), times);
  const revisionExplanations = () => Array.from(
    chat.mount.querySelectorAll(".revision-row .revision-edit-explanation strong"),
    explanation => explanation.textContent
  );
  assert.deepEqual(revisionExplanations(), ["Fourth edit", "Third edit", "Second edit", "First edit"]);
  const undoButtons = Array.from(chat.mount.querySelectorAll<HTMLButtonElement>(".revision-restore"));
  assert.deepEqual(undoButtons.map(button => button.textContent!.trim()), ["Undo", "Undo 2", "Undo 3", "Undo 4"]);
  const newest = undoButtons[0];
  const selected = undoButtons[2];
  const highlightedTimes = () => Array.from(
    chat.mount.querySelectorAll<HTMLTimeElement>(".revision-row.pending-undo time"),
    time => time.dateTime
  );
  assert.equal(selected.title, "Restore to before this edit");
  assert.equal(chat.mount.querySelector("[role=dialog]"), null);
  newest.click();
  const newestCard = newest.closest(".revision-row")!.querySelector("[role=dialog]")!;
  assert.deepEqual(highlightedTimes(), times.slice(0, 1));
  assert.equal(chat.mount.querySelector("h2")!.textContent, "Undo this edit?");
  assert.equal(chat.mount.querySelector(".revision-confirm")!.textContent, "Undo");
  selected.click();
  const confirmation = selected.closest(".revision-row")!.querySelector<HTMLElement>("[role=dialog]")!;
  assert.notEqual(confirmation, newestCard);
  assert.notEqual(confirmation.id, newestCard.id);
  assert.equal(chat.mount.querySelectorAll("[role=dialog]").length, 1);
  assert.equal(newest.getAttribute("aria-expanded"), "false");
  assert.equal(selected.getAttribute("aria-expanded"), "true");
  assert.equal(selected.getAttribute("aria-controls"), confirmation.id);
  assert.equal(confirmation.getAttribute("aria-labelledby"), confirmation.querySelector("h2")!.id);
  assert.equal(confirmation.getAttribute("aria-describedby"), confirmation.querySelector(".history-rollback-text")!.id);
  assert.match(confirmation.textContent, /Undo 3 edits\?/);
  assert.match(confirmation.textContent, /Sheet1.*before/);
  assert.match(confirmation.textContent, /highlighted edits are removed from revision history/);
  assert.deepEqual(highlightedTimes(), times.slice(0, 3));
  assert.equal(confirmation.querySelector(".revision-edit-explanation"), null);
  confirmation.querySelector<HTMLButtonElement>(".revision-cancel")!.click();
  assert.deepEqual(highlightedTimes(), []);
  assert.equal(document.activeElement, selected);
  selected.click();
  document.activeElement!.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(chat.mount.querySelector("[role=dialog]"), null);
  assert.deepEqual(highlightedTimes(), []);
  assert.equal(document.activeElement, selected);
  assert.equal(badge(), "4");
  assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);

  selected.click();
  const confirm = confirmation.querySelector<HTMLButtonElement>(".revision-confirm")!;
  assert.equal(confirm.textContent, "Undo 3 edits");
  const restoring = confirm.onclick!(new window.PointerEvent("click"));
  await waitForBusySnapshot(chat.app);
  assert.ok(chat.mount.querySelector("#revisions-page"));
  assert.equal(chat.mount.querySelector(".revision-confirmation:not([hidden])"), null);
  assert.ok(Array.from(chat.mount.querySelectorAll<HTMLButtonElement>(".revision-restore")).every(button => button.disabled));
  await restoring;
  assert.equal(chat.mount.querySelector("textarea"), input);
  assert.equal(input.value, "Keep this draft");
  assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
  assert.deepEqual(workbook.getSheet("Sheet2").formulas[0], ["product", "units"]);
  assert.match(chat.mount.querySelector("#chat-messages")!.textContent, /First edit/);
  assert.doesNotMatch(chat.mount.querySelector("#chat-messages")!.textContent, /Second edit|Third edit|Fourth edit/);
  assert.equal(badge(), "1");
  click("#revisions-tab");
  assert.deepEqual(restoreTimes(), times.slice(3));
  assert.equal(chat.mount.querySelector(".revision-restore")!.textContent!.trim(), "Undo");
  assert.deepEqual(revisionExplanations(), ["First edit"]);
  click("#chat-tab");
  click("#chat-clear");
  click("#revisions-tab");
  assert.equal(badge(), "0");
  assert.equal(emptyMessage.hidden, false);
  assert.equal(chat.mount.querySelectorAll(".revision-row").length, 0);
});

test("Account Menu Expands Help In Place And Closes When A Support Link Is Followed", (context) => {
  const { menu } = createTaskpaneMenuForTest(context);
  const help = menu.querySelector("details")!;
  const summary = help.querySelector("summary")!;
  const closed = context.mock.fn(() => menu.dispatchEvent(new window.Event("beforetoggle")));
  menu.hidePopover = closed;

  assert.equal(help.open, false);
  summary.click();
  assert.equal(help.open, true);
  summary.click();
  assert.equal(help.open, false);
  assert.equal(closed.mock.callCount(), 0);

  const links = Array.from(help.querySelectorAll("a"));
  assert.deepEqual(links.map((link) => link.href), [
    "https://github.com/dtang27182/open-workbook-ai/issues",
    "https://github.com/dtang27182/open-workbook-ai/discussions",
  ]);
  for (const link of links) {
    summary.click();
    assert.equal(help.open, true);
    assert.equal(link.target, "_blank");
    assert.equal(link.rel, "noopener");
    const click = new window.MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    assert.equal(click.defaultPrevented, false);
    assert.equal(help.open, false);
  }
  assert.equal(closed.mock.callCount(), 2);
});

test("Menu Sign Out Closes Popover Before Clearing Keys And Retains Chat On Sign In", async (context) => {
  const { mount, trigger, menu, signOut } = createTaskpaneMenuForTest(context);
  const effects: string[] = [];
  menu.hidePopover = () => effects.push("hide popover");
  const chat = mount.querySelector("#chat-page")!;
  const input = mount.querySelector<HTMLTextAreaElement>("#chat-input")!;
  const select = mount.querySelector<HTMLSelectElement>("#chat-model")!;
  input.value = "Retained draft";
  select.value = "openai/gpt-6.2-astra:exacto";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  window.localStorage.setItem("open-workbook-ai-openrouter-api-key", "legacy-key");
  const clear = OpenrouterKeyStore.prototype.clear;
  context.mock.method(OpenrouterKeyStore.prototype, "clear", function (this: OpenrouterKeyStore) {
    assert.equal(effects.at(-1), "hide popover");
    effects.push("clear key");
    assert.equal(mount.querySelector("#chat-page"), chat);
    clear.call(this);
    assert.equal(this.hasKey(), false);
  });
  mockOpenRouterSignInForTest(context, "new-key");

  signOut.querySelector("svg")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await Promise.resolve();
  assert.equal(mount.querySelector("#chat-page"), null);
  assert.equal(mount.querySelector('[aria-label="Menu"]'), null);
  assert.notEqual(mount.querySelector("#welcome-page"), null);
  assert.equal(mount.querySelector("#openrouter-sign-in"), null);
  assert.deepEqual(effects, ["hide popover", "clear key"]);

  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.click();
  assert.equal(mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!.disabled, false);
  const signIn = mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!;
  await signIn.onclick!(new window.PointerEvent("click"));
  assert.equal(mount.querySelector("#chat-page"), chat);
  assert.equal(mount.querySelector('[aria-label="Menu"]'), trigger);
  assert.equal(menu.getAttribute("popover"), "auto");
  assert.equal(input.value, "Retained draft");
  assert.equal(select.value, "openai/gpt-6.2-astra:exacto");
  assert.notEqual(mount.querySelector("#chat-page"), null);
  assert.equal(
    mount.querySelector(".account-menu-caption")!.textContent,
    "Signed in to OpenRouter · key …-key"
  );
  assert.equal(window.localStorage.getItem("open-workbook-ai-openrouter-oauth-key"), "new-key");
});

test("Welcome Opens A Three-Provider Picker And Reset Returns To Welcome", () => {
  const mount = document.createElement("div");
  const app = initializeTaskpaneForTest(mount);
  const welcome = mount.querySelector("#welcome-page")!;
  assert.match(welcome.textContent!, /Your AI assistant for Excel/);
  assert.equal(mount.querySelector("#choose-provider-page"), null);

  openProviderPicker(mount);
  assert.equal(mount.querySelector("#welcome-page"), null);
  assert.match(mount.querySelector("#choose-provider-page")!.textContent!, /Choose an AI provider/);
  assert.equal(mount.querySelectorAll("#choose-provider-page .provider-card").length, 3);
  assert.notEqual(mount.querySelector("#choose-openrouter"), null);
  assert.notEqual(mount.querySelector("#choose-openai"), null);
  assert.match(mount.querySelector("#choose-anthropic")!.textContent!, /Anthropic/);
  assert.match(mount.querySelector("#choose-provider-page .auth-details")!.textContent!, /active worksheet’s used range/);
  assert.equal(mount.textContent!.includes("Prerelease"), false);

  app.navigate("welcome");
  assert.equal(mount.querySelector("#welcome-page"), welcome);
  assert.equal(mount.querySelector("#choose-provider-page"), null);
});

test("Provider Choice Shows OpenRouter Auth Before Sign In Shows Account Options", async (context) => {
  new OpenrouterKeyStore().clear();
  const mount = document.createElement("main");
  document.body.appendChild(mount);
  initializeTaskpaneForTest(mount);
  context.after(() => {
    mount.remove();
    window.localStorage.removeItem("open-workbook-ai-openrouter-oauth-key");
  });
  const fetchMock = mockOpenRouterSignInForTest(context, "signed-in-key");
  assert.equal(mount.querySelector("#chat-page"), null);
  assert.notEqual(mount.querySelector("#welcome-page"), null);
  assert.equal(mount.querySelector("#openrouter-auth-page"), null);
  openProviderPicker(mount);
  assert.notEqual(mount.querySelector("#choose-provider-page"), null);
  mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.click();
  assert.equal(mount.querySelector("#choose-provider-page"), null);
  assert.notEqual(mount.querySelector("#openrouter-auth-page"), null);
  assert.equal(mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!.disabled, false);
  assert.equal(fetchMock.mock.callCount(), 0);
  const signIn = mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!;
  const signingIn = signIn.onclick!(new window.PointerEvent("click"));
  assert.equal(signIn.disabled, true);
  await signingIn;
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.notEqual(mount.querySelector("#chat-page"), null);
  assert.equal(mount.querySelector<HTMLElement>("[popover]")!.getAttribute("popover"), "auto");
});

test("The task pane requests the authorization result from the open dialog until it replies", { timeout: 3000 }, async (context) => {
  const app = createTaskpaneAppForTest();
  const fetchMock = mockOpenRouterSignInForTest(context, "dialog-key");
  const close = context.mock.fn();
  context.mock.method(Office.context.ui, "displayDialogAsync", (url, _options, callback) => {
    const challenge = new URL(url).searchParams.get("code_challenge")!;
    let receiveMessage: (args: { message: string; origin: string }) => void;
    let requests = 0;
    callback({
      status: Office.AsyncResultStatus.Succeeded,
      value: {
        messageChild: (request: string, options: Office.DialogMessageOptions) => {
          assert.equal(request, challenge);
          assert.equal(options.targetOrigin, window.location.origin);
          if (++requests === 2) {
            receiveMessage({
              origin: window.location.origin,
              message: JSON.stringify({ type: "authorization_code", code: "dialog-code" }),
            });
          }
        },
        addEventHandler: (type, handler) => {
          if (type === Office.EventType.DialogMessageReceived) receiveMessage = handler;
        },
        close,
      },
    } as unknown as Office.AsyncResult<Office.Dialog>);
  });

  assert.equal(await app.backend.acquireOpenRouterApiKey(), "dialog-key");
  assert.equal(fetchMock.mock.callCount(), 1);
  const [, request] = fetchMock.mock.calls[0].arguments;
  assert.equal(JSON.parse(request!.body as string).code, "dialog-code");
  assert.equal(close.mock.callCount(), 1);
});

test("OpenRouter Back Returns To The Same Picker And Resets Auth Presentation", async (context) => {
  const mount = document.createElement("div");
  const app = initializeTaskpaneForTest(mount);
  context.mock.method(app.backend, "acquireOpenRouterApiKey", async () => {
    throw new Error("Authorization failed.");
  });
  openProviderPicker(mount);
  const picker = mount.querySelector("#choose-provider-page")!;
  const chooseRouter = mount.querySelector<HTMLButtonElement>("#choose-openrouter")!;
  chooseRouter.click();
  const authPage = mount.querySelector("#openrouter-auth-page")!;
  const back = mount.querySelector<HTMLButtonElement>("#openrouter-all-providers")!;
  const signIn = mount.querySelector<HTMLButtonElement>("#openrouter-sign-in")!;
  signIn.click();
  assert.equal(back.disabled, true);
  back.click();
  assert.equal(mount.contains(authPage), true);
  await waitForBackgroundWork();
  assert.equal(back.disabled, false);
  assert.equal(mount.querySelector("#openrouter-auth-error")!.textContent, "Authorization failed.");
  back.click();
  assert.equal(mount.querySelector("#choose-provider-page"), picker);
  assert.equal(mount.contains(authPage), false);
  chooseRouter.click();
  assert.equal(mount.querySelector("#openrouter-auth-page"), authPage);
  assert.equal(mount.querySelector<HTMLElement>("#openrouter-auth-error")!.hidden, true);
  assert.equal(mount.querySelector<HTMLElement>("#openrouter-auth-status")!.hidden, true);
  assert.equal(signIn.disabled, false);
});

test("OpenRouter Key Entry Returns To The Same Provider Page And Back Clears The Draft", () => {
  const mount = document.createElement("div");
  initializeTaskpaneForTest(mount);
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.click();
  const methods = mount.querySelector("#openrouter-auth-page")!;
  mount.querySelector<HTMLButtonElement>("#openrouter-use-key")!.click();
  const input = mount.querySelector<HTMLInputElement>("#openrouter-api-key")!;
  assert.equal(mount.contains(methods), false);
  assert.equal(
    mount.querySelector<HTMLButtonElement>("#openrouter-key-form button[type=submit]")!.disabled,
    false
  );
  assert.equal(input.checkValidity(), false);
  input.value = "   ";
  assert.equal(input.checkValidity(), false);
  input.value = "unsaved-key";
  assert.equal(input.checkValidity(), true);
  mount.querySelector<HTMLButtonElement>("#openrouter-all-providers")!.click();
  assert.equal(mount.querySelector("#openrouter-auth-page"), methods);
  assert.equal(input.value, "");
});

test("Saving An OpenRouter Key Uses The Existing Store Without Verification", (context) => {
  new OpenrouterKeyStore().clear();
  new OpenAIKeyStore().clear();
  const mount = document.createElement("main");
  document.body.appendChild(mount);
  initializeTaskpaneForTest(mount);
  context.after(() => {
    new OpenrouterKeyStore().clear();
    mount.remove();
  });
  const fetchMock = context.mock.method(globalThis, "fetch", async () => {
    throw new Error("Saving a key must not call OpenRouter.");
  });
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.click();
  mount.querySelector<HTMLButtonElement>("#openrouter-use-key")!.click();
  const input = mount.querySelector<HTMLInputElement>("#openrouter-api-key")!;
  input.value = "  pasted-key-4321  ";
  mount.querySelector<HTMLFormElement>("#openrouter-key-form")!.requestSubmit();
  assert.equal(
    window.localStorage.getItem("open-workbook-ai-openrouter-oauth-key"),
    "pasted-key-4321"
  );
  assert.equal(
    mount.querySelector(".account-menu-caption")!.textContent,
    "Signed in to OpenRouter · key …4321"
  );
  assert.notEqual(mount.querySelector("#chat-page"), null);
  assert.equal(input.value, "");
  assert.equal(fetchMock.mock.callCount(), 0);
  mount.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  mount.querySelector<HTMLButtonElement>("#account-sign-out")!.click();
  assert.equal(window.localStorage.getItem("open-workbook-ai-openrouter-oauth-key"), null);
  assert.notEqual(mount.querySelector("#welcome-page"), null);
});

for (const providers of [
  ["OpenAI", "OpenRouter"],
  ["OpenAI", "Anthropic"],
  ["OpenRouter", "Anthropic"],
  ["OpenAI", "OpenRouter", "Anthropic"],
] as const) {
  test(`Taskpane Rejects Conflicting ${providers.join(" and ")} Keys Without Clearing Them`, (context) => {
    const stores = {
      OpenAI: OpenAIKeyStore,
      OpenRouter: OpenrouterKeyStore,
      Anthropic: AnthropicKeyStore,
    };
    for (const provider of providers) {
      const store = new stores[provider]();
      context.after(() => store.clear());
      store.set(`saved-${provider}-key`);
    }
    const names = providers.length === 2 ? `Both ${providers.join(" and ")}` : providers.join(", ");
    assert.throws(() => initializeTaskpaneForTest(document.createElement("main")), {
      message: `${names} API keys are configured.`,
    });
    for (const provider of providers) {
      assert.equal(new stores[provider]().get(), `saved-${provider}-key`);
    }
  });
}

test("OpenAI Entry Toggles Visibility And Back Discards The Unsaved Key", (context) => {
  new OpenrouterKeyStore().clear();
  new OpenAIKeyStore().clear();
  const mount = document.createElement("main");
  initializeTaskpaneForTest(mount);
  context.after(() => mount.remove());
  openProviderPicker(mount);
  const pickerMount = mount.querySelector<HTMLElement>("#choose-provider-page")!;
  assert.equal(mount.querySelector("#add-openai-key-page"), null);
  mount.querySelector<HTMLButtonElement>("#choose-openai")!.click();
  const input = mount.querySelector<HTMLInputElement>("#openai-api-key")!;
  const toggle = mount.querySelector<HTMLButtonElement>("#openai-key-visibility")!;
  const entryMount = mount.querySelector<HTMLElement>("#add-openai-key-page")!;
  assert.equal(mount.contains(entryMount), true);
  assert.equal(mount.contains(pickerMount), false);
  assert.equal(mount.querySelector("#openrouter-auth-page"), null);
  assert.equal(input.type, "password");
  input.value = "unsaved-key";
  toggle.click();
  assert.equal(input.type, "text");
  assert.equal(input.value, "unsaved-key");
  assert.equal(toggle.textContent, "Hide");
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  toggle.click();
  assert.equal(input.type, "password");
  assert.equal(input.value, "unsaved-key");
  toggle.click();
  mount.querySelector<HTMLButtonElement>("#openai-all-providers")!.click();

  assert.equal(mount.querySelector("#choose-provider-page"), pickerMount);
  assert.equal(mount.contains(entryMount), false);
  assert.equal(input.value, "");
  assert.equal(input.type, "password");
  assert.equal(toggle.textContent, "Show");
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(new OpenAIKeyStore().hasKey(), false);
  mount.querySelector<HTMLButtonElement>("#choose-openai")!.click();
  assert.equal(mount.querySelector("#openai-api-key"), input);
  assert.equal(mount.querySelector("#add-openai-key-page"), entryMount);
  assert.equal(input.value, "");
});

test("Anthropic Entry Toggles Visibility And Back Discards The Unsaved Key", (context) => {
  const mount = document.createElement("main");
  initializeTaskpaneForTest(mount);
  context.after(() => mount.remove());
  openProviderPicker(mount);
  const pickerMount = mount.querySelector<HTMLElement>("#choose-provider-page")!;
  assert.equal(mount.querySelector("#add-anthropic-key-page"), null);
  mount.querySelector<HTMLButtonElement>("#choose-anthropic")!.click();
  const input = mount.querySelector<HTMLInputElement>("#anthropic-api-key")!;
  const toggle = mount.querySelector<HTMLButtonElement>("#anthropic-key-visibility")!;
  const entryMount = mount.querySelector<HTMLElement>("#add-anthropic-key-page")!;
  assert.equal(mount.contains(entryMount), true);
  assert.equal(mount.contains(pickerMount), false);
  assert.match(entryMount.textContent!, /Connect Anthropic/);
  assert.equal(input.type, "password");
  input.value = "unsaved-key";
  toggle.click();
  assert.equal(input.type, "text");
  assert.equal(input.value, "unsaved-key");
  assert.equal(toggle.textContent, "Hide");
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  mount.querySelector<HTMLButtonElement>("#anthropic-all-providers")!.click();

  assert.equal(mount.querySelector("#choose-provider-page"), pickerMount);
  assert.equal(mount.contains(entryMount), false);
  assert.equal(input.value, "");
  assert.equal(input.type, "password");
  assert.equal(toggle.textContent, "Show");
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  mount.querySelector<HTMLButtonElement>("#choose-anthropic")!.click();
  assert.equal(mount.querySelector("#anthropic-api-key"), input);
  assert.equal(mount.querySelector("#add-anthropic-key-page"), entryMount);
});

test("Anthropic Key Entry Opens Chat, Restores The Account On Reload, And Signs Out", (context) => {
  context.after(() => new AnthropicKeyStore().clear());
  const fetchMock = context.mock.method(globalThis, "fetch", () => {
    throw new Error("Saving a key must not call Anthropic.");
  });
  const mount = document.createElement("main");
  document.body.appendChild(mount);
  context.after(() => mount.remove());
  initializeTaskpaneForTest(mount);
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-anthropic")!.click();
  mount.querySelector<HTMLInputElement>("#anthropic-api-key")!.value = "  anthropic-key-1234  ";
  mount.querySelector<HTMLFormElement>("#anthropic-key-form")!.requestSubmit();

  assert.equal(new AnthropicKeyStore().get(), "anthropic-key-1234");
  const reloaded = document.createElement("main");
  const app = initializeTaskpaneForTest(reloaded);
  for (const pane of [mount, reloaded]) {
    assert.ok(pane.querySelector("#chat-page"));
    assert.equal(
      pane.querySelector(".account-menu-caption")!.textContent,
      "Signed in to Anthropic · key …1234"
    );
    assert.equal(pane.querySelector<HTMLSelectElement>("#chat-model")!.value, "claude-sonnet-5-5");
    assert.equal(pane.innerHTML.includes("anthropic-key-1234"), false);
  }
  assert.equal(fetchMock.mock.callCount(), 0);
  reloaded.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  reloaded.querySelector<HTMLButtonElement>("#account-sign-out")!.click();
  assert.ok(reloaded.querySelector("#welcome-page"));
  assert.equal(app.backend.chatSession.getProviderStatus(), undefined);
  assert.equal(window.localStorage.getItem("open-workbook-ai-anthropic-api-key"), null);
  const signedOut = document.createElement("main");
  initializeTaskpaneForTest(signedOut);
  assert.ok(signedOut.querySelector("#welcome-page"));
});

for (const provider of ["openai", "openrouter"] as const) {
  test(`Switching Between ${provider} And Anthropic Replaces The Active Credential`, (context) => {
    const manager = new ProviderManager();
    const session = new ChatSession(manager);
    context.after(() => session.signOut());
    session.signIn(provider, "previous-provider-key");
    const previous = manager.getProvider()!;
    assert.ok(session.getSessionSnapshot().selectedModelId);
    session.signIn("anthropic", "first-anthropic-key");
    assert.equal(previous.keyStore.hasKey(), false);
    session.signIn("anthropic", "replacement-key-5678");
    const active = manager.getProvider()!;
    assert.equal(active.keyStore.get(), "replacement-key-5678");
    assert.deepEqual(session.getProviderStatus(), { provider: "anthropic", keySuffix: "5678" });
    assert.equal(new ProviderManager().getProvider()?.keyStore.get(), "replacement-key-5678");
    const snapshot = session.getSessionSnapshot();
    assert.equal(snapshot.provider, "anthropic");
    assert.deepEqual(
      snapshot.modelOptions.map((option) => option.modelId),
      ["claude-sonnet-5-5", "claude-opus-5-5"]
    );
    assert.equal(snapshot.selectedModelId, "claude-sonnet-5-5");
    assert.equal(JSON.stringify(snapshot).includes("replacement-key-5678"), false);
    session.signIn(provider, "next-provider-key");
    assert.equal(active.keyStore.hasKey(), false);
    assert.equal(new ProviderManager().getProvider()?.keyStore.get(), "next-provider-key");
    assert.ok(session.getSessionSnapshot().selectedModelId);
  });
}

function anthropicStream(...events: object[]) {
  return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
}

function anthropicQuestion(id: string, question: string) {
  return anthropicStream(
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "thinking", thinking: "", signature: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "signature_delta", signature: id + "-signature" },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "content_block_start",
      index: 1,
      content_block: { type: "text", text: "Clarification needed." },
    },
    { type: "content_block_stop", index: 1 },
    {
      type: "content_block_start",
      index: 2,
      content_block: { type: "tool_use", id, name: "ask_clarifying_question", input: {} },
    },
    {
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: '{"question":' },
    },
    {
      type: "content_block_delta",
      index: 2,
      delta: { type: "input_json_delta", partial_json: JSON.stringify(question) + "}" },
    },
    { type: "content_block_stop", index: 2 },
    { type: "message_delta", delta: { stop_reason: "tool_use" } },
    { type: "message_stop" }
  );
}

test("Anthropic Replays Two Clarifications And Streams The Resulting Edit", async (context) => {
  const providers = new ProviderManager();
  providers.signIn("anthropic", "anthropic-key");
  context.after(() => providers.signOut());
  const manager = new LLMManager(providers);
  const sheet = createRestoreManagerSheet("Sheet1");
  const questions = ["Which year?", "Which region?"];
  const answers = ["FY2028", "West"];
  const requests = [];
  const fetch = context.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://api.anthropic.com/v1/messages");
    assert.equal(new Headers(init.headers).get("x-api-key"), "anthropic-key");
    assert.equal(new Headers(init.headers).get("anthropic-version"), "2026-10-21");
    assert.equal(
      new Headers(init.headers).get("anthropic-dangerous-direct-browser-access"),
      "true"
    );
    const request = JSON.parse(init.body);
    requests.push(request);
    assert.equal(request.model, "claude-sonnet-5-5");
    assert.ok(request.system);
    assert.equal(request.max_tokens, 32000);
    assert.equal(request.stream, true);
    assert.equal(request.output_config.format.schema.properties.shouldEditSheet.type, "boolean");
    assert.deepEqual(request.tools[0].input_schema.required, ["question"]);
    assert.deepEqual(request.tool_choice, { type: "auto", disable_parallel_tool_use: true });
    if (requests.length <= 2) {
      return anthropicQuestion("tool-" + requests.length, questions[requests.length - 1]);
    } else {
      const text = createSpreadsheetEditResponse().output[0].content[0].text;
      const split = text.indexOf("column headers");
      return anthropicStream(
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: text.slice(0, split) },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: text.slice(split) },
        },
        { type: "message_delta", delta: { stop_reason: "end_turn" } },
        { type: "message_stop" }
      );
    }
  });
  let events = await collectEvents(manager.runMainQueryPrompt("Edit the forecast.", 1, sheet, []));
  for (const [index, answer] of answers.entries()) {
    const clarification = events.at(-1)!;
    assert.equal(clarification.type, "clarification_requested");
    assert.equal(clarification.question, questions[index]);
    events = await collectEvents(
      manager.runClarificationResponsePrompt(
        answer,
        1,
        clarification.updatedLlmConversationMessages
      )
    );
    const id = "tool-" + (index + 1);
    const messages = requests[index + 1].messages;
    assert.deepEqual(messages.slice(0, -2), requests[index].messages);
    assert.deepEqual(messages.slice(-2), [
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "", signature: id + "-signature" },
          { type: "text", text: "Clarification needed." },
          {
            type: "tool_use",
            id,
            name: "ask_clarifying_question",
            input: { question: questions[index] },
          },
        ],
      },
      { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: answer }] },
    ]);
  }
  assert.deepEqual(
    events.filter((event) => event.type === "partial_response").map((event) => event.text),
    ["Lowercased the ", "Lowercased the column headers."]
  );
  const completion = events.at(-1)!;
  assert.equal(completion.type, "complete");
  assert.equal(completion.reply.cellEdits.length, 2);

  fetch.mock.mockImplementation(async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(
      body.messages.some((msg) => JSON.stringify(msg).includes("-signature")),
      false
    );
    assert.equal(body.output_config.format, undefined);
    assert.deepEqual(body.tool_choice, { type: "none" });
    assert.equal(body.tools[0].name, "ask_clarifying_question");
    return new Response(
      JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: "Updated." }] })
    );
  });
  assert.equal(
    await manager.runUpdateAnalysisPrompt(
      "Analyze.",
      sheet,
      sheet,
      completion.updatedLlmConversationMessages
    ),
    "Updated."
  );

  providers.setModel("claude-opus-5-5");
  const comparison = { cellEdits: [], analysis: "West sales increased." };
  fetch.mock.mockImplementation(async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.model, "claude-opus-5-5");
    assert.deepEqual(body.output_config.format.schema.required, ["cellEdits", "analysis"]);
    return new Response(
      JSON.stringify({
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify(comparison) }],
      })
    );
  });
  assert.deepEqual(
    await manager.runScenarioComparisonPrompt(
      "Compare.",
      sheet,
      createRestoreManagerSheet("Scenario 1"),
      [{ purpose: "Output", address: "A1:A1" }],
      completion.updatedLlmConversationMessages
    ),
    comparison
  );

  providers.signIn("openai", "openai-key");
  fetch.mock.mockImplementation(async (_url, init) => {
    const { input } = JSON.parse(init.body);
    assert.equal(input.filter((item) => item.type === "function_call").length, 2);
    assert.equal(JSON.stringify(input).includes("providerMetadata"), false);
    return new Response(JSON.stringify(createOutputTextResponse("Updated.")));
  });
  await manager.runUpdateAnalysisPrompt(
    "Analyze.",
    sheet,
    sheet,
    completion.updatedLlmConversationMessages
  );
});

test("Anthropic Formula Detection And Generation Use Their Native Models", async (context) => {
  const providers = new ProviderManager();
  providers.signIn("anthropic", "formula-key");
  providers.setModel("claude-opus-5-5");
  context.after(() => providers.signOut());
  const models: string[] = [];
  context.mock.method(globalThis, "fetch", async (_url, init) => {
    const body = JSON.parse(init.body);
    models.push(body.model);
    assert.equal(body.output_config.format.type, "json_schema");
    assert.equal(body.stream, undefined);
    const result =
      models.length === 1
        ? {
            shouldInferFormulas: true,
            confidence: "high",
            summary: "One region.",
            regions: [
              {
                targetRange: "A1",
                structure: "single",
                sourceRanges: [],
                relationship: "Test",
                evidenceCells: ["A1"],
              },
            ],
          }
        : { functionSource: "function generateFormulaEdits() { return []; }" };
    return new Response(
      JSON.stringify({
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify(result) }],
      })
    );
  });
  const manager = new LLMManager(providers);
  const events = await collectEvents(
    manager.runFormulaInference(createRestoreManagerSheet("Sheet1"), ["A1"])
  );
  assert.deepEqual(models, ["claude-sonnet-5-5", "claude-opus-5-5"]);
  assert.equal(events.at(-1)?.type, "complete");
});

test("Anthropic Rejects Incomplete Results And Clears Only A Rejected Key", async (context) => {
  const providers = new ProviderManager();
  providers.signIn("anthropic", "test-key");
  context.after(() => providers.signOut());
  const client = new InferenceClient(providers);
  const fetch = context.mock.method(globalThis, "fetch", async () => new Response());
  for (const reason of ["refusal", "max_tokens", "model_context_window_exceeded"]) {
    fetch.mock.mockImplementation(
      async () => new Response(JSON.stringify({ stop_reason: reason, content: [] }))
    );
    await assert.rejects(client.request(createClientRequest()), new RegExp(reason));
    fetch.mock.mockImplementation(async () =>
      anthropicStream(
        { type: "message_delta", delta: { stop_reason: reason } },
        { type: "message_stop" }
      )
    );
    await assert.rejects(
      collectEvents(client.requestStreamEvents(createClientRequest())),
      new RegExp(reason)
    );
  }
  fetch.mock.mockImplementation(async () =>
    anthropicStream({ type: "message_delta", delta: { stop_reason: "end_turn" } })
  );
  await assert.rejects(
    collectEvents(client.requestStreamEvents(createClientRequest())),
    /ended before completion/
  );
  fetch.mock.mockImplementation(async () =>
    anthropicStream({ type: "error", error: { message: "Overloaded" } })
  );
  await assert.rejects(
    collectEvents(client.requestStreamEvents(createClientRequest())),
    /Overloaded/
  );
  assert.equal(providers.getProvider()?.provider, "anthropic");
  fetch.mock.mockImplementation(async () => new Response(null, { status: 401 }));
  await assert.rejects(client.request(createClientRequest()), /Anthropic rejected the API key/);
  assert.equal(providers.getProvider(), undefined);
});

test("Anthropic Stream Uses The Dispatched Provider And Supports Cancellation", async (context) => {
  const providers = new ProviderManager();
  providers.signIn("anthropic", "stream-key");
  context.after(() => providers.signOut());
  const client = new InferenceClient(providers);
  const fetch = context.mock.method(globalThis, "fetch", async () => {
    providers.signIn("openai", "next-provider-key");
    return anthropicStream(
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "North " } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "America" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" } },
      { type: "message_stop" }
    );
  });
  assert.deepEqual(await collectEvents(client.requestStreamEvents(createClientRequest())), [
    { type: "output_text", outputText: "North " },
    { type: "output_text", outputText: "North America" },
    { type: "complete", response: createOutputTextResponse("North America") },
  ]);
  providers.signIn("anthropic", "stream-key");
  fetch.mock.mockImplementation(
    async (_url, init) =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode(
                'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":"Partial"}}\n\n'
              )
            );
            init.signal.addEventListener("abort", () => controller.error(init.signal.reason), {
              once: true,
            });
          },
        })
      )
  );
  const stream = client.requestStreamEvents(createClientRequest());
  assert.deepEqual((await stream.next()).value, { type: "output_text", outputText: "Partial" });
  client.cancelActiveRequest();
  await assert.rejects(stream.next(), /Inference request canceled/);
  assert.equal(providers.getProvider()?.provider, "anthropic");
});

test("OpenAI Save Requires A Nonempty Trimmed Key Without Calling A Provider", (context) => {
  new OpenrouterKeyStore().clear();
  new OpenAIKeyStore().clear();
  const mount = document.createElement("main");
  initializeTaskpaneForTest(mount);
  context.after(() => {
    new OpenAIKeyStore().clear();
    mount.remove();
  });
  const fetchMock = context.mock.method(globalThis, "fetch", async () => {
    throw new Error("Saving an OpenAI key must not make a request.");
  });
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openai")!.click();
  const form = mount.querySelector<HTMLFormElement>("#openai-key-form")!;
  const input = mount.querySelector<HTMLInputElement>("#openai-api-key")!;
  const toggle = mount.querySelector<HTMLButtonElement>("#openai-key-visibility")!;

  for (const emptyKey of ["", "   "]) {
    input.value = emptyKey;
    assert.equal(input.checkValidity(), false);
    form.requestSubmit();
    assert.equal(new OpenAIKeyStore().hasKey(), false);
  }

  input.value = "  arbitrary-key-7f3a  ";
  toggle.click();
  form.requestSubmit();
  assert.equal(
    window.localStorage.getItem("open-workbook-ai-openai-api-key"),
    "arbitrary-key-7f3a"
  );
  assert.equal(window.localStorage.getItem("open-workbook-ai-openrouter-oauth-key"), null);
  assert.notEqual(mount.querySelector("#chat-page"), null);
  assert.equal(input.value, "");
  assert.equal(input.type, "password");
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  assert.equal(
    mount.querySelector(".account-menu-caption")!.textContent,
    "Signed in to OpenAI · key …7f3a"
  );
  assert.equal(mount.innerHTML.includes("arbitrary-key-7f3a"), false);
  assert.equal(mount.querySelector<HTMLButtonElement>("#chat-send")!.disabled, true);
  assert.equal(fetchMock.mock.callCount(), 0);
});

test("OpenAI Reload Restores Masked Identity And Sign Out Clears Memory And Storage", (context) => {
  new OpenrouterKeyStore().clear();
  new OpenAIKeyStore().set("saved-openai-key-1234");
  const mount = document.createElement("main");
  document.body.appendChild(mount);
  initializeTaskpaneForTest(mount);
  context.after(() => {
    window.localStorage.removeItem("open-workbook-ai-openai-api-key");
    window.localStorage.removeItem("open-workbook-ai-openrouter-api-key");
    mount.remove();
  });
  const signedIn = mount.querySelector<HTMLElement>("#chat-page")!;
  assert.notEqual(signedIn, null);
  assert.equal(
    mount.querySelector(".account-menu-caption")!.textContent,
    "Signed in to OpenAI · key …1234"
  );
  assert.equal(mount.querySelector("#openai-api-key"), null);
  assert.equal(mount.innerHTML.includes("saved-openai-key-1234"), false);
  window.localStorage.setItem("open-workbook-ai-openrouter-api-key", "unrelated-legacy-record");
  const effects: string[] = [];
  mount.querySelector<HTMLElement>("[popover]")!.hidePopover = () => effects.push("close menu");
  const clear = OpenAIKeyStore.prototype.clear;
  context.mock.method(OpenAIKeyStore.prototype, "clear", function (this: OpenAIKeyStore) {
    assert.deepEqual(effects, ["close menu"]);
    clear.call(this);
    assert.equal(this.hasKey(), false);
    effects.push("clear key");
  });

  mount.querySelector<HTMLButtonElement>("#account-sign-out")!.click();
  assert.deepEqual(effects, ["close menu", "clear key"]);
  assert.equal(window.localStorage.getItem("open-workbook-ai-openai-api-key"), null);
  assert.equal(
    window.localStorage.getItem("open-workbook-ai-openrouter-api-key"),
    "unrelated-legacy-record"
  );
  assert.equal(mount.contains(signedIn), false);
  assert.notEqual(mount.querySelector("#welcome-page"), null);
  assert.equal(signedIn.querySelector(".account-menu-caption")!.textContent, "");
});

test("OpenAI Key Store Restores And Clears Its Own Key Independently Of OpenRouter", (context) => {
  const openAiStore = new OpenAIKeyStore();
  const openRouterStore = new OpenrouterKeyStore();
  context.after(() => {
    openAiStore.clear();
    openRouterStore.clear();
  });
  openRouterStore.set("openrouter-key");
  openAiStore.set("openai-key");
  assert.equal(new OpenAIKeyStore().get(), "openai-key");
  assert.equal(openRouterStore.get(), "openrouter-key");
  openAiStore.clear();
  assert.equal(openAiStore.hasKey(), false);
  assert.equal(new OpenAIKeyStore().hasKey(), false);
  assert.throws(() => openAiStore.get());
  assert.equal(new OpenrouterKeyStore().get(), "openrouter-key");
});

test("Provider Sign-In Switches The Retained Model Selector And Preserves Matching Choices", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("openai-key");
  const mount = document.createElement("main");
  document.body.appendChild(mount);
  context.after(() => {
    openrouterStore.clear();
    openAiStore.clear();
    mount.remove();
  });
  initializeTaskpaneForTest(mount);
  mount.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  const chat = mount.querySelector("#chat-page")!;
  const select = mount.querySelector<HTMLSelectElement>("#chat-model")!;
  assert.deepEqual(Array.from(select.options, (option) => option.value), [
    "gpt-6.2-sol",
    "gpt-6.2-astra",
  ]);

  select.value = "gpt-6.2-astra";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  mount.querySelector<HTMLButtonElement>("#account-sign-out")!.click();
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openrouter")!.click();
  mount.querySelector<HTMLButtonElement>("#openrouter-use-key")!.click();
  mount.querySelector<HTMLInputElement>("#openrouter-api-key")!.value = "openrouter-key";
  mount.querySelector<HTMLFormElement>("#openrouter-key-form")!.requestSubmit();
  assert.equal(mount.querySelector("#chat-page"), chat);
  assert.equal(mount.querySelector("#chat-model"), select);
  assert.equal(select.value, "openai/gpt-6.2-astra:exacto");
  assert.equal(select.options.length, 4);

  select.value = "anthropic/claude-opus-5.5:nitro";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  mount.querySelector<HTMLButtonElement>("#account-sign-out")!.click();
  openProviderPicker(mount);
  mount.querySelector<HTMLButtonElement>("#choose-openai")!.click();
  mount.querySelector<HTMLInputElement>("#openai-api-key")!.value = "new-openai-key";
  mount.querySelector<HTMLFormElement>("#openai-key-form")!.requestSubmit();
  assert.equal(mount.querySelector("#chat-page"), chat);
  assert.equal(select.value, "gpt-6.2-sol");
  assert.equal(select.options.length, 2);
});

test("Chat Input Submits Multiline Text Through Send And Plain Enter", (context) => {
  const { mount, session } = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const submit = context.mock.method(session, "submitMessage", async function* () {});
  document.body.appendChild(mount);
  context.after(() => mount.remove());
  const input = mount.querySelector<HTMLTextAreaElement>("textarea")!;
  const send = mount.querySelector<HTMLButtonElement>("#chat-send")!;
  const draft = "First line\nSecond line";
  const form = mount.querySelector<HTMLFormElement>("#chat-form")!;

  input.value = "   ";
  input.dispatchEvent(new window.Event("input"));
  assert.equal(send.disabled, true);
  form.requestSubmit();
  assert.equal(submit.mock.callCount(), 0);
  input.value = draft;
  input.dispatchEvent(new window.Event("input"));
  send.click();
  input.value = draft;
  input.dispatchEvent(new window.Event("input"));
  input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
  assert.deepEqual(submit.mock.calls.map(call => call.arguments[0]), [draft, draft]);

  input.value = draft;
  for (const modifiers of [
    { shiftKey: true },
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
    { isComposing: true },
  ]) {
    const event = new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true, ...modifiers });
    input.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  }
  assert.equal(submit.mock.callCount(), 2);
  assert.equal(input.value, draft);
});

test("Chat Input Disabling Preserves The Draft And Clearing Reuses The Form", (context) => {
  const { app, mount, session } = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const submit = context.mock.method(session, "submitMessage", async function* () {});
  document.body.appendChild(mount);
  context.after(() => mount.remove());
  const { chatSnapshot } = app.contentState;
  const form = mount.querySelector<HTMLFormElement>("form")!;
  const input = form.querySelector<HTMLTextAreaElement>("textarea")!;
  const send = form.querySelector<HTMLButtonElement>("#chat-send")!;
  input.value = "Keep this\ndraft";

  chatSnapshot.set({ ...chatSnapshot.get(), canSubmit: false });
  assert.equal(input.disabled, true);
  assert.equal(send.disabled, true);
  send.click();
  form.requestSubmit();
  assert.equal(submit.mock.callCount(), 0);
  assert.equal(input.value, "Keep this\ndraft");

  chatSnapshot.set({ ...chatSnapshot.get(), canSubmit: true });
  assert.equal(input.disabled, false);
  assert.equal(send.disabled, false);
  send.click();
  assert.deepEqual(submit.mock.calls.map(call => call.arguments[0]), ["Keep this\ndraft"]);
  assert.equal(input.value, "");
  assert.equal(mount.querySelector("form"), form);
});

test("ChatSession Streams Detached Snapshots Without A DOM", async (context) => {
  const originalDocument = globalThis.document;
  globalThis.document = undefined;
  context.after(() => {
    globalThis.document = originalDocument;
    openrouterKeyStore.clear();
  });
  const workbook = createWorkbook();
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const session = new ChatSession(providerManager, workbook.excelApi);
  context.mock.method(
    LLMManager.prototype,
    "runMainQueryPrompt",
    async function* (): AsyncGenerator<SpreadsheetPromptEvent> {
      yield { type: "partial_response", text: "First part" };
      yield { type: "partial_response", text: "Complete answer" };
      yield {
        type: "complete",
        reply: {
          message: "Complete answer",
          shouldEditSheet: false,
          createNewSheet: false,
          cellEdits: [],
          comparisonRanges: [],
        },
        updatedLlmConversationMessages: [],
      };
    }
  );
  const initial = session.getSessionSnapshot();
  const updates = await collectSessionUpdates(session.submitMessage("Analyze this sheet."));
  const partial = updates.find((snapshot) =>
    snapshot.transcript.some((entry) => entry.kind === "message" && entry.text === "First part")
  )!;
  assert.ok(partial);
  assert.equal(partial.actionRunning, true);
  assert.equal(partial.canSubmit, false);
  assert.equal(partial.canRestore, false);
  assert.equal(initial.transcript.length, 1);
  assert.equal(updates.at(-1)!.actionRunning, false);
  assert.equal(updates.at(-1)!.canSubmit, true);
  assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
  const savedPartial = structuredClone(partial);
  session.resetChat();
  assert.deepEqual(partial, savedPartial);
  assert.equal(session.getSessionSnapshot().transcript.length, 1);
  // Mutating a consumer's copy cannot change session-owned state.
  const consumerCopy = session.getSessionSnapshot();
  (consumerCopy.transcript as ChatTranscriptEntry[]).length = 0;
  assert.equal(session.getSessionSnapshot().transcript.length, 1);
});

test("ChatSession Actions Reserve The Session Until A Started Stream Is Closed", async () => {
  const session = new ChatSession(undefined, createWorkbook().excelApi);
  const initial = session.getSessionSnapshot();
  for (const start of [
    () => session.submitMessage("Analyze this sheet."),
    () => session.inferFormulasInSelection(),
    () => session.acceptPendingDiff(),
    () => session.rejectPendingDiff(),
    () => session.restoreToPoint(1),
  ]) {
    const updates = start();
    assert.throws(() => session.submitMessage("Concurrent request"), /already running/);
    for await (const update of updates) {
      assert.equal(update.type, "snapshot");
      assert.equal(update.actionRunning, true);
      assert.equal(update.snapshot.actionRunning, true);
      break;
    }
    assert.deepEqual(session.getSessionSnapshot(), initial);
  }
});

test("ChatSession Review And Restore Snapshots Follow Workbook Decisions", async () => {
  for (const decision of ["accept", "reject"] as const) {
    const workbook = createWorkbook();
    const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
    providerManager.signIn("openrouter", "unit-test-key");
    const session = new ChatSession(providerManager, workbook.excelApi);
    const mocks = installMocks((request) => {
      if ((request.text as { format: { type: string } }).format.type === "text") {
        return createOutputTextResponse("Updated analysis.");
      } else {
        return getOpenRouterResponseBody(request);
      }
    });
    try {
      await collectSessionUpdates(session.submitMessage("Lowercase the headers."));
      const pending = session.getSessionSnapshot();
      assert.equal(pending.canReview, true);
      assert.equal(pending.reviewSheetName, pending.pendingEdit!.diffSheetName);
      assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
      const updates = await collectSessionUpdates(
        decision === "accept" ? session.acceptPendingDiff() : session.rejectPendingDiff()
      );
      assert.equal(updates[0].canReview, false);
      assert.equal(updates[0].reviewSheetName, pending.reviewSheetName);
      assert.equal(workbook.hasSheet(pending.pendingEdit!.diffSheetName), false);
      assert.equal(session.getSessionSnapshot().reviewSheetName, undefined);
      if (decision === "accept") {
        const analyzing = updates.find((snapshot) =>
          snapshot.transcript.some(
            (entry) => entry.kind === "working" && entry.text === "Analyzing accepted changes..."
          )
        )!;
        assert.ok(analyzing);
        assert.equal(analyzing.canRestore, false);
        assert.equal(analyzing.reviewSheetName, undefined);
        assert.equal(analyzing.restorePoints.length, 1);
        assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
        const point = session.getSessionSnapshot().restorePoints[0];
        assert.equal(point.sheetName, "Sheet1");
        await collectSessionUpdates(session.submitMessage("Another edit."));
        const laterDiff = session.getSessionSnapshot().pendingEdit!.diffSheetName;
        await collectSessionUpdates(session.restoreToPoint(point.id));
        assert.equal(workbook.hasSheet(laterDiff), false);
        assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
        assert.equal(session.getSessionSnapshot().restorePoints.length, 0);
        assert.equal(session.getSessionSnapshot().transcript.length, 1);
      } else if (decision === "reject") {
        assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
        assert.equal(session.getSessionSnapshot().restorePoints.length, 0);
      }
    } finally {
      mocks.restore();
    }
  }
});

test("ChatSession Continues Clarifications And Creates Scenarios", async (context) => {
  context.after(() => openrouterKeyStore.clear());
  const workbook = createWorkbook();
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const session = new ChatSession(providerManager, workbook.excelApi);
  context.mock.method(
    LLMManager.prototype,
    "runMainQueryPrompt",
    async function* (_message, workflowId): AsyncGenerator<SpreadsheetPromptEvent> {
      yield {
        type: "clarification_requested",
        question: "Which units?",
        updatedLlmConversationMessages: [
          { role: "user", text: "Create a scenario.", workflowId },
          {
            toolCall: {
              type: "function_call",
              id: "question",
              call_id: "question-call",
              name: "ask_clarifying_question",
              arguments: JSON.stringify({ question: "Which units?" }),
            },
            workflowId,
          },
        ],
      };
    }
  );
  context.mock.method(
    LLMManager.prototype,
    "runClarificationResponsePrompt",
    async function* (answer): AsyncGenerator<SpreadsheetPromptEvent> {
      assert.equal(answer, "Double the units.");
      yield { type: "creating_scenario_sheet" };
      yield {
        type: "complete",
        reply: {
          message: "Created a doubled-units scenario.",
          shouldEditSheet: true,
          createNewSheet: true,
          cellEdits: [{ address: "B2", newFormula: 2400 }],
          comparisonRanges: [],
        },
        updatedLlmConversationMessages: [],
      };
    }
  );
  context.mock.method(LLMManager.prototype, "runScenarioComparisonPrompt", async () => ({
    cellEdits: [{ address: "A4", newFormula: "Comparison" }],
    analysis: "Units doubled.",
  }));
  await collectSessionUpdates(session.submitMessage("Create a scenario."));
  assert.equal(session.getSessionSnapshot().workflowState, "awaiting_clarification");
  assert.equal(session.getSessionSnapshot().canSubmit, true);
  const updates = await collectSessionUpdates(session.submitMessage("Double the units."));
  assert.ok(
    updates.some((snapshot) =>
      snapshot.transcript.some(
        (entry) => entry.kind === "working" && entry.text.includes("Creating comparison")
      )
    )
  );
  const final = session.getSessionSnapshot();
  assert.equal(final.workflowState, "answered");
  assert.equal(final.pendingEdit, undefined);
  assert.equal(final.restorePoints.length, 0);
  assert.ok(
    final.transcript.some((entry) => entry.kind === "message" && entry.text === "Units doubled.")
  );
  assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
  const scenario = workbook.getSheet(workbook.getActiveSheetName());
  assert.equal(scenario.formulas[1][1], 2400);
  assert.equal(scenario.formulas[3][0], "Comparison");
});

test("Canceling Streamed Replies Restores The Prior Conversation And Input", async (context) => {
  const workbook = createWorkbook();
  const session = new ChatSession(new ProviderManager(), workbook.excelApi);
  session.signIn("openrouter", "unit-test-key");
  context.after(() => session.signOut());
  const delta = (text: string) => ({ type: "response.output_text.delta", delta: text });
  const toolCall = {
    type: "function_call",
    id: "question",
    call_id: "question-call",
    name: "ask_clarifying_question",
    arguments: JSON.stringify({ question: "Which units?" }),
  };
  const streamedResponse = (...events: object[]) =>
    new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""));
  let signal: AbortSignal | undefined;
  const fetch = context.mock.method(globalThis, "fetch", async (_input, init) => {
    assert.ok(init?.signal);
    signal = init.signal;
    const request = JSON.parse(init.body);
    if (!request.stream) {
      return createOpenRouterResponse(createOutputTextResponse("The edit was applied."), false);
    }
    if (request.input.at(-1).content?.includes("Ask a question")) {
      return streamedResponse({ type: "response.completed", response: { output: [toolCall] } });
    }
    if (request.input.at(-1).output === "All units") {
      assert.deepEqual(
        request.input.filter((entry) => entry.type === "function_call_output"),
        [{ type: "function_call_output", call_id: toolCall.call_id, output: "All units" }]
      );
      return createOpenRouterResponse(createSpreadsheetEditResponse(), true);
    }
    return streamedResponse(
      delta('{"shouldEditSheet":true,"createNewSheet":false,"editExplanation":"Partial'),
      delta(' output"}'),
      { type: "response.completed" }
    );
  });

  async function cancelOnPartialReply(message: string) {
    const before = session.getSessionSnapshot();
    let sawPartial = false;
    let sawCancellation = false;
    for await (const update of session.submitMessage(message)) {
      assert.equal(sawCancellation, false);
      if (update.type === "canceled") {
        sawCancellation = true;
        assert.equal(update.inputToRestore, message);
        assert.deepEqual(update.snapshot, before);
      } else if (
        update.snapshot.transcript.some(
          (entry) => entry.kind === "message" && entry.text === "Partial"
        )
      ) {
        sawPartial = true;
        assert.equal(session.cancelMessage(), undefined);
        session.cancelMessage();
        assert.equal(signal?.aborted, true);
      }
      assert.ok(
        !update.transcript.some(
          (entry) => entry.kind === "message" && entry.text === "Partial output"
        )
      );
    }
    assert.ok(sawPartial && sawCancellation);
  }

  session.cancelMessage();
  await cancelOnPartialReply("Explain the units.\nKeep it brief.");
  await collectSessionUpdates(session.submitMessage("Ask a question"));
  assert.equal(session.getSessionSnapshot().workflowState, "awaiting_clarification");
  assert.throws(() => session.inferFormulasInSelection(), /awaiting_clarification/);
  await cancelOnPartialReply("Just the first row");
  await collectSessionUpdates(session.submitMessage("All units"));
  await collectSessionUpdates(session.acceptPendingDiff());
  assert.equal(session.getSessionSnapshot().restorePoints.length, 1);
  assert.equal(fetch.mock.callCount(), 5);
});

test("Canceling Follow-Up Analysis Preserves Completed Worksheet Changes", async (context) => {
  for (const scenario of [true, false]) {
    await context.test(
      scenario ? "Scenario comparison" : "Post-Accept impact analysis",
      async (testContext) => {
        const workbook = createWorkbook();
        const session = new ChatSession(new ProviderManager(), workbook.excelApi);
        session.signIn("openrouter", "unit-test-key");
        testContext.after(() => session.signOut());
        const initialResponse = scenario
          ? createOutputTextResponse({
              shouldEditSheet: true,
              createNewSheet: true,
              editExplanation: "Double the units.",
              cellEdits: [{ address: "B2", newFormula: 2400 }],
              comparisonRanges: [{ address: "A1:B2", purpose: "Compare units" }],
            })
          : createSpreadsheetEditResponse();
        let analysisAborted = false;
        testContext.mock.method(globalThis, "fetch", async (_input, init) => {
          if (JSON.parse(init.body).stream) {
            return createOpenRouterResponse(initialResponse, true);
          }
          return new Response(
            new ReadableStream({
              start(controller) {
                init.signal.addEventListener(
                  "abort",
                  () => {
                    analysisAborted = true;
                    controller.error(new DOMException("Response body aborted.", "AbortError"));
                  },
                  { once: true }
                );
                setImmediate(() => session.cancelMessage());
              },
            })
          );
        });

        const submission = session.submitMessage("Update the worksheet.");
        if (!scenario) {
          await collectSessionUpdates(submission);
        }
        const action = scenario ? submission : session.acceptPendingDiff();
        let sawCancellation = false;
        for await (const update of action) {
          assert.equal(sawCancellation, false);
          if (update.type === "canceled") {
            sawCancellation = true;
            assert.equal(update.inputToRestore, undefined);
            assert.equal(update.snapshot.actionRunning, false);
            assert.equal(update.snapshot.workflowState, "answered");
            assert.equal(update.snapshot.pendingEdit, undefined);
            assert.ok(update.snapshot.transcript.every((entry) => entry.kind !== "working"));
          }
        }
        assert.ok(analysisAborted && sawCancellation);
        const final = session.getSessionSnapshot();
        if (scenario) {
          const sheet = workbook.getSheet(workbook.getActiveSheetName());
          assert.deepEqual(sheet.formulas, [sheetFormulas[0], ["Aldoxin", 2400]]);
          assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
          assert.equal(final.restorePoints.length, 0);
          assert.ok(
            final.transcript.some(
              (entry) =>
                entry.kind === "message" && entry.text === "Scenario created. Comparison canceled."
            )
          );
        } else {
          assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
          assert.equal(final.restorePoints.length, 1);
          assert.ok(
            final.transcript.some(
              (entry) => entry.kind === "message" && entry.presentation?.decision === "accepted"
            )
          );
        }
      }
    );
  }
});

test("Composer Stop Restores A Submitted Draft Or Confirms Accepted Changes", async (context) => {
  for (const accept of [false, true]) {
    await context.test(accept ? "Accept analysis" : "Main query", { timeout: 5000 }, async (t) => {
      const workbook = createWorkbook();
      const chat = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
      const { mount, session } = chat;
      document.body.appendChild(mount);
      t.after(() => mount.remove());
      let signalRequestStarted!: () => void;
      const requestStarted = new Promise<void>((resolve) => {
        signalRequestStarted = resolve;
      });
      t.mock.method(globalThis, "fetch", async (_input, init) => {
        if (accept && JSON.parse(init.body).stream) {
          return createOpenRouterResponse(createSpreadsheetEditResponse(), true);
        }
        return new Promise<Response>((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
          signalRequestStarted();
        });
      });
      const cancel = t.mock.method(session, "cancelMessage");
      const input = mount.querySelector<HTMLTextAreaElement>("#chat-input")!;
      const send = mount.querySelector<HTMLButtonElement>("#chat-send")!;
      const stop = mount.querySelector<HTMLButtonElement>("#chat-stop")!;
      const notice = mount.querySelector("#chat-stop-notice")!;
      const draft = "  Lowercase the headers.\nKeep the remaining cells.  ";

      if (accept) await submitChatMessageForTest(chat, draft);
      const action = accept
        ? runChatButtonForTest(chat, "#chat-accept")
        : submitChatMessageForTest(chat, draft);
      await requestStarted;
      assert.equal(stop.hidden, false);
      assert.equal(stop.disabled, false);
      assert.equal(stop.type, "button");
      assert.equal(send.hidden, true);
      assert.equal(input.disabled, true);
      assert.equal(mount.querySelector<HTMLSelectElement>("#chat-model")!.disabled, false);
      stop.click();
      assert.match(stop.textContent!, /Stopping…/);
      assert.equal(stop.disabled, true);
      stop.click();
      assert.equal(cancel.mock.callCount(), 1);
      await action;

      assert.equal(stop.hidden, true);
      assert.equal(send.hidden, false);
      assert.equal(input.disabled, false);
      if (accept) {
        assert.equal(notice.textContent, "Stopped the summary. Your changes were kept.");
        assert.equal(input.value, "");
        assert.equal(send.disabled, true);
        assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
        assert.equal(session.getSessionSnapshot().restorePoints.length, 1);
      } else {
        assert.equal(notice.textContent, "Stopped query.");
        assert.equal(input.value, draft);
        assert.equal(document.activeElement, input);
        assert.equal(send.disabled, false);
        assert.ok(!mount.querySelector(".chat-message.human"));
        input.value += "Edited";
        input.dispatchEvent(new window.Event("input"));
        assert.equal(notice.textContent, "");
      }
    });
  }
});

test("ProviderManager Owns Sign-In, Model Selection, And Provider Request Settings", (context) => {
  const routerStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  routerStore.clear();
  openAiStore.clear();
  const manager = new ProviderManager(routerStore, openAiStore);
  context.after(() => {
    routerStore.clear();
    openAiStore.clear();
  });

  assert.equal(manager.getProvider(), undefined);
  assert.deepEqual(manager.getModelOptions(), []);
  assert.throws(() => manager.getModel(), /Sign in before selecting a model/);

  manager.signIn("openrouter", "router-key");
  assert.equal(manager.getProvider()?.keyStore, routerStore);
  assert.equal(manager.getProvider()?.endpoint, "https://openrouter.ai/api/v1/responses");
  assert.equal(manager.getModelOptions().length, 4);
  assert.equal(manager.getModel().config.model, "openai/gpt-6.2-sol:exacto");
  manager.setModel("openai/gpt-6.2-astra:exacto");

  manager.signIn("openai", "openai-key");
  assert.equal(routerStore.hasKey(), false);
  assert.equal(manager.getProvider()?.keyStore, openAiStore);
  assert.equal(manager.getProvider()?.endpoint, "https://api.openai.com/v1/responses");
  assert.equal(manager.getModelOptions().length, 2);
  assert.equal(manager.getModel().config.model, "gpt-6.2-astra");
  assert.equal(manager.getPreprocessModelConfigs().detection.model, "gpt-5.6-sol");

  manager.signOut();
  assert.equal(openAiStore.hasKey(), false);
  assert.equal(manager.getProvider(), undefined);
  assert.deepEqual(manager.getModelOptions(), []);
});

test("ChatSession Returns Recoverable Error State And Keeps Credentials Out Of Snapshots", async (context) => {
  const routerStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  const providerManager = new ProviderManager(routerStore, openAiStore);
  const session = new ChatSession(providerManager, createWorkbook().excelApi);
  context.after(() => {
    routerStore.clear();
    openAiStore.clear();
  });
  assert.equal(session.getProviderStatus(), undefined);
  session.signIn("openrouter", "session-router-secret");
  session.setModel("openai/gpt-6.2-astra:exacto");
  assert.equal(routerStore.get(), "session-router-secret");
  assert.deepEqual(session.getProviderStatus(), { provider: "openrouter", keySuffix: "cret" });
  context.mock.method(
    LLMManager.prototype,
    "runMainQueryPrompt",
    async function* (): AsyncGenerator<SpreadsheetPromptEvent> {
      yield { type: "partial_response", text: "Started answering" };
      throw new Error("Model unavailable");
    }
  );
  context.mock.method(console, "debug", () => {});
  const updates = await collectSessionUpdates(session.submitMessage("Analyze."));
  const failed = updates.at(-1)!;
  assert.equal(failed.workflowState, "errored");
  assert.equal(failed.actionRunning, false);
  assert.equal(failed.canSubmit, true);
  assert.equal(
    failed.transcript.some((entry) => entry.kind === "working"),
    false
  );
  assert.ok(
    failed.transcript.some(
      (entry) =>
        entry.kind === "message" && entry.text.includes("could not get an assistant response")
    )
  );
  session.signOut();
  assert.equal(session.getSessionSnapshot().provider, undefined);
  assert.equal(session.getProviderStatus(), undefined);
  assert.equal(routerStore.hasKey(), false);
  assert.deepEqual(session.getSessionSnapshot().transcript, failed.transcript);
  session.signIn("openai", "session-openai-secret");
  const signedIn = session.getSessionSnapshot();
  assert.equal(signedIn.provider, "openai");
  assert.equal(signedIn.selectedModelId, "gpt-6.2-astra");
  assert.equal(openAiStore.get(), "session-openai-secret");
  assert.deepEqual(session.getProviderStatus(), { provider: "openai", keySuffix: "cret" });
  assert.equal(JSON.stringify(signedIn).includes("session-openai-secret"), false);
  assert.equal(JSON.stringify(updates).includes("session-router-secret"), false);
  session.resetChat();
  assert.equal(session.getSessionSnapshot().selectedModelId, "gpt-6.2-astra");
  session.signOut();
  assert.equal(openAiStore.hasKey(), false);
});

async function collectSessionUpdates(
  updates: AsyncIterable<ChatSessionSnapshot>
): Promise<ChatSessionSnapshot[]> {
  const snapshots: ChatSessionSnapshot[] = [];
  for await (const snapshot of updates) {
    snapshots.push(snapshot);
  }
  return snapshots;
}

test("Native Model Select Retains Selection Through Review And Clear", async (context) => {
  const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const mount = chatWindow.mount;
  document.body.appendChild(mount);
  context.after(() => mount.remove());
  const select = mount.querySelector<HTMLSelectElement>("#chat-model")!;

  assert.equal(select.value, "openai/gpt-6.2-sol:exacto");
  assert.equal(select.parentElement!.previousElementSibling!.id, "chat-input");
  assert.deepEqual(
    Array.from(select.options, (option) => option.value),
    [
      "openai/gpt-6.2-sol:exacto",
      "openai/gpt-6.2-astra:exacto",
      "anthropic/claude-sonnet-5.5:nitro",
      "anthropic/claude-opus-5.5:nitro",
    ]
  );
  select.value = "anthropic/claude-opus-5.5:nitro";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  assert.equal(select.value, "anthropic/claude-opus-5.5:nitro");

  const { chatSnapshot } = chatWindow.app.contentState;
  chatSnapshot.set({ ...chatSnapshot.get(), canSubmit: false, canReview: true });
  assert.equal(mount.querySelector<HTMLFormElement>("#chat-form")!.hidden, true);
  assert.equal(mount.querySelector<HTMLElement>(".chat-review-footer")!.hidden, false);
  assert.equal(select.value, "anthropic/claude-opus-5.5:nitro");
  await runChatButtonForTest(chatWindow, "#chat-clear");
  assert.equal(select.value, "anthropic/claude-opus-5.5:nitro");
  assert.equal(mount.querySelector<HTMLFormElement>("#chat-form")!.hidden, false);

  const newChatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  assert.equal(
    newChatWindow.mount.querySelector<HTMLSelectElement>("#chat-model")!.value,
    "openai/gpt-6.2-sol:exacto"
  );
});

test("Selecting A Model In Chat Sends It With The Next Main Request", async () => {
  const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const mocks = installMocks((requestBody) => {
    const format = requestBody.text as { format: { name?: string } };
    if (format.format.name === "formula_inference_plan") {
      return createNoEditResponse();
    } else {
      return createOutputTextResponse({
        shouldEditSheet: false,
        createNewSheet: false,
        answer: "Answered.",
        editExplanation: null,
        cellEdits: [],
        comparisonRanges: [],
      });
    }
  });

  try {
    const mount = chatWindow.mount;
    const select = mount.querySelector<HTMLSelectElement>("#chat-model")!;
    select.value = "openai/gpt-6.2-astra:exacto";
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
    await submitChatMessageForTest(chatWindow, "Summarize the sheet.");
    assert.deepEqual(
      mocks.requests.map(({ model }) => model),
      ["openai/gpt-6.2-astra:exacto"]
    );
  } finally {
    mocks.restore();
  }
});

test("Chat Input Caps And Shrinks Its Height Using Supplied Layout Measurements", () => {
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  mount.innerHTML = chatPageHtml;
  const taskpaneModule = loadTaskpaneModuleForTest();
  taskpaneModule.createTaskpaneApp(new ChatSession());
  const chatInput = new taskpaneModule.ChatInput(
    mount.querySelector<HTMLElement>(".chat-input-mount")!,
    mount.querySelector<HTMLElement>("#chat-window")!,
    () => {}
  );
  const input = mount.querySelector<HTMLTextAreaElement>("textarea")!;
  // jsdom supplies no layout; simulate measurements to check sizing decisions.
  input.style.setProperty("--chat-input-min-height", "34px");
  input.style.border = "1px solid black";
  input.value = "A multiline draft";
  let scrollHeight = 140;
  Object.defineProperty(input, "clientWidth", { value: 200 });
  Object.defineProperty(input, "scrollHeight", { get: () => scrollHeight });

  try {
    chatInput.updateUIState({ type: "panel_resized", maxHeight: 100 });
    assert.equal(input.style.height, "100px");
    assert.equal(input.style.overflowY, "auto");

    chatInput.updateUIState({ type: "panel_resized", maxHeight: 200 });
    assert.equal(input.style.height, "142px");
    assert.equal(input.style.overflowY, "hidden");

    scrollHeight = 50;
    input.dispatchEvent(new window.Event("input"));
    assert.equal(input.style.height, "52px");

    // Even when the placeholder wraps, an empty draft stays at one line.
    scrollHeight = 80;
    chatInput.updateUIState({ type: "clear" });
    assert.equal(input.style.height, "34px");

    chatInput.updateUIState({ type: "panel_resized", maxHeight: 20 });
    assert.equal(input.style.height, "20px");
    assert.equal(input.style.minHeight, "20px");
  } finally {
    mount.remove();
  }
});

test("Chat Window Retains Its Draft On Clear And Captures Multiline Submission Before Clearing", async () => {
  const workbook = createWorkbook();
  const chatWindow = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
  const form = chatWindow.mount.querySelector<HTMLFormElement>("form")!;
  const input = form.querySelector<HTMLTextAreaElement>("textarea")!;
  const send = form.querySelector<HTMLButtonElement>("#chat-send")!;
  const clear = chatWindow.mount.querySelector<HTMLButtonElement>("#chat-clear")!;
  const reviewButtons = Array.from(chatWindow.mount.querySelectorAll(".chat-diff-action"));
  const draft = "Make all column headers lower case.\nKeep the remaining cells unchanged.";
  input.value = draft;
  clear.click();
  assert.equal(form.contains(clear), false);
  assert.equal(input.value, draft);
  assert.equal(chatWindow.mount.querySelector("form"), form);

  const mocks = installMocks();
  try {
    const submission = submitChatMessageForTest(chatWindow, draft);
    await waitForBusySnapshot(chatWindow.app);
    assert.equal(input.value, "");
    assert.equal(input.disabled, true);
    assert.equal(send.disabled, true);
    await submission;
    assert.equal(input.disabled, true);
    assert.equal(send.disabled, true);
    assert.equal(clear.disabled, false);
    assert.ok(
      getChatStateForTest(chatWindow).transcript.some(
        (entry) => entry.kind === "message" && entry.source === "human" && entry.text === draft
      )
    );
    assert.ok(
      mocks.requests.some((request) =>
        request.input.some((item) =>
          JSON.stringify(item).includes("Keep the remaining cells unchanged.")
        )
      )
    );

    await runChatButtonForTest(chatWindow, "#chat-clear");
    reviewButtons.forEach((button, index) => {
      assert.equal(chatWindow.mount.querySelectorAll(".chat-diff-action")[index], button);
    });
    assert.equal(
      chatWindow.mount.querySelector<HTMLElement>(".chat-review-footer")!.hidden,
      true
    );
    assert.equal(input.disabled, false);
    assert.equal(send.disabled, true);
    assert.equal(chatWindow.mount.querySelector(".chat-scope")!.textContent, "");
    assert.equal(chatWindow.mount.querySelector("form"), form);
  } finally {
    await waitForBackgroundWork();
    mocks.restore();
  }
});

test("Model Proposed Updates Are Reflected In The Generated Diff Sheet", async () => {
  const workbook = createWorkbook();
  const chatWindow = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
  const mocks = installMocks();

  try {
    const result = await submitChatMessageForTest(
      chatWindow,
      "Make all column headers lower case."
    );

    assert.equal(result.didCreateDiff, true);
    assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
    assert.deepEqual(workbook.getSheet("Diff 1").formulas, [
      ["product", "units"],
      ["Aldoxin", 1200],
    ]);
    assert.equal(workbook.getActiveSheetName(), "Diff 1");
    assert.equal(workbook.getCellFormat("Diff 1", "A1").fillColor, "#00B050");
    assert.equal(workbook.getCellFormat("Diff 1", "B1").fillColor, "#00B050");
  } finally {
    await waitForBackgroundWork();
    mocks.restore();
  }
});

test("Review Footer Replaces The Composer And Preserves Control Bindings And Drafts", async (context) => {
  const { app, mount, session } = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const { chatSnapshot } = app.contentState;
  const actions: string[] = [];
  context.mock.method(session, "acceptPendingDiff", async function* () { actions.push("accept"); });
  context.mock.method(session, "rejectPendingDiff", async function* () { actions.push("reject"); });
  context.mock.method(session, "restoreToPoint", async function* (id) { actions.push(`restore ${id}`); });
  const resetChat = session.resetChat.bind(session);
  context.mock.method(session, "resetChat", () => { actions.push("clear"); resetChat(); });
  document.body.appendChild(mount);
  context.after(() => mount.remove());
  const form = mount.querySelector("form")!;
  const input = mount.querySelector("textarea")!;
  const footer = mount.querySelector<HTMLElement>(".chat-review-footer")!;
  const buttons = Array.from(footer.querySelectorAll<HTMLButtonElement>("button"));
  assert.equal(footer.hidden, true);
  const entries: ChatTranscriptEntry[] = [
    { kind: "restore", restorePointId: 7, workflowId: 1 },
  ];
  input.value = "Keep this\nunsent draft";
  chatSnapshot.set({ ...chatSnapshot.get(), reviewSheetName: "Diff <2>" });
  assert.equal(footer.hidden, true);
  chatSnapshot.set({
    ...chatSnapshot.get(),
    transcript: entries,
    restorePoints: [{ id: 7, sheetName: "Sheet1", acceptedAt: Date.now() }],
    canSubmit: false,
    canReview: true,
  });

  assert.equal(form.hidden, true);
  assert.equal(footer.hidden, false);
  assert.equal(input.disabled, true);
  assert.equal(mount.querySelectorAll(".chat-diff-action").length, 2);
  assert.equal(mount.querySelector("#chat-messages .chat-diff-action"), null);
  assert.equal(form.contains(footer), false);
  assert.equal(mount.querySelector(".chat-scope .chat-sheet-name")!.textContent, "Diff <2>");
  buttons[0].focus();
  chatSnapshot.set({ ...chatSnapshot.get(), transcript: [] });
  assert.equal(document.activeElement, buttons[0]);
  assert.equal(footer.hidden, false);
  assert.equal(input.disabled, true);
  assert.equal(mount.querySelector(".chat-scope .chat-sheet-name")!.textContent, "Diff <2>");
  await runChatButtonForTest({ app, mount, session }, "#chat-accept");
  await runChatButtonForTest({ app, mount, session }, "#chat-reject");
  chatSnapshot.set({ ...chatSnapshot.get(), transcript: entries, canRestore: true });
  await runChatButtonForTest({ app, mount, session }, ".chat-message-restore");
  assert.deepEqual(actions, ["accept", "reject"]);
  await runChatButtonForTest({ app, mount, session }, ".revision-confirm");
  assert.deepEqual(actions, ["accept", "reject", "restore 7"]);

  chatSnapshot.set({
    ...chatSnapshot.get(),
    transcript: [...entries, { kind: "working", source: "system", text: "Processing...", workflowId: 2 }],
    canRestore: false, canSubmit: false, canReview: false, reviewSheetName: "Diff <2>",
  });
  assert.equal(footer.hidden, true);
  assert.equal(form.hidden, false);
  assert.equal(input.disabled, true);
  assert.equal(mount.querySelector<HTMLSelectElement>("#chat-model")!.disabled, false);
  assert.equal(mount.querySelector(".chat-scope .chat-sheet-name")!.textContent, "Diff <2>");
  mount
    .querySelectorAll<HTMLButtonElement>(".chat-message-restore")
    .forEach((button) => {
      assert.equal(button.disabled, true);
      button.click();
    });
  mount.querySelector<HTMLButtonElement>("#chat-clear")!.click();
  assert.deepEqual(actions, ["accept", "reject", "restore 7", "clear"]);

  for (const state of [
    "pending_edit",
    "awaiting_clarification",
    "errored",
    "answered",
  ] as const) {
    const pending = state === "pending_edit";
    chatSnapshot.set({
      ...chatSnapshot.get(), workflowState: state, transcript: [],
      canSubmit: !pending, canReview: pending, reviewSheetName: "Diff <3>",
    });
    assert.equal(footer.hidden, !pending);
    assert.equal(form.hidden, pending);
    assert.equal(input.disabled, pending);
    assert.equal(mount.querySelector<HTMLButtonElement>("#chat-send")!.disabled, pending);
    assert.equal(
      mount.querySelector<HTMLButtonElement>("#chat-infer")!.disabled,
      pending || state === "awaiting_clarification"
    );
    assert.equal(
      mount.querySelector(".provider-link-details")!.classList.contains("review-pending"),
      true
    );
    buttons.forEach((button, index) => {
      assert.equal(footer.querySelectorAll("button")[index], button);
    });
    if (pending) {
      mount.querySelector<HTMLButtonElement>("#chat-send")!.click();
      input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
      form.requestSubmit();
      assert.deepEqual(actions, ["accept", "reject", "restore 7", "clear"]);
      assert.equal(mount.querySelector(".chat-sheet-name")!.textContent, "Diff <3>");
    }
  }
  assert.equal(footer.hidden, true);
  assert.equal(footer.querySelectorAll("button").length, 2);
  assert.equal(form.hidden, false);
  assert.equal(input.disabled, false);
  assert.equal(input.value, "Keep this\nunsent draft");
  assert.equal(mount.querySelector("form"), form);
  chatSnapshot.set({ ...chatSnapshot.get(), reviewSheetName: undefined });
  assert.equal(mount.querySelector(".chat-scope")!.textContent, "");
});

test("Inference Cards Render Structured Fields And Confidence Without Interpreting HTML", () => {
  const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const snapshot = chatWindow.app.contentState.chatSnapshot.get();
  const plan: FormulaInferencePlan = {
    shouldInferFormulas: true,
    confidence: "high",
    summary: "Repeated <img src=x onerror=alert(1)> calculations",
    regions: [
      {
        targetRange: "B2:B3",
        structure: "Monthly <b>outputs</b>",
        relationship: "Multiply inputs <script>alert(1)</script>",
        sourceRanges: ["A2:A3", "C2:C3"],
        evidenceCells: ["B2", "B3"],
      },
    ],
  };
  for (const confidence of ["low", "medium", "high"] as const) {
    chatWindow.app.contentState.chatSnapshot.set(
      { ...snapshot, transcript: [{ kind: "formula_inference", workflowId: 1, plan: { ...plan, confidence } }] }
    );
    const message = chatWindow.mount.querySelector(".chat-formula-inference")!;
    assert.equal(
      message.querySelectorAll(".chat-confidence-bar.filled").length,
      { low: 1, medium: 2, high: 3 }[confidence]
    );
    assert.equal(message.querySelector(".chat-confidence-value")!.textContent, confidence);
    assert.ok(message.textContent.includes(plan.summary));
    assert.doesNotMatch(message.textContent, /Formula inference:/);
    const card = message.querySelector(".chat-inference-card")!;
    for (const text of [
      plan.regions[0].targetRange,
      plan.regions[0].structure,
      plan.regions[0].relationship,
      ...plan.regions[0].sourceRanges,
      ...plan.regions[0].evidenceCells,
    ]) {
      assert.ok(card.textContent.includes(text));
    }
    assert.equal(card.closest(".chat-message-text"), null);
    assert.equal(message.querySelector("img, script, b"), null);
  }
  chatWindow.app.contentState.chatSnapshot.set(
    { ...snapshot, transcript: [
      {
        kind: "formula_inference",
        workflowId: 1,
        plan: { ...plan, shouldInferFormulas: false, regions: [] },
      },
      {
        kind: "message",
        source: "system",
        workflowId: 1,
        text: "Accepted changes. **Confidence:** high\n\n<script>alert(1)</script>",
      },
      { kind: "message", source: "human", workflowId: 1, text: "<b>My draft</b>\nSecond line" },
    ] }
  );
  assert.equal(chatWindow.mount.querySelectorAll(".chat-inference-card").length, 0);
  assert.ok(chatWindow.mount.querySelector(".chat-formula-inference")!.textContent.includes(plan.summary));
  assert.equal(chatWindow.mount.querySelector(".chat-edit-decision, script"), null);
  assert.equal(chatWindow.mount.querySelector(".human .chat-message-source"), null);
  assert.equal(
    chatWindow.mount.querySelector(".human .chat-message-text")!.textContent,
    "<b>My draft</b>\nSecond line"
  );
});

test("Review Decisions Keep Worksheet Effects And The Existing Restore Boundary", async () => {
  for (const decision of ["accept", "reject"] as const) {
    const workbook = createWorkbook();
    const chatWindow = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
    const mocks = installMocks((request) => {
      if ((request.text as { format: { type: string } }).format.type === "text") {
        return createOutputTextResponse("Updated analysis.");
      } else {
        return getOpenRouterResponseBody(request);
      }
    });
    try {
      await submitChatMessageForTest(chatWindow, "Lowercase the headers.");
      const footer = chatWindow.mount.querySelector<HTMLElement>(".chat-review-footer")!;
      const buttons = Array.from(footer.querySelectorAll("button"));
      footer.querySelectorAll<HTMLButtonElement>("button")[decision === "accept" ? 0 : 1].click();
      assert.equal(
        chatWindow.mount.querySelector<HTMLTextAreaElement>("textarea")!.disabled,
        true
      );
      await waitForBackgroundWork();
      assert.equal(footer.hidden, true);
      assert.equal(workbook.getActiveSheetName(), "Sheet1");
      assert.throws(() => workbook.getSheet("Diff 1"));
      assert.equal(chatWindow.mount.querySelectorAll(".chat-edit-decision").length, 1);
      assert.equal(
        chatWindow.mount.querySelector(".chat-edit-decision .chat-sheet-name")!.textContent,
        "Sheet1"
      );
      const chatState = getChatStateForTest(chatWindow);
      assert.ok(
        chatState.llmConversationMessages.some(
          (message) =>
            "text" in message &&
            message.text === (decision === "accept" ? "Accepted changes." : "Rejected changes.")
        )
      );
      assert.ok(chatState.llmConversationMessages.every((message) => !("presentation" in message)));
      if (decision === "accept") {
        assert.deepEqual(workbook.getSheet("Sheet1").formulas[0], ["product", "units"]);
        assert.equal(mocks.requests.length, 2);
        const restoreIndex = chatState.transcript.findIndex((entry) => entry.kind === "restore");
        assert.equal(restoreIndex, 1);
        assert.ok(
          chatWindow.mount
            .querySelector(".chat-restore-divider")!
            .nextElementSibling!.classList.contains("human")
        );
        await submitChatMessageForTest(chatWindow, "Another edit.");
        assert.equal(footer.hidden, false);
        chatWindow.mount.querySelector<HTMLButtonElement>(".chat-message-restore")!.click();
        chatWindow.mount.querySelector<HTMLButtonElement>(".revision-confirm")!.click();
        await waitForBackgroundWork();
        assert.equal(footer.hidden, true);
        assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
        assert.equal(chatWindow.mount.querySelector(".chat-edit-decision"), null);
        assert.equal(getChatStateForTest(chatWindow).transcript.length, 1);
        assert.equal(chatWindow.mount.querySelector(".chat-scope")!.textContent, "");
        buttons.forEach((button, index) => {
          assert.equal(footer.querySelectorAll("button")[index], button);
        });
      } else if (decision === "reject") {
        assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);
        assert.equal(mocks.requests.length, 1);
        assert.equal(chatWindow.mount.querySelector(".chat-message-restore"), null);
      }
    } finally {
      await waitForBackgroundWork();
      mocks.restore();
    }
  }
});

test("Infer streams selection progress, opens review and preserves the chat draft", async (context) => {
  const workbook = createWorkbook();
  workbook.selectedAreas = [{ rowIndex: 1, columnIndex: 1, rowCount: 1, columnCount: 1 }];
  const chat = createChatWindowForTest(workbook.excelApi, openrouterKeyStore);
  let proposeEdit = true;
  const mocks = installMocks((request) => {
    const input = JSON.parse(request.input.at(-1)!.content);
    if (input.formulaInferenceRegion) {
      return createOutputTextResponse({
        functionSource: 'function generateFormulaEdits() { return [{ address: "B2", newFormula: "=12*100" }]; }',
      });
    } else if (proposeEdit) {
      return createOutputTextResponse({
        shouldInferFormulas: true,
        confidence: "high",
        summary: "Units per year",
        regions: [{
          targetRange: "B2",
          sourceRanges: [],
          evidenceCells: ["B2"],
          structure: "Annual total",
          relationship: "Monthly units times twelve",
        }],
      });
    } else {
      return createNoEditResponse();
    }
  });
  context.after(mocks.restore);

  const infer = chat.mount.querySelector<HTMLButtonElement>("#chat-infer")!;
  const send = chat.mount.querySelector<HTMLButtonElement>("#chat-send")!;
  const input = chat.mount.querySelector("textarea")!;
  assert.equal(infer.disabled, false);
  assert.equal(send.disabled, true);
  input.value = "Keep my draft";
  input.dispatchEvent(new window.Event("input"));

  const messages = chat.mount.querySelector("#chat-messages")!;
  let sawRegionProgress = false;
  const unsubscribe = chat.app.contentState.chatSnapshot.subscribe(() => {
    if (messages.querySelector(".chat-working")) {
      const status = messages.lastElementChild!.querySelector('.chat-working.inference[role="status"]');
      assert.ok(status?.querySelector('.fx-glyph[aria-hidden="true"]'));
      assert.match(status.textContent, /Inferring formulas in the selected cells/);
      assert.equal(infer.disabled, true);
      assert.equal(input.disabled, true);
      assert.equal(send.disabled, true);
      assert.equal(send.hidden, false);
      assert.equal(chat.mount.querySelector<HTMLButtonElement>("#chat-stop")!.hidden, true);
      if (messages.textContent.includes("Generated 1 formula edits.")) sawRegionProgress = true;
    }
  });
  await runChatButtonForTest(chat, "#chat-infer");
  unsubscribe();
  assert.equal(sawRegionProgress, true);
  assert.equal(messages.querySelector(".human, .chat-working"), null);
  assert.ok(messages.querySelector(".chat-inference-card"));
  assert.equal(chat.mount.querySelector<HTMLElement>(".chat-review-footer")!.hidden, false);
  assert.equal(
    chat.mount.querySelector(".chat-scope .chat-sheet-name")!.textContent,
    workbook.getActiveSheetName()
  );
  await runChatButtonForTest(chat, "#chat-reject");
  proposeEdit = false;
  await runChatButtonForTest(chat, "#chat-infer");
  assert.match(messages.textContent, /No formulas were inferred/);
  assert.equal(input.value, "Keep my draft");
  assert.equal(infer.disabled, false);
  assert.equal(send.disabled, false);
});

test("Selection inference previews, rejects, accepts and restores through ChatSession", async (context) => {
  const workbook = createExcelTestWorkbook({
    activeSheetName: "Forecast",
    sheets: {
      Forecast: {
        rowIndex: 4,
        columnIndex: 1,
        formulas: [
          [10, 5, 20],
          [12, 6, 24],
        ],
      },
      Other: { formulas: [["untouched"]] },
    },
  });
  const areas = [
    { rowIndex: 4, columnIndex: 1, rowCount: 2, columnCount: 1 },
    { rowIndex: 4, columnIndex: 3, rowCount: 2, columnCount: 1 },
  ];
  const selectedRanges = ["B5:B6", "D5:D6"];
  const regions = selectedRanges.map((targetRange) => ({
    targetRange,
    structure: "calculated column",
    sourceRanges: ["C5:C6"],
    relationship: "multiple of the input",
    evidenceCells: [],
  }));
  let analysisRequests = 0;
  const mocks = installMocks((request) => {
    const input = JSON.parse(request.input.at(-1)!.content);
    if (input.updatedSheet) {
      assert.equal(input.userRequest, "Infer formulas in the selected cells");
      assert.equal(input.updatedSheet.name, "Forecast");
      analysisRequests++;
      return createOutputTextResponse("The hardcoded totals now use formulas.");
    }
    assert.deepEqual(input.selectedRanges, selectedRanges);
    if (input.formulaInferenceRegion) {
      assert.match(input.sheetContext.valuesMarkdown, /[|] B [|] C [|] D [|]/);
      const first = input.formulaInferenceRegion.targetRange === "B5:B6";
      const edit = { address: first ? "B5" : "D5", newFormula: first ? "=C5*2" : "=C5*4" };
      return createOutputTextResponse({
        functionSource: `function generateFormulaEdits() { return ${JSON.stringify([edit])}; }`,
      });
    }
    assert.match(input.sheetContext.sheetMarkdown, /[|] B [|] C [|] D [|]/);
    return createOutputTextResponse({
      shouldInferFormulas: true,
      confidence: "high",
      summary: "Two outputs",
      regions,
    });
  });
  context.after(mocks.restore);
  const session = new ChatSession(
    new ProviderManager(openrouterKeyStore, new OpenAIKeyStore()),
    workbook.excelApi
  );

  for (const decision of ["reject", "accept"] as const) {
    workbook.worksheets.getItem("Other").activate();
    const action = session.inferFormulasInSelection();
    assert.throws(() => session.inferFormulasInSelection(), /already running/);

    const requestsBeforeSelection = mocks.requests.length;
    const updates: ChatSessionSnapshot[] = [];
    for await (const update of action) {
      if (updates.length === 0) {
        assert.equal(update.type, "snapshot");
        assert.equal(update.actionRunning, true);
        workbook.worksheets.getItem("Forecast").activate();
        workbook.selectedAreas = areas;
      } else if (updates.length === 1) {
        assert.equal(update.type, "formula_inference_selection");
        assert.equal(update.sheetName, "Forecast");
        assert.deepEqual(update.selectedRanges, selectedRanges);
        assert.equal(update.actionRunning, true);
        assert.equal(mocks.requests.length, requestsBeforeSelection);
        workbook.selectedAreas = [{ rowIndex: 0, columnIndex: 0, rowCount: 1, columnCount: 1 }];
        workbook.worksheets.getItem("Other").activate();
      }
      updates.push(update.snapshot);
    }
    const review = updates.at(-1)!;
    assert.equal(review.workflowState, "pending_edit");
    assert.equal(
      review.transcript.filter((entry) => entry.kind === "formula_inference").length,
      decision === "reject" ? 1 : 2
    );
    assert.deepEqual(workbook.getSheet(review.reviewSheetName!).formulas[0], ["=C5*2", 5, "=C5*4"]);
    assert.deepEqual(workbook.getSheet("Forecast").formulas[0], [10, 5, 20]);
    assert.throws(() => session.inferFormulasInSelection(), /pending_edit/);
    assert.equal(session.getSessionSnapshot().canReview, true);

    workbook.worksheets.getItem("Other").activate();
    if (decision === "reject") {
      await collectSessionUpdates(session.rejectPendingDiff());
      assert.equal(session.getSessionSnapshot().restorePoints.length, 0);
      assert.equal(analysisRequests, 0);
      assert.deepEqual(workbook.getSheet("Forecast").formulas[0], [10, 5, 20]);
    } else if (decision === "accept") {
      workbook.worksheets.getItem("Forecast").getCell(4, 2).formulas = [[8]];
      workbook.worksheets.getItem(review.reviewSheetName!).getCell(4, 1).formulas = [["=C5*3"]];
      await collectSessionUpdates(session.acceptPendingDiff());
      assert.deepEqual(workbook.getSheet("Forecast").formulas[0], ["=C5*3", 5, "=C5*4"]);
      assert.deepEqual(workbook.getSheet("Other").formulas, [["untouched"]]);
      assert.equal(analysisRequests, 1);
    }
    assert.equal(workbook.hasSheet(review.reviewSheetName!), false);
    assert.equal(session.getSessionSnapshot().workflowState, "answered");
  }
  const [checkpoint] = session.getSessionSnapshot().restorePoints;
  await collectSessionUpdates(session.restoreToPoint(checkpoint.id));
  assert.deepEqual(workbook.getSheet("Forecast").formulas[0], [10, 5, 20]);
});

test("Selection inference rejects out-of-scope regions and edits and can run again", async (context) => {
  const workbook = createWorkbook();
  workbook.selectedAreas = [
    { rowIndex: 0, columnIndex: 0, rowCount: 2, columnCount: 1 },
    { rowIndex: 0, columnIndex: 2, rowCount: 2, columnCount: 1 },
  ];
  let targetRange = "A1:C2";
  let attempts = 0;
  const mocks = installMocks((request) => {
    const input = JSON.parse(request.input.at(-1)!.content);
    if (input.formulaInferenceRegion) {
      attempts++;
      return createOutputTextResponse({
        functionSource:
          'function generateFormulaEdits() { return [{ address: "B2", newFormula: "=1" }]; }',
      });
    }
    if (targetRange === "") return createNoEditResponse();
    return createOutputTextResponse({
      shouldInferFormulas: true,
      confidence: "high",
      summary: "Candidate",
      regions: [
        { targetRange, sourceRanges: [], evidenceCells: [], structure: "", relationship: "" },
      ],
    });
  });
  context.after(mocks.restore);
  const session = new ChatSession(
    new ProviderManager(openrouterKeyStore, new OpenAIKeyStore()),
    workbook.excelApi
  );
  await collectSessionUpdates(session.inferFormulasInSelection());
  assert.equal(session.getSessionSnapshot().workflowState, "errored");
  assert.equal(
    session.getSessionSnapshot().transcript.some((entry) => entry.kind === "formula_inference"),
    false
  );
  assert.equal(attempts, 0);

  targetRange = "A1:A2";
  await collectSessionUpdates(session.inferFormulasInSelection());
  assert.equal(session.getSessionSnapshot().workflowState, "errored");
  assert.equal(attempts, 2);
  assert.equal(workbook.hasSheet("Diff 1"), false);

  targetRange = "";
  await collectSessionUpdates(session.inferFormulasInSelection());
  assert.equal(session.getSessionSnapshot().workflowState, "answered");
  assert.equal(session.getSessionSnapshot().pendingEdit, undefined);
  assert.equal(session.getSessionSnapshot().restorePoints.length, 0);
  assert.equal(workbook.hasSheet("Diff 1"), false);
});

test(
  "Accepted Review Keeps Controls Disabled Until Analysis Completes",
  { timeout: 5000 },
  async (context) => {
    const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
    const mocks = installMocks();
    let finishAnalysis!: () => void;
    const analysis = new Promise<string>((resolve) => {
      finishAnalysis = () => resolve("Updated analysis.");
    });
    let signalAnalysisStarted!: () => void;
    const analysisStarted = new Promise<void>((resolve) => {
      signalAnalysisStarted = resolve;
    });
    context.mock.method(LLMManager.prototype, "runUpdateAnalysisPrompt", () => {
      signalAnalysisStarted();
      return analysis;
    });
    let acceptance: Promise<void> | undefined;
    try {
      await submitChatMessageForTest(chatWindow, "Lowercase the headers.");
      const mount = chatWindow.mount;
      const footer = mount.querySelector<HTMLElement>(".chat-review-footer")!;
      const buttons = Array.from(footer.querySelectorAll<HTMLButtonElement>("button"));
      acceptance = runChatButtonForTest(chatWindow, "#chat-accept");
      await waitForBusySnapshot(chatWindow.app);
      assert.equal(footer.hidden, true);
      await analysisStarted;

      // Acceptance has appended a confirmation, a Restore divider, and working text.
      // Although the workflow state is answered, analysis still owns the action.
      assert.equal(getChatStateForTest(chatWindow).workflowState, "answered");
      assert.ok(mount.querySelector(".chat-edit-decision.accepted"));
      assert.equal(mount.querySelector(".chat-scope")!.textContent, "");
      assert.ok(mount.querySelector(".chat-working"));
      assert.equal(footer.hidden, true);
      assert.equal(mount.querySelector<HTMLFormElement>("#chat-form")!.hidden, false);
      const input = mount.querySelector("textarea")!;
      input.value = "Keep this draft";
      assert.equal(input.disabled, true);
      const requestCount = mocks.requests.length;
      const transcript = structuredClone(getChatStateForTest(chatWindow).transcript);
      const stop = mount.querySelector<HTMLButtonElement>("#chat-stop")!;
      assert.equal(stop.hidden, false);
      stop.click();
      assert.match(stop.textContent!, /Stopping…/);
      assert.equal(stop.disabled, true);
      mount
        .querySelectorAll<HTMLButtonElement>(".chat-message-restore, #chat-send")
        .forEach((button) => {
          assert.equal(button.disabled, true);
          button.click();
        });
      input.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
      mount.querySelector("form")!.requestSubmit();
      assert.equal(mocks.requests.length, requestCount);
      assert.deepEqual(getChatStateForTest(chatWindow).transcript, transcript);
      assert.equal(input.value, "Keep this draft");

      finishAnalysis();
      await acceptance;
      assert.equal(stop.hidden, true);
      assert.equal(mount.querySelector("#chat-stop-notice")!.textContent, "");
      assert.equal(input.disabled, false);
      assert.equal(mount.querySelector<HTMLButtonElement>("#chat-send")!.disabled, false);
      assert.equal(mount.querySelector<HTMLButtonElement>(".chat-message-restore")!.disabled, false);
      buttons.forEach((button, index) => {
        assert.equal(footer.querySelectorAll("button")[index], button);
      });
      assert.equal(footer.hidden, true);
    } finally {
      finishAnalysis();
      await acceptance;
      mocks.restore();
    }
  }
);

test("Review Warning Remains Until Worksheet Rejection Completes", async (context) => {
  const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const mocks = installMocks();
  let finishDeletion!: () => void;
  const deletion = new Promise<void>((resolve) => {
    finishDeletion = resolve;
  });
  const deleteDiffSheet = ExcelManager.prototype.deleteDiffSheet;
  context.mock.method(ExcelManager.prototype, "deleteDiffSheet", async function (
    this: ExcelManager,
    sourceSheetName: string,
    diffSheetName: string
  ) {
    await deletion;
    await deleteDiffSheet.call(this, sourceSheetName, diffSheetName);
  });
  let rejection: Promise<void> | undefined;
  try {
    await submitChatMessageForTest(chatWindow, "Lowercase the headers.");
    const mount = chatWindow.mount;
    const diffName = getChatStateForTest(chatWindow).pendingEdit!.diffSheetName;
    rejection = runChatButtonForTest(chatWindow, "#chat-reject");
    await waitForBackgroundWork();
    assert.equal(getChatStateForTest(chatWindow).workflowState, "pending_edit");
    assert.equal(mount.querySelector<HTMLElement>(".chat-review-footer")!.hidden, true);
    assert.equal(mount.querySelector(".chat-scope .chat-sheet-name")!.textContent, diffName);
    assert.equal(mount.querySelector(".provider-link-details")!.classList.contains("review-pending"), true);
    finishDeletion();
    await rejection;
    assert.equal(getChatStateForTest(chatWindow).workflowState, "answered");
    assert.equal(mount.querySelector(".chat-scope")!.textContent, "");
    assert.equal(mount.querySelector(".provider-link-details")!.classList.contains("review-pending"), false);
  } finally {
    finishDeletion();
    await rejection;
    mocks.restore();
  }
});

test("Failed Review Removes Footer Even When Pending Edit Data Remains", async (context) => {
  const chatWindow = createChatWindowForTest(createWorkbook().excelApi, openrouterKeyStore);
  const mocks = installMocks();
  context.mock.method(ExcelManager.prototype, "deleteDiffSheet", async () => {
    throw new Error("Worksheet unavailable");
  });
  try {
    await submitChatMessageForTest(chatWindow, "Lowercase the headers.");
    await runChatButtonForTest(chatWindow, "#chat-reject");
    assert.equal(getChatStateForTest(chatWindow).workflowState, "errored");
    assert.ok(getChatStateForTest(chatWindow).pendingEdit);
    assert.equal(
      chatWindow.mount.querySelector<HTMLElement>(".chat-review-footer")!.hidden,
      true
    );
    assert.equal(chatWindow.mount.querySelector<HTMLFormElement>("#chat-form")!.hidden, false);
    assert.equal(
      chatWindow.mount.querySelector(".chat-scope")!.textContent,
      ""
    );
    assert.equal(chatWindow.mount.querySelector(".chat-edit-decision"), null);
    assert.equal(chatWindow.mount.querySelector("textarea")!.disabled, false);
  } finally {
    await waitForBackgroundWork();
    mocks.restore();
  }
});

test("Restore Manager Copies Inputs When Creating Restore Point Snapshots", () => {
  const restoreManager = new RestoreManager();
  const chatState = createRestoreManagerChatState();
  const sheet = createRestoreManagerSheet("Sheet1");

  restoreManager.createPotentialRestorePoint(1, chatState, sheet);
  chatState.transcript.push({
    kind: "message",
    source: "system",
    text: "Later message",
    workflowId: 1,
  });
  chatState.llmConversationMessages = [
    ...chatState.llmConversationMessages,
    { role: "assistant", text: "Later response", workflowId: 1 },
  ];
  chatState.nextWorkflowId++;
  sheet.formulas[0][0] = "Changed";

  const promotedRestorePoint = restoreManager.promotePotentialRestorePoint(1);
  assert.equal(promotedRestorePoint.chatState.transcript.length, 1);
  assert.deepEqual(promotedRestorePoint.chatState.llmConversationMessages, [
    { role: "user", text: "Initial request", workflowId: 1 },
  ]);
  assert.equal(promotedRestorePoint.chatState.nextWorkflowId, 1);
  assert.deepEqual(promotedRestorePoint.sheet.formulas, [["Original"]]);

  const storedRestorePoint = restoreManager.getRestorePoint(promotedRestorePoint.id);
  assert.strictEqual(storedRestorePoint, promotedRestorePoint);
});

test("Excel Manager Creates Numbered Sheets And Resets Their Counters", async () => {
  const workbook = createWorkbook();
  const controller = new ExcelManager(workbook.excelApi);
  const originalSheet = await controller.readActiveSheet();

  assert.deepEqual(await controller.readSheet("Sheet1"), originalSheet);

  const firstDiff = await controller.createNextDiffSheet(originalSheet, [
    { address: "C3", newFormula: "=1" },
  ]);
  const secondDiff = await controller.createNextDiffSheet(originalSheet, []);
  const firstScenario = await controller.createNextScenarioSheet(originalSheet, []);
  const secondScenario = await controller.createNextScenarioSheet(originalSheet, []);

  assert.equal(firstDiff.sheetName, "Diff 1");
  assert.equal(secondDiff.sheetName, "Diff 2");
  assert.equal(firstScenario, "Scenario 1");
  assert.equal(secondScenario, "Scenario 2");
  assert.deepEqual(firstDiff.updatedSheet.formulas, [
    ["PRODUCT", "UNITS", null],
    ["Aldoxin", 1200, null],
    [null, null, "=1"],
  ]);
  assert.deepEqual(firstDiff.updatedSheet.values, [
    ["PRODUCT", "UNITS", null],
    ["Aldoxin", 1200, null],
    [null, null, null],
  ]);

  await controller.deleteDiffSheet("Sheet1", "Diff 1");
  await controller.deleteDiffSheet("Sheet1", "Diff 2");
  await controller.deleteDiffSheet("Sheet1", "Scenario 1");
  await controller.deleteDiffSheet("Sheet1", "Scenario 2");
  controller.resetSheetNumbers();

  assert.equal((await controller.createNextDiffSheet(originalSheet, [])).sheetName, "Diff 1");
  assert.equal(await controller.createNextScenarioSheet(originalSheet, []), "Scenario 1");
});

test("Excel Manager Writes, Applies, And Deletes Sheet Changes", async () => {
  const workbook = createWorkbook();
  const controller = new ExcelManager(workbook.excelApi);
  const originalSheet = await controller.readActiveSheet();

  await controller.applyCellEditsToSheet(originalSheet, [
    { address: "B2", newFormula: 2400 },
  ]);
  assert.equal(workbook.getSheet("Sheet1").formulas[1][1], 2400);
  assert.equal(workbook.getCellFormat("Sheet1", "B2").fillColor, "#00B050");

  await controller.writeSheetFormulas(originalSheet);
  assert.deepEqual(workbook.getSheet("Sheet1").formulas, sheetFormulas);

  const diff = await controller.createNextDiffSheet(originalSheet, []);
  await controller.deleteDiffSheet("Sheet1", diff.sheetName);
  assert.equal(workbook.hasSheet(diff.sheetName), false);
  assert.equal(workbook.getActiveSheetName(), "Sheet1");
});

test("Excel Manager Retargets Escaped Sheet References", () => {
  const controller = new ExcelManager();
  const retargetedSheet = controller.retargetFormulaSheetReferences(
    {
      ...createRestoreManagerSheet("O'Brien"),
      formulas: [["='O''Brien'!A1", "Label"]],
      values: [[1, "Label"]],
      columnCount: 2,
    },
    "D'Angelo"
  );

  assert.equal(retargetedSheet.name, "D'Angelo");
  assert.deepEqual(retargetedSheet.formulas, [["='D''Angelo'!A1", "Label"]]);
});

test("Restore Manager Finalizes And Clears Restore History Without Resetting IDs", () => {
  const restoreManager = new RestoreManager();
  const chatState = createRestoreManagerChatState();

  restoreManager.createPotentialRestorePoint(1, chatState, createRestoreManagerSheet("Sheet1"));
  const firstRestorePoint = restoreManager.promotePotentialRestorePoint(1);
  restoreManager.createPotentialRestorePoint(2, chatState, createRestoreManagerSheet("Sheet2"));
  const secondRestorePoint = restoreManager.promotePotentialRestorePoint(2);

  restoreManager.finalizeRestore(firstRestorePoint.id);
  assert.equal(restoreManager.getRestorePoint(firstRestorePoint.id), undefined);
  assert.equal(restoreManager.getRestorePoint(secondRestorePoint.id), undefined);

  restoreManager.createPotentialRestorePoint(3, chatState, createRestoreManagerSheet("Sheet3"));
  const thirdRestorePoint = restoreManager.promotePotentialRestorePoint(3);
  restoreManager.clearAllRestorePoints();
  assert.equal(restoreManager.getRestorePoint(thirdRestorePoint.id), undefined);

  restoreManager.createPotentialRestorePoint(4, chatState, createRestoreManagerSheet("Sheet4"));
  const fourthRestorePoint = restoreManager.promotePotentialRestorePoint(4);
  assert.equal(fourthRestorePoint.id, thirdRestorePoint.id + 1);
});

test("Sheet Markdown Preserves Values Formulas And Escaping", () => {
  const sheet: SheetSnapshot = {
    name: "Sheet1",
    formulas: [["Label|Name", "=A2*2"], ["Line\nBreak", 2]],
    values: [["Label|Name", 4], ["{Value}", 2]],
    rowIndex: 2,
    columnIndex: 1,
    rowCount: 2,
    columnCount: 2,
  };

  assert.equal(
    formatSheetDataAsMarkdown(sheet, sheet.values),
    [
      "| | B | C |",
      "| --- | --- | --- |",
      "| **3** | Label\\|Name | 4 |",
      "| **4** | \\u007BValue\\u007D | 2 |",
    ].join("\n")
  );
  assert.equal(
    formatSheetAsMarkdown(sheet),
    [
      "| | B | C |",
      "| --- | --- | --- |",
      "| **3** | Label\\|Name | =A2*2 [value: 4] |",
      "| **4** | \\u007BValue\\u007D | 2 |",
    ].join("\n")
  );
});

test("LLM Manager Preserves Main Query Streaming And Replacement History", async () => {
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const manager = new LLMManager(providerManager);
  const mocks = installMocks(() =>
    createOutputTextResponse({
      shouldEditSheet: true,
      createNewSheet: false,
      answer: null,
      editExplanation: "Updated the requested cells.",
      cellEdits: [{ address: "B2", newFormula: 2400 }],
      comparisonRanges: [],
    })
  );
  const history: LlmConversationHistory = [
    {
      role: "user",
      text: "Earlier request",
      workflowId: 1,
      sheetContext: {
        range: { rowIndex: 0, columnIndex: 0, rowCount: 1, columnCount: 1 },
        sheetMarkdown: "Earlier context",
      },
    },
  ];

  try {
    const events = [];
    for await (const event of manager.runMainQueryPrompt(
      "Update the units.",
      2,
      createRestoreManagerSheet("Sheet1"),
      history
    )) {
      events.push(event);
    }

    assert.deepEqual(
      events.map((event) => event.type),
      ["partial_response", "creating_proposed_change", "complete"]
    );
    const completion = events.at(-1)!;
    assert.equal(completion.type, "complete");
    if (completion.type === "complete") {
      assert.deepEqual(completion.updatedLlmConversationMessages[0], {
        role: "user",
        text: "Earlier request",
        workflowId: 1,
      });
      assert.equal(completion.updatedLlmConversationMessages.length, 3);
      assert.deepEqual(completion.updatedLlmConversationMessages.at(-1), {
        role: "assistant",
        text: "Updated the requested cells.",
        workflowId: 2,
      });
    }
  } finally {
    mocks.restore();
  }
});

test("LLM Manager Continues A Pending Clarification", async () => {
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const manager = new LLMManager(providerManager);
  const history: LlmConversationHistory = [
    { role: "user", text: "Update the forecast.", workflowId: 3 },
    {
      toolCall: {
        type: "function_call",
        id: "tool-1",
        call_id: "call-1",
        name: "ask_clarifying_question",
        arguments: JSON.stringify({ question: "Which period?" }),
      },
      workflowId: 3,
    },
  ];
  const mocks = installMocks(() =>
    createOutputTextResponse({
      shouldEditSheet: false,
      createNewSheet: false,
      answer: "The clarification was applied.",
      editExplanation: null,
      cellEdits: [],
      comparisonRanges: [],
    })
  );

  try {
    assert.strictEqual(manager.getPendingClarificationToolCall(history), history[1]);
    const events = [];
    for await (const event of manager.runClarificationResponsePrompt("FY2028", 3, history)) {
      events.push(event);
    }

    const functionCallOutput = mocks.requests[0].input.find(
      (item) => "type" in item && item.type === "function_call_output"
    );
    assert.deepEqual(functionCallOutput, {
      type: "function_call_output",
      call_id: "call-1",
      output: "FY2028",
    });
    const completion = events.at(-1)!;
    assert.equal(completion.type, "complete");
    if (completion.type === "complete") {
      assert.deepEqual(completion.updatedLlmConversationMessages.at(-2), {
        type: "function_call_output",
        callId: "call-1",
        output: "FY2028",
        workflowId: 3,
      });
      assert.deepEqual(completion.updatedLlmConversationMessages.at(-1), {
        role: "assistant",
        text: "The clarification was applied.",
        workflowId: 3,
      });
    }
  } finally {
    mocks.restore();
  }
});

test("LLM Manager Preserves Preprocess Scenario And Update Analysis Operations", async () => {
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const manager = new LLMManager(providerManager);
  const mocks = installMocks((requestBody) => {
    const format = requestBody.text as { format: { type: string; name?: string } };
    if (format.format.name === "formula_inference_plan") {
      return createNoEditResponse();
    } else if (format.format.name === "scenario_comparison_response") {
      return createOutputTextResponse({
        cellEdits: [{ address: "A4", newFormula: "Comparison" }],
        analysis: "Scenario analysis.",
      });
    } else {
      return createOutputTextResponse("Accepted update analysis.");
    }
  });
  const originalSheet = createRestoreManagerSheet("Baseline");
  const scenarioSheet = createRestoreManagerSheet("Scenario 1");

  try {
    const preprocessEvents = [];
    for await (const event of manager.runFormulaInference(originalSheet, ["A1"])) {
      preprocessEvents.push(event);
    }
    assert.deepEqual(preprocessEvents, [{ type: "complete", cellEdits: [] }]);

    const comparison = await manager.runScenarioComparisonPrompt(
      "Compare the scenario.",
      originalSheet,
      scenarioSheet,
      [{ purpose: "Compare outputs", address: "A1:A1" }],
      []
    );
    assert.deepEqual(comparison, {
      cellEdits: [{ address: "A4", newFormula: "Comparison" }],
      analysis: "Scenario analysis.",
    });
    await assert.rejects(
      manager.runScenarioComparisonPrompt(
        "Compare the scenario.",
        originalSheet,
        scenarioSheet,
        [],
        []
      ),
      /at least one comparison range/
    );

    assert.equal(
      await manager.runUpdateAnalysisPrompt(
        "Update the forecast.",
        originalSheet,
        scenarioSheet,
        []
      ),
      "Accepted update analysis."
    );
  } finally {
    mocks.restore();
  }
});

test("Selected Model Configures Each Main Request Without Changing Preprocessing", async () => {
  const providerManager = new ProviderManager(openrouterKeyStore, new OpenAIKeyStore());
  providerManager.signIn("openrouter", "unit-test-key");
  const manager = new LLMManager(providerManager);
  const sheet = createRestoreManagerSheet("Sheet1");
  const mocks = installMocks((requestBody) => {
    const format = requestBody.text as { format: { name?: string } };
    if (format.format.name === "formula_inference_plan") {
      return createNoEditResponse();
    } else if (format.format.name === "scenario_comparison_response") {
      return createOutputTextResponse({ cellEdits: [], analysis: "Compared." });
    } else if (format.format.name === "spreadsheet_response") {
      return createOutputTextResponse({
        shouldEditSheet: false,
        createNewSheet: false,
        answer: "Answered.",
        editExplanation: null,
        cellEdits: [],
        comparisonRanges: [],
      });
    } else {
      return createOutputTextResponse("Analyzed.");
    }
  });

  try {
    providerManager.setModel("anthropic/claude-opus-5.5:nitro");
    for await (const _event of manager.runMainQueryPrompt("Explain.", 1, sheet, [])) {
      // Consume the streamed completion.
    }
    providerManager.setModel("anthropic/claude-sonnet-5.5:nitro");
    for await (const _event of manager.runClarificationResponsePrompt("FY2028", 1, [
      {
        toolCall: {
          type: "function_call",
          id: "tool-1",
          call_id: "call-1",
          name: "ask_clarifying_question",
          arguments: JSON.stringify({ question: "Which period?" }),
        },
        workflowId: 1,
      },
    ])) {
      // Consume the streamed completion.
    }
    providerManager.setModel("openai/gpt-6.2-astra:exacto");
    await manager.runScenarioComparisonPrompt(
      "Compare.",
      sheet,
      createRestoreManagerSheet("Scenario 1"),
      [{ purpose: "Output", address: "A1:A1" }],
      []
    );
    for await (const _event of manager.runFormulaInference(sheet, ["A1"])) {
      // Consume preprocessing without a proposed edit.
    }
    providerManager.setModel("openai/gpt-6.2-sol:exacto");
    await manager.runUpdateAnalysisPrompt("Analyze.", sheet, sheet, []);

    assert.deepEqual(
      mocks.requests.map(({ model, provider, reasoning }) => ({ model, provider, reasoning })),
      [
        {
          model: "anthropic/claude-opus-5.5:nitro",
          provider: undefined,
          reasoning: { effort: "medium" },
        },
        {
          model: "anthropic/claude-sonnet-5.5:nitro",
          provider: undefined,
          reasoning: { effort: "medium" },
        },
        {
          model: "openai/gpt-6.2-astra:exacto",
          provider: { order: ["openai"], allow_fallbacks: false },
          reasoning: { effort: "medium" },
        },
        {
          model: "openai/gpt-5.6-sol:exacto",
          provider: { order: ["openai"], allow_fallbacks: false },
          reasoning: { effort: "medium" },
        },
        {
          model: "openai/gpt-6.2-sol:exacto",
          provider: { order: ["openai"], allow_fallbacks: false },
          reasoning: { effort: "medium" },
        },
      ]
    );
  } finally {
    mocks.restore();
  }
});

test("OpenRouter Clients Share Key Changes Only Through Their Supplied Stores", async (t) => {
  const firstStore = new OpenrouterKeyStore();
  const secondStore = new OpenrouterKeyStore();
  firstStore.set("first-key");
  secondStore.set("second-key");
  const firstClient = new InferenceClient(new ProviderManager(firstStore, new OpenAIKeyStore()));
  const sharedClient = new InferenceClient(new ProviderManager(firstStore, new OpenAIKeyStore()));
  const secondClient = new InferenceClient(new ProviderManager(secondStore, new OpenAIKeyStore()));
  const authorizations: string[] = [];
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    authorizations.push(new Headers(init.headers).get("Authorization")!);
    return createOpenRouterResponse(
      createOutputTextResponse("Response"),
      JSON.parse(init.body).stream === true
    );
  });
  const request = createClientRequest();

  await firstClient.request(request);
  await secondClient.request(request);
  firstStore.set("replacement-key");
  await sharedClient.request(request);
  await collectEvents(firstClient.requestStreamEvents(request));
  await secondClient.request(request);
  assert.deepEqual(authorizations, [
    "Bearer first-key",
    "Bearer second-key",
    "Bearer replacement-key",
    "Bearer replacement-key",
    "Bearer second-key",
  ]);

  firstStore.clear();
  await assert.rejects(firstClient.request(request), /Sign in before sending a request/);
  await assert.rejects(
    collectEvents(sharedClient.requestStreamEvents(request)),
    /Sign in before sending a request/
  );
  assert.equal(authorizations.length, 5);
  assert.equal(secondStore.get(), "second-key");
});

test("OpenRouter Request Errors Preserve Key Invalidation Behavior", async (t) => {
  const affectedStore = new OpenrouterKeyStore();
  const otherStore = new OpenrouterKeyStore();
  otherStore.set("other-key");
  const client = new InferenceClient(new ProviderManager(affectedStore, new OpenAIKeyStore()));
  let status = 401;
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(JSON.stringify({ error: { message: "Provider error." } }), { status })
  );

  for (const streaming of [false, true]) {
    for (status of [401, 500]) {
      affectedStore.set("affected-key");
      await assert.rejects(
        streaming
          ? collectEvents(client.requestStreamEvents(createClientRequest()))
          : client.request(createClientRequest()),
        { message: status === 401 ? "OpenRouter rejected the API key." : "Provider error." }
      );
      assert.equal(affectedStore.hasKey(), status !== 401);
      assert.equal(otherStore.get(), "other-key");
    }
  }
});

test("OpenRouter Streaming Assembles Text And Clarification Across Chunks", async (t) => {
  const keyStore = new OpenrouterKeyStore();
  keyStore.set("stream-key");
  const client = new InferenceClient(new ProviderManager(keyStore, new OpenAIKeyStore()));
  const toolCall = {
    type: "function_call",
    id: "question-item",
    call_id: "question-call",
    name: "ask_clarifying_question",
    arguments: "",
  };
  const argumentsText = JSON.stringify({ question: "Which period?" });
  const streamEvents = [
    { type: "response.output_item.added", item: toolCall },
    { type: "response.function_call_arguments.done", arguments: argumentsText },
    { type: "response.output_text.delta", delta: "Hello " },
    { type: "response.output_text.delta", delta: "world" },
    { type: "response.completed" },
  ];
  t.mock.method(globalThis, "fetch", async (_input, init) => {
    assert.equal(JSON.parse(init.body).stream, true);
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer stream-key");
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const event of streamEvents) {
            const bytes = new TextEncoder().encode("data: " + JSON.stringify(event) + "\n\n");
            controller.enqueue(bytes.slice(0, 9));
            controller.enqueue(bytes.slice(9));
          }
          controller.close();
        },
      }),
      { headers: { "Content-Type": "text/event-stream" } }
    );
  });

  assert.deepEqual(await collectEvents(client.requestStreamEvents(createClientRequest())), [
    { type: "output_text", outputText: "Hello " },
    { type: "output_text", outputText: "Hello world" },
    {
      type: "complete",
      response: {
        output: [
          { content: [{ type: "output_text", text: "Hello world" }] },
          { ...toolCall, arguments: argumentsText },
        ],
      },
    },
  ]);
});

test("Inference Client Routes Each Request To The Authenticated Provider", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("openai-key");
  context.after(() => {
    openrouterStore.clear();
    openAiStore.clear();
  });
  const calls: Array<{ url: string; authorization: string; body: OpenRouterRequestBody }> = [];
  context.mock.method(globalThis, "fetch", async (input, init) => {
    const body = JSON.parse(init.body) as OpenRouterRequestBody;
    calls.push({
      url: String(input),
      authorization: new Headers(init.headers).get("Authorization")!,
      body,
    });
    return createOpenRouterResponse(createOutputTextResponse("Response"), body.stream === true);
  });
  const client = new InferenceClient(new ProviderManager(openrouterStore, openAiStore));

  await client.request({ ...createClientRequest(), model: "gpt-6-sol" });
  await collectEvents(client.requestStreamEvents({ ...createClientRequest(), model: "gpt-6-sol" }));
  openAiStore.clear();
  openrouterStore.set("openrouter-key");
  await client.request({
    ...createClientRequest(),
    model: "openai/gpt-6-sol:exacto",
    provider: { order: ["openai"], allow_fallbacks: false },
  });

  assert.deepEqual(
    calls.map(({ url, authorization, body }) => ({
      url,
      authorization,
      model: body.model,
      provider: body.provider,
      stream: body.stream,
    })),
    [
      {
        url: "https://api.openai.com/v1/responses",
        authorization: "Bearer openai-key",
        model: "gpt-6-sol",
        provider: undefined,
        stream: undefined,
      },
      {
        url: "https://api.openai.com/v1/responses",
        authorization: "Bearer openai-key",
        model: "gpt-6-sol",
        provider: undefined,
        stream: true,
      },
      {
        url: "https://openrouter.ai/api/v1/responses",
        authorization: "Bearer openrouter-key",
        model: "openai/gpt-6-sol:exacto",
        provider: { order: ["openai"], allow_fallbacks: false },
        stream: undefined,
      },
    ]
  );
});

test("OpenAI Rejection Clears Its Key And Incomplete Streams Do Not Complete", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("rejected-openai-key");
  context.after(() => openAiStore.clear());
  const fetchMock = context.mock.method(
    globalThis,
    "fetch",
    async () => new Response(JSON.stringify({ error: { message: "Rejected." } }), { status: 401 })
  );
  const client = new InferenceClient(new ProviderManager(openrouterStore, openAiStore));
  for (const streaming of [false, true]) {
    openAiStore.set("rejected-openai-key");
    await assert.rejects(
      streaming
        ? collectEvents(client.requestStreamEvents(createClientRequest()))
        : client.request(createClientRequest()),
      /OpenAI rejected the API key/
    );
    assert.equal(openAiStore.hasKey(), false);
  }

  openAiStore.set("stream-key");
  fetchMock.mock.mockImplementation(async () =>
    new Response('data: {"type":"response.output_text.delta","delta":"partial"}\n\n', {
      headers: { "Content-Type": "text/event-stream" },
    })
  );
  await assert.rejects(
    collectEvents(client.requestStreamEvents(createClientRequest())),
    /ended before completion/
  );
  fetchMock.mock.mockImplementation(async () =>
    new Response(
      JSON.stringify({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" } })
    )
  );
  await assert.rejects(client.request(createClientRequest()), /max_output_tokens/);
  fetchMock.mock.mockImplementation(async () =>
    new Response(
      'data: {"type":"response.failed","response":{"error":{"message":"Model failed."}}}\n\n',
      { headers: { "Content-Type": "text/event-stream" } }
    )
  );
  await assert.rejects(
    collectEvents(client.requestStreamEvents(createClientRequest())),
    /Model failed/
  );
});

test("OpenAI Preprocessing Uses Native Detection And Region Models On Retry", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("preprocess-key");
  context.after(() => openAiStore.clear());
  const requests: OpenRouterRequestBody[] = [];
  context.mock.method(globalThis, "fetch", async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/responses");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer preprocess-key");
    const request = JSON.parse(init.body) as OpenRouterRequestBody;
    requests.push(request);
    const format = request.text as { format: { name: string } };
    if (format.format.name === "formula_inference_plan") {
      return new Response(
        JSON.stringify(
          createOutputTextResponse({
            shouldInferFormulas: true,
            confidence: "high",
            summary: "One region.",
            regions: [
              {
                targetRange: "A1",
                structure: "single cell",
                sourceRanges: [],
                relationship: "Test",
                evidenceCells: ["A1"],
              },
            ],
          })
        )
      );
    } else if (requests.length === 2) {
      return new Response(JSON.stringify({ error: { message: "Retry." } }), { status: 500 });
    } else {
      return new Response(
        JSON.stringify(
          createOutputTextResponse({ functionSource: "function generateFormulaEdits() { return []; }" })
        )
      );
    }
  });
  const providerManager = new ProviderManager(openrouterStore, openAiStore);
  const manager = new LLMManager(providerManager);
  const events = [];
  for await (const event of manager.runFormulaInference(createRestoreManagerSheet("Sheet1"), ["A1"])) {
    events.push(event.type);
  }
  assert.deepEqual(events, ["detection_complete", "region_complete", "complete"]);
  assert.deepEqual(requests.map(({ model }) => model), [
    "gpt-5.6-sol",
    "gpt-5.6-terra",
    "gpt-5.6-terra",
  ]);
  assert.equal(requests.every((request) => request.provider === undefined), true);
});

test("OpenAI Clarification Continues Without Replaying Reasoning Items", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("clarification-key");
  context.after(() => openAiStore.clear());
  const requests: OpenRouterRequestBody[] = [];
  const reasoningItem = { type: "reasoning", id: "reasoning-1", summary: [] };
  const functionCall = {
    type: "function_call",
    id: "question-1",
    call_id: "call-1",
    name: "ask_clarifying_question",
    arguments: JSON.stringify({ question: "Which period?" }),
  };
  context.mock.method(globalThis, "fetch", async (_input, init) => {
    requests.push(JSON.parse(init.body) as OpenRouterRequestBody);
    const output =
      requests.length === 1
        ? [reasoningItem, functionCall]
        : createOutputTextResponse({
            shouldEditSheet: false,
            createNewSheet: false,
            answer: "The clarification was applied.",
            editExplanation: null,
            cellEdits: [],
            comparisonRanges: [],
          }).output;
    return new Response(
      `data: ${JSON.stringify({ type: "response.completed", response: { output } })}\n\n`,
      { headers: { "Content-Type": "text/event-stream" } }
    );
  });
  const providerManager = new ProviderManager(openrouterStore, openAiStore);
  const manager = new LLMManager(providerManager);
  const mainEvents = [];
  for await (const event of manager.runMainQueryPrompt(
    "Update the forecast.",
    1,
    createRestoreManagerSheet("Sheet1"),
    []
  )) {
    mainEvents.push(event);
  }
  const clarification = mainEvents.at(-1)!;
  assert.equal(clarification.type, "clarification_requested");
  if (clarification.type === "clarification_requested") {
    for await (const _event of manager.runClarificationResponsePrompt(
      "FY2028",
      1,
      clarification.updatedLlmConversationMessages
    )) {
      // Consume the completed clarification.
    }
  }

  assert.deepEqual(requests[1].input.slice(-2), [
    functionCall,
    { type: "function_call_output", call_id: "call-1", output: "FY2028" },
  ]);
  assert.deepEqual(
    requests[1].input.map((item) => ("type" in item ? item.type : item.role)),
    ["user", "function_call", "function_call_output"]
  );
  assert.equal(requests.every((request) => request.model === "gpt-6.2-sol"), true);
});

test("OpenAI Comparison And Post-Edit Analysis Use The Selected Native Model", async (context) => {
  const openrouterStore = new OpenrouterKeyStore();
  const openAiStore = new OpenAIKeyStore();
  openrouterStore.clear();
  openAiStore.set("analysis-key");
  context.after(() => openAiStore.clear());
  const requests: OpenRouterRequestBody[] = [];
  context.mock.method(globalThis, "fetch", async (input, init) => {
    assert.equal(String(input), "https://api.openai.com/v1/responses");
    assert.equal(new Headers(init.headers).get("Authorization"), "Bearer analysis-key");
    const request = JSON.parse(init.body) as OpenRouterRequestBody;
    requests.push(request);
    const format = request.text as { format: { name?: string } };
    return new Response(
      JSON.stringify(
        createOutputTextResponse(
          format.format.name === "scenario_comparison_response"
            ? { cellEdits: [], analysis: "Compared." }
            : "Analyzed."
        )
      )
    );
  });
  const providerManager = new ProviderManager(openrouterStore, openAiStore);
  const manager = new LLMManager(providerManager);
  providerManager.setModel("gpt-6.2-astra");
  const sheet = createRestoreManagerSheet("Sheet1");

  await manager.runScenarioComparisonPrompt(
    "Compare.",
    sheet,
    sheet,
    [{ purpose: "Output", address: "A1:A1" }],
    []
  );
  await manager.runUpdateAnalysisPrompt("Analyze.", sheet, sheet, []);
  assert.deepEqual(requests.map(({ model, provider }) => ({ model, provider })), [
    { model: "gpt-6.2-astra", provider: undefined },
    { model: "gpt-6.2-astra", provider: undefined },
  ]);
});

function createClientRequest(): OpenRouterRequestBody {
  return {
    model: "test-model",
    instructions: "Test request",
    input: [{ role: "user", content: "Hello" }],
    max_output_tokens: 100,
  };
}

async function collectEvents<T>(events: AsyncGenerator<T>): Promise<T[]> {
  const result: T[] = [];
  for await (const event of events) {
    result.push(event);
  }
  return result;
}

function createRestoreManagerChatState(): ChatState {
  return {
    transcript: [
      {
        kind: "message",
        source: "system",
        text: "Initial message",
        workflowId: 0,
      },
    ],
    llmConversationMessages: [{ role: "user", text: "Initial request", workflowId: 1 }],
    workflowState: "answered",
    nextWorkflowId: 1,
  };
}

function createRestoreManagerSheet(name: string): SheetSnapshot {
  return {
    name,
    values: [["Original"]],
    formulas: [["Original"]],
    rowIndex: 0,
    columnIndex: 0,
    rowCount: 1,
    columnCount: 1,
  };
}

function createWorkbook() {
  return createExcelTestWorkbook({
    activeSheetName: "Sheet1",
    sheets: {
      Sheet1: {
        formulas: sheetFormulas,
        values: sheetValues,
      },
    },
  });
}

function installMocks(
  getResponseBody: (requestBody: OpenRouterRequestBody) => object = getOpenRouterResponseBody
) {
  const previousFetch = globalThis.fetch;
  const previousLog = console.log;
  const previousDebug = console.debug;
  const requests: OpenRouterRequestBody[] = [];

  openrouterKeyStore.set("unit-test-key");
  globalThis.fetch = async (_input, init) => {
    let requestBody: OpenRouterRequestBody | undefined;
    if (init?.body && typeof init.body === "string") {
      requestBody = JSON.parse(init.body);
    }
    requests.push(requestBody!);
    return createOpenRouterResponse(
      getResponseBody(requestBody!),
      requestBody!.stream === true
    );
  };
  console.log = () => {};
  console.debug = () => {};

  return {
    requests,
    restore() {
      openrouterKeyStore.clear();
      globalThis.fetch = previousFetch;
      console.log = previousLog;
      console.debug = previousDebug;
    },
  };
}

function createOutputTextResponse(content: object | string) {
  return {
    output: [
      {
        content: [
          {
            type: "output_text",
            text: typeof content === "string" ? content : JSON.stringify(content),
          },
        ],
      },
    ],
  };
}

function getOpenRouterResponseBody(requestBody: OpenRouterRequestBody) {
  if (isPreprocessRequest(requestBody)) {
    return createNoEditResponse();
  }

  return createSpreadsheetEditResponse();
}

function isPreprocessRequest(requestBody: OpenRouterRequestBody) {
  const input = JSON.parse(requestBody.input.at(-1)!.content);
  return Array.isArray(input.selectedRanges);
}

async function waitForBusySnapshot(app: ReturnType<typeof createTaskpaneAppForTest>): Promise<void> {
  let unsubscribe: () => void;
  await new Promise<void>((resolve) => {
    unsubscribe = app.contentState.chatSnapshot.subscribe(snapshot => {
      if (snapshot.actionRunning) resolve();
    });
  });
  unsubscribe!();
}

async function waitForBackgroundWork() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function mockOpenRouterSignInForTest(context: TestContext, key: string) {
  const originalOffice = globalThis.Office;
  globalThis.Office = {
    AsyncResultStatus: { Succeeded: "succeeded" },
    EventType: { DialogMessageReceived: "dialog-message", DialogEventReceived: "dialog-event" },
    context: {
      ui: {
        displayDialogAsync: (_url, _options, callback) => {
          callback({
            status: "succeeded",
            value: {
              addEventHandler: (eventType, handler) => {
                if (eventType === "dialog-message") {
                  handler({ message: JSON.stringify({ type: "authorization_code", code: "code" }) });
                }
              },
              close: () => {},
            },
          });
        },
      },
    },
  } as unknown as typeof Office;
  context.after(() => {
    globalThis.Office = originalOffice;
  });
  return context.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ key })));
}

function createTaskpaneMenuForTest(context: TestContext, mount = document.createElement("main")) {
  new OpenrouterKeyStore().set("signed-in-key");
  document.body.appendChild(mount);
  const taskpane = initializeTaskpaneForTest(mount);
  context.after(() => {
    mount.remove();
    window.localStorage.removeItem("open-workbook-ai-openrouter-oauth-key");
  });
  // jsdom does not implement native popover methods; only sign-out integration is mocked.
  mount.querySelector<HTMLElement>("[popover]")!.hidePopover = () => {};
  return {
    taskpane,
    mount,
    trigger: mount.querySelector<HTMLButtonElement>('[aria-label="Menu"]')!,
    menu: mount.querySelector<HTMLElement>("[popover]")!,
    signOut: mount.querySelector<HTMLButtonElement>("#account-sign-out")!,
  };
}

function createOpenRouterResponse(body: object, isStreaming: boolean) {
  let response: Response;
  if (isStreaming) {
    const outputText = (
      body as { output: Array<{ content: Array<{ type: string; text: string }> }> }
    ).output[0].content.find((content) => content.type === "output_text")!.text;
    const streamEvent = JSON.stringify({
      type: "response.output_text.delta",
      delta: outputText,
    });
    response = new Response(`data: ${streamEvent}\n\ndata: {"type":"response.completed"}\n\n`, {
      headers: { "Content-Type": "text/event-stream" },
    });
  } else {
    response = {
      ok: true,
      json: async () => body,
    } as Response;
  }

  return response;
}

function createNoEditResponse() {
  return {
    output: [
      {
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              shouldInferFormulas: false,
              confidence: "high",
              summary: "No formula inference needed.",
              regions: [],
            }),
          },
        ],
      },
    ],
  };
}

function createSpreadsheetEditResponse(editExplanation = "Lowercased the column headers.") {
  return {
    output: [
      {
        content: [
          {
            type: "output_text",
            text: JSON.stringify({
              answer: null,
              editExplanation,
              createNewSheet: false,
              comparisonRanges: [],
              shouldEditSheet: true,
              cellEdits: [
                { address: "A1", newFormula: "product" },
                { address: "B1", newFormula: "units" },
              ],
            }),
          },
        ],
      },
    ],
  };
}
