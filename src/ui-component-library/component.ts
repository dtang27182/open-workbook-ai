/* global HTMLElement */

export interface Component<UpdateEvent = never> {
  getMount(): HTMLElement;
  updateUIState?(event: UpdateEvent): void | Promise<void>;
}
