# UI Component Architecture v2

This architecture maps the ai-coding-toolkit UI spec to plain JavaScript or TypeScript classes, HTML templates, and CSS. Each spec page maps to a page class, containers and standard elements map to HTML, and a `custom` element can compose several classes. Page names, displayed values, backend calls, and navigation targets should be easy to trace from the spec to the code. See the [example DSL](../../ai-coding-toolkit/common/ui-spec/ui-root.example.ui.dsl) and [JSON schema](../../ai-coding-toolkit/common/ui-spec/ui-spec.schema.json).

## State and ownership

The first version of the UI architecture routes user input, application data, and navigation through component updates. A button that opens another page can require several ancestors to forward its handler. This design uses `updateUIState(event)` for local UI transitions and gives components direct access to shared content, backends, and navigation.

| State            | Owner           | Access                             |
| ---------------- | --------------- | ---------------------------------- |
| Content state    | App-wide store  | Read, set, or subscribe to a value |
| Active page      | `PageManager`   | Call `navigate(pageName)`          |
| UI control state | Component       | Call its `updateUIState(event)`    |

The store holds the spec’s `content_state` variables (`contentState` in JSON).
Local control updates include toggling password visibility and clearing a draft.

## Mounting and navigation

`createApp` accepts a named map of backend objects and exposes the same map as `app.backend`, preserving each backend’s method types. Components at any depth can access the backends, content state, and navigation callback directly. The visual hierarchy determines layout. A component can define a handler where the behavior lives, even when the action affects content displayed elsewhere.

Every OWAI page is a direct child of the page manager, registered under its spec page name. The page manager creates each page once and retains its instance and DOM. When the user switches pages, the page manager detaches the outgoing page’s mount and attaches the destination’s existing mount. Returning to chat brings back the same input, including any draft the user has typed. Shared content and backend instances live for the lifetime of the app.

## Event handlers and rendering

A DOM handler reads the user’s input, calls the backend method named in the spec, and writes the resulting display data to the store. The backend can be a local function or a network call. For a streaming result, the handler publishes each update as it arrives. A handler for a local control can call its component’s `updateUIState()` directly, and a navigation button can call `navigate()` directly.

For example, the provider label in the toolkit DSL declares `content authenticated_provider`. The sign-in button writes that value, and the label subscribes to it independently:

```ts
// Sign-in page
saveButton.onclick = () => {
  app.backend.chatManager.authOpenAi(apiKeyInput.value);
  app.contentState.authenticatedProvider.set(app.backend.chatManager.getProvider());
  app.navigate("chat_page");
};

// Provider label on the chat page
app.contentState.authenticatedProvider.subscribe(provider => {
  label.textContent = provider;
});
```

### Content subscriptions

`createApp` accepts a named map of `ContentState<T>` instances and exposes that same map as `app.contentState`. Each entry holds its own typed value and a JavaScript `Set` of listeners.

- `get()` returns the current value.
- `subscribe(listener)` immediately calls the listener with the current value. On success it registers the listener and returns a function that removes it.
- `set(value)` compares the incoming and current values with `Object.is`. When they differ, it stores the new value and synchronously calls each subscriber with it. Publish a new array or record for collection updates because `Object.is` compares objects by reference.

**Content-state listeners are for synchronous rendering.** A listener may read content state and update its component’s DOM. It must not call `set()` on any `ContentState`, call a helper that writes content state, or schedule a write for later. Put backend calls and content-state writes in the handler that owns the action.

If a listener throws during a change, the remaining listeners receive the accepted value before `set()` rethrows the first error.

A component subscribes to each value its spec declares under `content` or `reads`. Each subscription follows its component’s lifetime.

- **Retained pages and children** subscribe once during construction and stay subscribed across navigation. Their listeners keep the detached DOM current for the next visit. Components that live for the lifetime of the app can ignore the unsubscribe function.
- **Replaceable children** save the unsubscribe function for each subscription. The parent that permanently removes or replaces a child is responsible for triggering its cleanup, for example by calling a child method that unsubscribes its listeners. Removing the DOM alone leaves the listeners registered and keeps the elements they reference in memory.
