/* global HTMLElement */

export type PageFactory = (mount: HTMLElement) => object;

export class PageManager<PageName extends string> {
  private readonly pages = new Map<PageName, { mount: HTMLElement; instance: object }>();
  private host?: HTMLElement;
  private activePage?: PageName;

  constructor(private readonly registry: Record<PageName, PageFactory>) {}

  readonly initialize = (host: HTMLElement, initialPage: PageName): void => {
    if (this.host) throw new Error("PageManager is already initialized");

    for (const name of Object.keys(this.registry) as PageName[]) {
      const mount = host.ownerDocument.createElement("div");
      this.pages.set(name, { mount, instance: this.registry[name](mount) });
    }
    this.host = host;
    this.navigate(initialPage);
  };

  readonly navigate = (name: PageName): void => {
    if (!this.host) throw new Error("Initialize the PageManager before navigating");

    if (this.activePage !== name) {
      this.host.replaceChildren(this.pages.get(name)!.mount);
      this.activePage = name;
    }
  };
}
