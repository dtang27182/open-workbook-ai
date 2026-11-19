/* global HTMLElement */

export interface Component<UpdateEvent> {
  getMount(): HTMLElement;
  updateUIState(event: UpdateEvent): void | Promise<void>;
}
