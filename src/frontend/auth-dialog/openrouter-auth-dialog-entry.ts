/* global document */

import { OpenRouterAuthDialog } from "./openrouter-auth-dialog";

const dialog = new OpenRouterAuthDialog(document.createElement("p"));
document.querySelector("main")!.append(dialog.getMount());
