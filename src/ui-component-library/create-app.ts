import type { ContentState } from "./content-state";
import { PageManager, type PageFactory } from "./page-manager";

export function createApp<
  PageName extends string,
  Backend extends Record<string, object>,
  Values extends Record<string, unknown>,
>(options: {
  pages: Record<PageName, PageFactory>;
  backend: Backend;
  contentState: { [Name in keyof Values]: ContentState<Values[Name]> };
}) {
  const pageManager = new PageManager(options.pages);
  return {
    backend: options.backend,
    contentState: options.contentState,
    initialize: pageManager.initialize,
    navigate: pageManager.navigate,
  };
}
