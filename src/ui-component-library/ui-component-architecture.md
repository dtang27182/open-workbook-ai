# UI Component Architecture

## Overview

A UI is a collection of input and output elements through which a person interacts with a set of related backend APIs. These APIs provide stateful or stateless compute operations. The UI typically calls them over the network, but it can also call implementations that run on the same client.

The UI consists of pages. Each page is a top-level component that fills the viewport when active. The component library’s `PageManager` handles navigation between pages. Each page is a plain JavaScript or TypeScript class that uses HTML templates and CSS for layout. Child components can own smaller parts of the page.

For guidance on choosing child components and sharing them across pages, see the [implementation guide](./ui-component-architecture-implementation-guide.md).

Pages draw the application data they display from **content state**. Components use **UI control state** to track the state of the interface itself, such as whether a modal is open.

## State and ownership

**Content state** is the application data that determines the content shown to the user, such as the authenticated provider’s name or the messages in a chat transcript.

Every component exposes its mount through `getMount()`. Components can implement the optional `updateUIState(event)` method for local UI transitions. All components have direct access to shared content, backends, and navigation.

| State            | Owner           | Access                             |
| ---------------- | --------------- | ---------------------------------- |
| Content state    | App-wide store  | Read, set, or subscribe to a value |
| Active page      | `PageManager`   | Call `navigate(pageName)`          |
| UI control state | Component       | Call its `updateUIState(event)`    |

Local control updates include toggling password visibility and clearing a draft.

## Mounting and navigation

`createApp` accepts a named map of backend objects and exposes the same map as `app.backend`, preserving each backend’s method types. Components at any depth can access the backends, content state, and navigation callback directly. The visual hierarchy determines layout. A component can define a handler where the behavior lives, even when the action affects content displayed elsewhere.

The page manager registers each page by name and owns it as a direct child. The page manager creates each page once and retains its instance and DOM. When the user switches pages, the page manager detaches the outgoing page’s mount and attaches the destination’s existing mount. Returning to chat brings back the same input, including any draft the user has typed. Shared content and backend instances live for the lifetime of the app.

## Event handlers and rendering

A DOM handler reads the user’s input, calls the backend method for that action, and writes the resulting display data to the store. The backend can be a local function or a network call. For a streaming result, the handler publishes each update as it arrives. A handler for a local control can call its component’s `updateUIState()` directly, and a navigation button can call `navigate()` directly.

For example, the sign-in button writes the authenticated provider to the store. The provider label on the chat page subscribes to that value.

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

A component subscribes to each content value it uses to render its DOM. Each subscription follows its component’s lifetime.

- **Retained pages and children** subscribe once during construction and stay subscribed across navigation. Their listeners keep the detached DOM current for the next visit. Components that live for the lifetime of the app can ignore the unsubscribe function.
- **Replaceable children** save the unsubscribe function for each subscription. The parent that permanently removes or replaces a child is responsible for triggering its cleanup, for example by calling a child method that unsubscribes its listeners. Removing the DOM alone leaves the listeners registered and keeps the elements they reference in memory.
