/* global document, Office */

import { createTaskpaneApp } from "./app";

Office.onReady(({ host }) => {
  if (host && Office.context.requirements.isSetSupported("TaskPaneApi", "1.1")) {
    Office.extensionLifeCycle.taskpane.setWidth(420);
  }
  const app = createTaskpaneApp();
  const appBody = document.getElementById("app-body")!;
  app.initialize(
    appBody,
    app.contentState.modelProvider.get() === undefined ? "welcome" : "chat_page"
  );
  appBody.hidden = false;
});
